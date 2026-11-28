import assert from 'node:assert/strict';
import test from 'node:test';
import {appendEvent, composeCommit, createSession, parseSession, roleTotals, roles, suggestRepresentative, summarizePushWork} from '../dist/index.js';
const people = [{id:'a',githubUserId:1,login:'alice',name:'Alice',email:'alice@example.test'},
    {id:'b',githubUserId:2,login:'bob',name:'Bob',email:'bob@example.test'}];
const point = {branch:'main',head:'a'.repeat(40)};
const start = () => createSession({id:'session-1',workspaceId:'workspace-1',participants:people,
    driver:'a',navigator:'b',preferredRole:'driver',point,at:1000});
const swap = {kind:'swap',driver:'b',navigator:'a',method:'continue',point};
const checkpoint = {kind:'checkpoint',point};

test('one shared commit retains both roles after several swaps and excludes the author from duplicate trailers',()=>{
    let s=start(); s=appendEvent(s,swap,11000); s=appendEvent(s,{...swap,driver:'a',navigator:'b'},16000);
    s=appendEvent(s,checkpoint,21000);
    const range={sessionId:s.id,from:0,to:3};
    const result=composeCommit(s,range,'b','Add collision handling');
    assert.deepEqual(result.author,{name:'Bob',email:'bob@example.test'});
    assert.match(result.message,/Drivers: Alice \(@alice\), Bob \(@bob\)/);
    assert.match(result.message,/Navigators: Alice \(@alice\), Bob \(@bob\)/);
    assert.match(result.message,/Co-authored-by: Alice <alice@example.test>/);
    assert.doesNotMatch(result.message,/Co-authored-by: Bob/);
});
test('role priority changes the default and pauses do not count',()=>{
    let s=start(); s=appendEvent(s,{kind:'pause',point},11000); s=appendEvent(s,{kind:'resume',point},111000);
    s=appendEvent(s,swap,121000); s=appendEvent(s,checkpoint,131000);
    const range={sessionId:s.id,from:0,to:4};
    assert.equal(suggestRepresentative(s,[range]).participant,'a');
    s=appendEvent(s,{kind:'preference',role:'navigator'},131000);
    assert.equal(suggestRepresentative(s,[range]).participant,'b');
    const totals=roleTotals(s,[range]); assert.equal(totals[0].driverMs,20000); assert.equal(totals[1].driverMs,10000);
});
test('overlapping commit ranges are a union rather than duplicated work',()=>{
    let s=appendEvent(start(),checkpoint,11000); s=appendEvent(s,swap,11000); s=appendEvent(s,checkpoint,21000);
    const one={sessionId:s.id,from:0,to:1}, all={sessionId:s.id,from:0,to:3};
    assert.deepEqual(roleTotals(s,[one,all,all]),roleTotals(s,[all]));
});
test('ties keep only a tied previous representative; zero time requests a choice',()=>{
    let s=start(); assert.equal(suggestRepresentative(s).participant,null);
    s=appendEvent(s,checkpoint,11000); s=appendEvent(s,swap,11000); s=appendEvent(s,checkpoint,21000);
    assert.equal(suggestRepresentative(s).participant,null);
    s=appendEvent(s,{kind:'representative',participant:'b'},21000);
    assert.equal(suggestRepresentative(s).participant,'b');
    assert.equal(suggestRepresentative(s,[{sessionId:s.id,from:0,to:1}]).participant,'a');
});
test('zero-duration role changes retain contributors without claiming measured work',()=>{
    let s=appendEvent(start(),swap,1000); s=appendEvent(s,checkpoint,1000);
    const range={sessionId:s.id,from:0,to:2};
    assert.equal(suggestRepresentative(s,[range]).participant,null);
    assert.match(composeCommit(s,range,'a','Change').message,/Drivers: Alice.*Bob/);
});
test('backward time, invalid roles and trailer injection are rejected',()=>{
    assert.throws(()=>appendEvent(start(),swap,999));
    assert.throws(()=>appendEvent(start(),{...swap,navigator:'b'},1001));
    assert.throws(()=>createSession({id:'s',workspaceId:'w',participants:[{...people[0],name:'Alice\nCo-authored-by: X'},people[1]],
        driver:'a',navigator:'b',preferredRole:'driver',point,at:0}));
});
test('persistence whitelists input fields and rejects corrupt sequence, revision and future schema',()=>{
    let s=start(); s=appendEvent(s,{...checkpoint,bearer:'must-not-persist'},11000);
    const loaded=parseSession({...s,accessToken:'must-not-persist',participants:[{...people[0],bearer:'secret'},people[1]]});
    assert.doesNotMatch(JSON.stringify(loaded),/secret|bearer|accessToken|must-not-persist/);
    assert.deepEqual(parseSession(JSON.parse(JSON.stringify(s))),s);
    assert.throws(()=>parseSession({...s,schema:2})); assert.throws(()=>parseSession({...s,revision:9}));
    assert.throws(()=>parseSession({...s,events:[s.events[0],{...s.events[1],seq:7}]}));
});
test('late representative handoff preserves the recorded commit author and attribution',()=>{
    let s=appendEvent(start(),checkpoint,11000); const range={sessionId:s.id,from:0,to:1};
    const commit=composeCommit(s,range,'a','Change');
    s=appendEvent(s,{kind:'commit',oid:'b'.repeat(40),range,representative:'a'},11000);
    s=appendEvent(s,{kind:'representative',participant:'b'},12000);
    assert.equal(roles(s).representative,'b'); assert.equal(s.events[2].representative,'a');
    assert.equal(commit.author.name,'Alice');
    assert.deepEqual(appendEvent(s,{kind:'commit',oid:'b'.repeat(40),range,representative:'a'},12000),s);
});

