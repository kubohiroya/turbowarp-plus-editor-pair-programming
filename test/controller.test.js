import assert from 'node:assert/strict';
import test from 'node:test';
import {PairController,roles,createPairConnectionSettings} from '../dist/index.js';
const people=[{id:'a',login:'alice',name:'Alice',email:'alice@example.test'},
    {id:'b',login:'bob',name:'Bob',email:'bob@example.test'}];
function fixture(){
    let time=1000,rootId='workspace',failSave=false,failHandoff=false;
    const records=new Map(), requests=[];
    const store={async list(id){return [...records.values()].filter(s=>s.workspaceId===id);},async load(id){return records.get(id)??null;},
        async save(s,rev){if(failSave)throw Error('disk full');assert.equal(records.get(s.id)?.revision??null,rev);records.set(s.id,structuredClone(s));}};
    const accounts={modes:['desktop'],list:()=>people.map(p=>({id:p.id,state:{status:'connected',account:{login:p.login}}})),
        bind:id=>async(remote,write)=>{requests.push({id,remote,write});return {account:{login:people.find(p=>p.id===id).login},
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
    await settings.getSession('https://github.com/o/r',true);assert.equal(fallbackCalls,1);
    await f.start();assert.equal(settings.getView().write,true);
    assert.equal(await settings.getSession('https://github.com/o/r',true),null);assert.equal(fallbackCalls,1);
    await f.controller.selectRepresentative('b');
    assert.equal((await settings.getSession('https://github.com/o/r',true)).account.login,'bob');
    assert.equal(fallbackCalls,1);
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
