import assert from 'node:assert/strict';
import test from 'node:test';
import {PairController,roles,createPairConnectionSettings,createSession,appendEvent} from '../dist/index.js';
const people=[{id:'a',githubUserId:1,login:'alice',name:'Alice',email:'alice@example.test'},
    {id:'b',githubUserId:2,login:'bob',name:'Bob',email:'bob@example.test'}];
function fixture(){
    let time=1000,rootId='workspace',failSave=false,failHandoff=false;
    const records=new Map(), requests=[];
    const store={async list(id){return [...records.values()].filter(s=>s.workspaceId===id);},async load(id){return records.get(id)??null;},
        async save(s,rev){if(failSave)throw Error('disk full');assert.equal(records.get(s.id)?.revision??null,rev);records.set(s.id,structuredClone(s));}};
    const accounts={modes:['desktop'],list:()=>people.map(p=>({id:p.id,state:{status:'connected',account:{id:p.githubUserId,login:p.login}}})),
        bind:id=>async(remote,write)=>{requests.push({id,remote,write});return {account:{id:people.find(p=>p.id===id).githubUserId,login:people.find(p=>p.id===id).login},
            connection:{mode:'desktop',proxyOrigin:'http://127.0.0.1:1234'},bearer:id,expiresAt:Date.now()+100000};}};
    const host={store,accounts,now:()=>time,workspace:async()=>({id:rootId,root:{},point:{branch:'main',head:'a'.repeat(40)},remote:'https://github.com/owner/repo'}),
        async handoff(){if(failHandoff)throw Error('changed');},showCommit(){}};
    const controller=new PairController(host);
    return {controller,records,requests,host,advance:t=>{time+=t;},failSave:()=>{failSave=true;},failHandoff:()=>{failHandoff=true;},changeRoot:()=>{rootId='other';},
        start:()=>controller.start(people,'a','b','driver')};
}
test('failed persistence never publishes a role transition',async()=>{
    const f=fixture();await f.start();f.failSave();await assert.rejects(f.controller.swap('continue'));
    assert.equal(roles(f.controller.session).driver,'a');assert.equal(f.controller.session.events.length,1);
});

test('a renamed login with the same GitHub ID remains the same representative',async()=>{
    const f=fixture();await f.start();
    f.host.accounts.list=()=>[{id:'a',write:true,state:{status:'connected',account:{id:1,login:'renamed-alice'}}}];
    f.host.accounts.bind=()=>async()=>({account:{id:1,login:'renamed-alice'},connection:{mode:'desktop',proxyOrigin:'http://127.0.0.1:1234'}});
    f.controller.bindParticipant(people[0],'a');
    const actor=await f.controller.runPush([],async()=> 'a',async get=>(await get('https://github.com/owner/repo',true)).account);
    assert.equal(actor.id,1);assert.equal(actor.login,'renamed-alice');
    assert.equal(f.controller.session.participants[0].login,'alice');
});

test('a recycled login cannot replace a representative with a different GitHub ID',async()=>{
    const f=fixture();await f.start();
    f.host.accounts.bind=()=>async()=>({account:{id:99,login:'alice'},connection:{mode:'desktop',proxyOrigin:'http://127.0.0.1:1234'}});
    let sent=false;
    await assert.rejects(f.controller.runPush([],async()=> 'a',async get=>{await get('https://github.com/owner/repo',true);sent=true;}),{code:'identity'});
    assert.equal(sent,false);
});

test('legacy participants require explicit verification and cannot be rebound to another GitHub ID',async()=>{
    const f=fixture(),legacy=people.map(({githubUserId,...person})=>person);
    await f.controller.start(legacy,'a','b','driver');
    assert.throws(()=>f.controller.bindParticipant(legacy[0],'a'),{code:'identity'});
    await assert.rejects(f.controller.runPush([],async()=> 'a',async()=>{}),{code:'representative'});
    await f.controller.linkParticipant('a','a');
    assert.equal(f.controller.session.participants[0].githubUserId,1);
    assert.equal(f.controller.session.participants[0].id,'a');assert.equal(f.controller.session.participants[0].name,'Alice');
    assert.equal(f.controller.session.events.at(-1).kind,'link-account');
    await assert.rejects(f.controller.linkParticipant('a','b'),{code:'identity'});
    assert.equal(await f.controller.runPush([],async()=> 'a',async get=>(await get('https://github.com/owner/repo',true)).account.id),1);
});