test('restoring a session excludes the unobserved gap and keeps the real record time',()=>{
    let s=appendEvent(start(),checkpoint,11000);
    s=appendEvent(s,{kind:'suspend',point,lastActiveAt:11000},111000);
    s=appendEvent(s,{kind:'resume',point},111000);s=appendEvent(s,checkpoint,121000);
    assert.equal(roleTotals(s)[0].driverMs,20000);assert.equal(s.events[2].at,111000);
    assert.deepEqual(parseSession(s),s);
});
test('outgoing commits across sessions aggregate only explicitly linked work and deduplicate overlapping ranges',()=>{
    let a=appendEvent(start(),checkpoint,11000);const ra={sessionId:a.id,from:0,to:1};
    a=appendEvent(a,{kind:'commit',oid:'b'.repeat(40),range:ra,representative:'a'},11000);
    a=appendEvent(a,{kind:'commit',oid:'c'.repeat(40),range:ra,representative:'a'},11000);
    let b=createSession({id:'session-2',workspaceId:'workspace-1',participants:people,driver:'b',navigator:'a',preferredRole:'driver',point,at:21000});
    b=appendEvent(b,checkpoint,41000);b=appendEvent(b,{kind:'commit',oid:'d'.repeat(40),range:{sessionId:b.id,from:0,to:1},representative:'b'},41000);
    const summary=summarizePushWork([a,b],['b'.repeat(40),'c'.repeat(40),'d'.repeat(40)]);
    assert.equal(summary.sessions.length,2);assert.equal(summary.totals.find(t=>t.participant.id==='a').driverMs,10000);
    assert.equal(summary.totals.find(t=>t.participant.id==='b').driverMs,20000);
    assert.deepEqual(summarizePushWork([a,b],['e'.repeat(40)]).totals,[]);
});

test('verified identities aggregate across local aliases while unverified legacy users remain distinct',()=>{
    const record=(id,participants,driver,navigator)=>{
        let s=createSession({id,workspaceId:'workspace-1',participants,driver,navigator,preferredRole:'driver',point,at:1000});
        s=appendEvent(s,checkpoint,11000);
        return appendEvent(s,{kind:'commit',oid:'e'.repeat(40),range:{sessionId:id,from:0,to:1},representative:driver},11000);
    };
    const a=record('first',people,'a','b');
    const aliases=people.map(p=>({...p,id:'other-'+p.id,login:'renamed-'+p.login}));
    const b=record('second',aliases,'other-a','other-b');
    const verified=summarizePushWork([a,b],['e'.repeat(40)]);
    assert.equal(verified.totals.length,2);assert.equal(verified.totals.find(t=>t.participant.githubUserId===1).driverMs,20000);
    const legacy=people.map(({githubUserId,...p})=>p);
    const unverified=summarizePushWork([record('old-1',legacy,'a','b'),record('old-2',legacy,'a','b')],['e'.repeat(40)]);
    assert.equal(unverified.totals.length,4);assert.equal(new Set(unverified.totals.map(t=>t.participant.id)).size,4);
});

test('legacy identity links preserve participant IDs and reject duplicate or invalid GitHub IDs',()=>{
    const legacy=people.map(({githubUserId,...p})=>p);
    let s=createSession({id:'old',workspaceId:'workspace-1',participants:legacy,driver:'a',navigator:'b',preferredRole:'driver',point,at:1000});
    assert.equal(parseSession(s).participants[0].githubUserId,undefined);
    s=appendEvent(s,{kind:'link-account',participant:'a',githubUserId:1},2000);
    assert.equal(s.participants[0].id,'a');assert.deepEqual(parseSession(s),s);
    assert.throws(()=>appendEvent(s,{kind:'link-account',participant:'b',githubUserId:1},3000),{code:'invalid'});
    assert.throws(()=>appendEvent(s,{kind:'link-account',participant:'a',githubUserId:2},3000),{code:'invalid'});
    for(const id of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>createSession({id:'bad',workspaceId:'workspace-1',
        participants:[{...people[0],githubUserId:id},people[1]],driver:'a',navigator:'b',preferredRole:'driver',point,at:1000}),{code:'invalid'});
});

test('a representative added during push obeys the reload rules so the session stays readable',()=>{
    const carol={id:'github-user:3',githubUserId:3,login:'carol',name:'Carol',email:'carol@example.test'};
    const added=appendEvent(start(),{kind:'representative',participant:carol.id,identity:carol},2000);
    assert.equal(parseSession(JSON.parse(JSON.stringify(added))).participants.length,3);
    assert.throws(()=>appendEvent(start(),{kind:'representative',participant:'other',identity:{...carol,id:'other',login:'ALICE'}},2000),{code:'invalid'});
    assert.throws(()=>appendEvent(start(),{kind:'representative',participant:'other',identity:{...carol,id:'other',githubUserId:1}},2000),{code:'invalid'});
    let full=start();
    for(let n=3;n<=16;n++)full=appendEvent(full,{kind:'representative',participant:'p'+n,identity:{id:'p'+n,githubUserId:n,login:'user'+n,name:'User '+n,email:`u${n}@example.test`}},2000);
    assert.equal(parseSession(JSON.parse(JSON.stringify(full))).participants.length,16);
    assert.throws(()=>appendEvent(full,{kind:'representative',participant:'p17',identity:{id:'p17',githubUserId:17,login:'user17',name:'User 17',email:'u17@example.test'}},2000),{code:'invalid'});
});