test('sign-out during push blocks an already bound executor, clears its representative and never uses the other account',async()=>{
    const f=fixture();await f.start();await f.controller.selectRepresentative('a');
    const views=f.host.accounts.list();
    f.host.accounts.list=()=>views;
    let acknowledge;const stopped=new Promise(resolve=>{acknowledge=resolve;});
    f.host.accounts.disconnect=async id=>{const view=views.find(v=>v.id===id);view.state={status:'disconnected'};await stopped;};
    let execute,ready;const begun=new Promise(resolve=>{ready=resolve;});const held=new Promise(resolve=>{execute=resolve;});
    const push=f.controller.runPush([],async()=> 'a',async get=>{ready();await held;return get('https://github.com/owner/repo',true);});
    const rejected=assert.rejects(push,{code:'representative'});await begun;
    const signingOut=f.controller.signOut('a');
    assert.equal(f.controller.participantStopped('a'),true);assert.equal(views[1].state.status,'connected');
    execute();await rejected;acknowledge();await signingOut;
    assert.equal(roles(f.controller.session).representative,null);assert.deepEqual(f.requests,[]);
    assert.equal(f.controller.session.events.at(-1).kind,'clear-representative');
});

test('signing everyone out attempts every connection and preserves history when one revocation fails',async()=>{
    const f=fixture();await f.start();await f.controller.selectRepresentative('b');
    const attempted=[];f.host.accounts.disconnect=async id=>{attempted.push(id);if(id==='a')throw Error('offline');};
    await assert.rejects(f.controller.signOut(),/offline/);
    assert.deepEqual(attempted,['a','b']);assert.equal(roles(f.controller.session).representative,null);
    assert.equal(f.controller.session.participants.length,2);assert.equal(f.controller.signingOut.size,0);
    await assert.rejects(f.controller.selectRepresentative('a'),{code:'representative'});
});

test('sign-out never restores access after a representative-history save fails',async()=>{
    const f=fixture();await f.start();await f.controller.selectRepresentative('a');f.failSave();
    let disconnected=false;f.host.accounts.disconnect=async()=>{disconnected=true;};
    await assert.rejects(f.controller.signOut('a'));
    assert.equal(disconnected,true);assert.equal(f.controller.participantStopped('a'),true);
    assert.equal(f.controller.signOutHistoryPending,true);
    await assert.rejects(f.controller.runPush([],async()=> 'a',async()=>{}),{code:'representative'});
});

test('a verified reconnect re-enables the participant without rewriting earlier attribution',async()=>{
    const f=fixture();await f.start();await f.controller.selectRepresentative('a');
    f.host.accounts.disconnect=async()=>{};await f.controller.signOut('a');
    f.controller.bindParticipant(people[0],'a');await f.controller.selectRepresentative('a');
    assert.equal(f.controller.participantStopped('a'),false);
    assert.deepEqual(f.controller.session.events.filter(e=>e.kind==='representative').map(e=>e.participant),['a','a']);
    assert.equal(f.controller.session.events.filter(e=>e.kind==='clear-representative').length,1);
});
test('failed Git handoff and a changed repository keep the roles',async()=>{
    const f=fixture();await f.start();f.failHandoff();await assert.rejects(f.controller.swap('branch','other'));
    assert.equal(roles(f.controller.session).driver,'a');f.changeRoot();await assert.rejects(f.controller.command('pause'),{code:'changed'});
});
test('commit confirmation freezes identity while a later representative pushes it',async()=>{
    const f=fixture();await f.start();f.advance(10000);
    const prepared=await f.controller.prepareCommit('Change',async()=> 'a');
    await f.controller.recordCommit('b'.repeat(40),prepared.collaboration);
    await f.controller.selectRepresentative('b');
    await f.controller.runPush(['b'.repeat(40)],async()=> 'b',async getSession=>{const session=await getSession('https://github.com/owner/repo',true);assert.equal(session.account.login,'bob');});
    assert.equal(prepared.author.name,'Alice');assert.equal(f.requests[0].id,'b');
    assert.equal(f.controller.session.events.find(e=>e.kind==='commit').representative,'a');
});
test('in-flight push blocks role and account selection without redirecting requests',async()=>{
    const f=fixture();await f.start();let release,started;
    const ready=new Promise(resolve=>{started=resolve;});const held=new Promise(resolve=>{release=resolve;});
    const push=f.controller.runPush([],async()=> 'a',async getSession=>{started();await held;return (await getSession('https://github.com/o/r',true)).account.login;});
    await ready;await assert.rejects(f.controller.swap('continue'),{code:'busy'});await assert.rejects(f.controller.selectRepresentative('b'),{code:'busy'});
    release();assert.equal(await push,'alice');
});
test('restart retains local history; stale concurrent writes cannot overwrite it',async()=>{
    const f=fixture();await f.start();const restored=new PairController(f.host);await restored.open();
    await f.controller.command('note','Discuss collision handling');
    await assert.rejects(restored.command('pause'));
    assert.equal(f.records.get(f.controller.session.id).events.at(-1).kind,'note');
});

test('cancelling push never calls the executor or changes the representative',async()=>{
    const f=fixture();await f.start();let sent=false;
    await assert.rejects(f.controller.runPush([],async()=>null,async()=>{sent=true;}),{code:'cancelled'});
    assert.equal(sent,false);assert.equal(roles(f.controller.session).representative,null);
});

test('commit-and-swap reuses the frozen attribution without a nested lock or a lost transition',async()=>{
    const f=fixture();await f.start();f.advance(10000);
    f.host.handoff=async(method,branch,prepare)=>{
        assert.equal(method,'commit');const attribution=await prepare('Shared work',async()=> 'a');
        await f.controller.recordCommit('b'.repeat(40),attribution.collaboration);
    };
    await f.controller.swap('commit');
    assert.equal(roles(f.controller.session).driver,'b');
    assert.equal(f.controller.session.events.find(e=>e.kind==='commit').representative,'a');
});

test('Git connection UI enables the pair push and never sends writes as a fallback account',async()=>{
    const f=fixture();let fallbackCalls=0;
    const base={getView:()=>({mode:'desktop',state:{status:'disconnected'}}),disconnect:async()=>{},
        getSession:async()=>{fallbackCalls++;return null;}};
    const accounts={...f.host.accounts,list:()=>f.host.accounts.list().map(v=>({...v,mode:'desktop',write:true,proxyOrigin:'http://127.0.0.1:1234'}))};
    const settings=createPairConnectionSettings(base,()=>f.controller,accounts);
    await settings.getSession('https://github.com/o/r',true);assert.equal(fallbackCalls,0);
    await f.start();assert.equal(settings.getView().write,true);
    assert.equal(await settings.getSession('https://github.com/o/r',true),null);assert.equal(fallbackCalls,0);
    await f.controller.selectRepresentative('b');
    assert.equal((await settings.getSession('https://github.com/o/r',true)).account.login,'bob');
    assert.equal(fallbackCalls,0);
});

test('the commit review can include earlier work when files were split across commits',async()=>{
    const f=fixture();await f.start();f.advance(10000);
    const first=await f.controller.prepareCommit('First file',async()=> 'a');
    await f.controller.recordCommit('b'.repeat(40),first.collaboration);
    await f.controller.swap('continue');f.advance(10000);
    const second=await f.controller.prepareCommit('Second file',async(_s,range)=>({representative:'b',range:{...range,from:0}}));
    assert.equal(second.collaboration.range.from,0);assert.match(second.message,/Drivers: Alice.*Bob/);
});

test('a branch changed during push confirmation cannot send an unreviewed head',async()=>{
    const f=fixture();await f.start();const workspace=await f.host.workspace();let point=workspace.point,sent=false;
    f.host.workspace=async()=>({...workspace,point});
    await assert.rejects(f.controller.runPush([],async()=>{point={branch:'other',head:'c'.repeat(40)};return 'a';},
        async()=>{sent=true;}),{code:'changed'});
    assert.equal(sent,false);assert.equal(roles(f.controller.session).representative,null);
});

test('a solo representative supplies commit identity and Git execution from the same account pool',async()=>{
    const f=fixture();let legacy=0;
    f.host.accounts.list=()=>people.map(p=>({id:p.id,mode:'desktop',write:true,state:{status:'connected',account:{id:p.githubUserId,login:p.login}}}));
    const settings=createPairConnectionSettings({getView:()=>({mode:'desktop',state:{status:'disconnected'}}),disconnect:async()=>{},getSession:async()=>{legacy++;}},()=>f.controller,f.host.accounts);
    assert.equal(await settings.getSession('https://github.com/owner/repo',true),null);
    await f.controller.selectAccount('b');
    f.controller.setAccountIdentity(f.host.accounts.list()[1],'Bob','bob@example.test');
    const attribution=f.controller.soloCommit('Solo work');
    assert.equal(attribution.author.name,'Bob');assert.equal(attribution.collaboration,undefined);
    assert.equal(settings.getView().state.account.id,2);
    const bound=await settings.getSession('https://github.com/owner/repo',true);assert.equal(bound.account.id,2);
    await f.controller.selectAccount('a');
    assert.equal(attribution.author.name,'Bob');assert.equal(bound.account.id,2);assert.equal(legacy,0);
    assert.throws(()=>f.controller.soloCommit('Missing confirmed email'),{code:'identity'});
});

test('avatar selection changes only the pair representative and retains earlier authors and driver roles',async()=>{
    const f=fixture();await f.start();
    const attribution=await f.controller.prepareCommit('Together',async()=> 'a');
    await f.controller.selectAccount('b');
    assert.equal(roles(f.controller.session).driver,'a');assert.equal(roles(f.controller.session).navigator,'b');
    assert.equal(roles(f.controller.session).representative,'b');assert.equal(attribution.author.name,'Alice');
    f.host.accounts.list=()=>[{id:'outsider',state:{status:'connected',account:{id:99,login:'alice'}}}];
    await assert.rejects(f.controller.selectAccount('outsider'),{code:'identity'});
});

test('a signed-out solo representative cannot send or silently fall back to the old Git author',async()=>{
    const f=fixture();let live=f.host.accounts.list();f.host.accounts.list=()=>live;
    f.host.accounts.disconnect=async id=>{live=live.filter(a=>a.id!==id);};
    await f.controller.selectAccount('a');f.controller.setAccountIdentity(live[0],'Alice','alice@example.test');
    await f.controller.signOut('a');assert.equal(f.controller.selectedAccount(),undefined);
    assert.throws(()=>f.controller.soloCommit('Must select again'),{code:'identity'});
    assert.equal(f.controller.session,null);
});

test('solo push freezes its representative and blocks switching until the transfer finishes',async()=>{
    const f=fixture();await f.controller.selectAccount('a');
    let release;const pending=new Promise(resolve=>{release=resolve;});
    const push=f.controller.runSoloPush(async get=>{await pending;return (await get('https://github.com/owner/repo',true)).account.id;});
    await new Promise(resolve=>setTimeout(resolve,0));
    await assert.rejects(f.controller.selectAccount('b'),{code:'busy'});
    release();assert.equal(await push,1);assert.equal(f.controller.selectedAccount().id,'a');
});


test('ending pair work retains the same representative for later solo commits',async()=>{
    const f=fixture();await f.start();await f.controller.selectAccount('b');await f.controller.command('end');
    assert.equal(f.controller.selectedAccount().state.account.id,2);assert.equal(f.controller.soloCommit('Follow-up').author.name,'Bob');
});

test('cancelling an added account stops that pending connection and preserves the selected representative',async()=>{
    const f=fixture();let views=f.host.accounts.list(),disconnected=[];
    const accounts=f.host.accounts={...f.host.accounts,list:()=>views,
        async begin(){const view={id:'pending',state:{status:'connecting'}};views.push(view);return view;},
        async disconnect(id){disconnected.push(id);views=views.filter(a=>a.id!==id);}};
    await f.controller.selectAccount('b');
    const settings=createPairConnectionSettings({getView:()=>({mode:'desktop',state:{status:'disconnected'}}),getSession:async()=>null,disconnect:async()=>{}},()=>f.controller,accounts);
    await settings.connect('https://github.com/owner/another');await settings.disconnect();
    assert.deepEqual(disconnected,['pending']);assert.equal(f.controller.selectedAccount().id,'b');
});

test('after pair work ends, a push of commits made alone uses the solo path; recorded pair work still asks for a representative',async()=>{
    const f=fixture();await f.start();f.advance(5000);
    const shared=await f.controller.prepareCommit('Together',async()=> 'a');
    await f.controller.recordCommit('b'.repeat(40),shared.collaboration);
    await f.controller.command('end');
    assert.equal(await f.controller.pushNeedsPair(['c'.repeat(40)]),false);
    assert.equal(await f.controller.pushNeedsPair(['b'.repeat(40),'c'.repeat(40)]),true);
    assert.equal(await f.controller.runSoloPush(async get=>(await get('https://github.com/owner/repo',true)).account.id),1);
    const g=fixture();assert.equal(await g.controller.pushNeedsPair([]),false);await g.start();assert.equal(await g.controller.pushNeedsPair([]),true);
});

test('a verified person listed from another session represents as this session\'s participant without duplicating it',async()=>{
    const aliases=people.map(p=>({...p,id:'github-user:'+p.githubUserId}));
    const point={branch:'main',head:'a'.repeat(40)};
    let earlier=createSession({id:'earlier',workspaceId:'workspace',participants:aliases,driver:aliases[1].id,navigator:aliases[0].id,preferredRole:'driver',point,at:10});
    earlier=appendEvent(earlier,{kind:'checkpoint',point},500);
    earlier=appendEvent(earlier,{kind:'commit',oid:'d'.repeat(40),range:{sessionId:'earlier',from:0,to:1},representative:aliases[1].id},500);
    const f=fixture();f.records.set('earlier',earlier);await f.start();
    await f.controller.runPush(['d'.repeat(40)],async(_s,_r,summary)=>summary.totals.find(t=>t.participant.githubUserId===2).participant.id,
        async get=>get('https://github.com/owner/repo',true));
    assert.equal(f.controller.session.participants.length,2);assert.equal(roles(f.controller.session).representative,'b');
    assert.equal(f.requests.at(-1).id,'b');
});

test('connecting a non-participant during pair work succeeds without changing the representative',async()=>{
    const f=fixture();await f.start();await f.controller.selectRepresentative('a');
    let views=f.host.accounts.list();
    const accounts=f.host.accounts={...f.host.accounts,list:()=>views,
        async begin(){const view={id:'carol',state:{status:'connected',account:{id:3,login:'carol'}}};views=[...views,view];return view;}};
    const settings=createPairConnectionSettings({getView:()=>({mode:'desktop',state:{status:'disconnected'}}),getSession:async()=>null,disconnect:async()=>{}},()=>f.controller,accounts);
    await settings.connect('https://github.com/owner/repo');
    assert.equal(roles(f.controller.session).representative,'a');assert.equal(settings.getView().state.account.id,1);
    await settings.connect('https://github.com/owner/repo');
});

test('only an automatic pause offers to resume, and resuming or ending withdraws the offer',async()=>{
    const f=fixture();let changes=0;f.controller.subscribe(()=>{changes++;});
    f.controller.suggestResume();assert.equal(f.controller.resumeSuggested,false);
    await f.start();f.controller.dismissResume();
    await f.controller.command('pause');assert.equal(f.controller.resumeSuggested,false);
    const before=changes;f.controller.suggestResume();assert.equal(f.controller.resumeSuggested,true);assert.ok(changes>before);
    await f.controller.command('note','away');assert.equal(f.controller.resumeSuggested,true);
    await f.controller.command('resume');assert.equal(f.controller.resumeSuggested,false);
    await f.controller.command('pause');f.controller.suggestResume();await f.controller.command('end');
    assert.equal(f.controller.resumeSuggested,false);
});

test('a tab without the edit right uses its own account while nobody pairs',async()=>{
    const f=fixture();f.host.canEdit=()=>false;f.host.accounts.disconnect=async()=>{};
    await f.controller.selectAccount('a');
    assert.equal(f.controller.selectedAccount().id,'a');
    assert.equal(await f.controller.runSoloPush(async get=>(await get('https://github.com/owner/repo',true)).account.id),1);
    await f.controller.signOut('a');assert.equal(f.controller.selectedAccount(),undefined);
    await assert.rejects(f.start(),{code:'otherTab'});
    assert.equal(f.records.size,0);
});

test('pair work in another tab keeps the accounts there, and connecting asks before it signs in',async()=>{
    const f=fixture();let editable=true,opened=0,begun=0;f.host.canEdit=()=>editable;
    await f.controller.selectAccount('a');await f.start();editable=false;
    const revision=f.controller.session.revision;
    assert.equal(f.controller.canSelectAccount(f.host.accounts.list()[0]),false);
    await assert.rejects(f.controller.runSoloPush(async()=>{}),{code:'otherTab'});
    await assert.rejects(f.controller.runPush([],async()=>'a',async()=>{}),{code:'otherTab'});
    f.host.onOpen=async()=>{opened++;};
    f.host.accounts.begin=async()=>{begun++;return f.host.accounts.list()[0];};
    const settings=createPairConnectionSettings({},()=>f.controller,f.host.accounts);
    await assert.rejects(settings.connect('https://github.com/owner/repo',true),{code:'otherTab',message:'otherTab'});
    assert.deepEqual([opened,begun,f.controller.session.revision],[1,0,revision]);
    // The other tab is closed: reading the record again brings the edit right here.
    f.host.onOpen=async()=>{editable=true;};
    await settings.connect('https://github.com/owner/repo',true);
    assert.equal(begun,1);assert.equal(f.controller.selectedAccount().id,'a');
});
