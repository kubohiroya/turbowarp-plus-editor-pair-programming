import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

test('sign-out stays usable during push, shows pending/retry states, clears the representative and retains the timeline',async t=>{
    const server=createServer(async(req,res)=>{
        try{
            if(req.url==='/'){res.setHeader('content-type','text/html');res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/src/styles.css">');return;}
            if(!/^\/(?:dist\/[a-z-]+\.js|src\/styles\.css)$/u.test(req.url))throw Error('path');
            res.setHeader('content-type',req.url.endsWith('.css')?'text/css':'text/javascript');res.end(await readFile(new URL('..'+req.url,import.meta.url)));
        }catch{res.statusCode=404;res.end();}
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
    const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:1100,height:1200}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://avatars.githubusercontent.com/**',route=>route.fulfill({contentType:'image/svg+xml',
        headers:{'access-control-allow-origin':'*'},body:'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="12" fill="#7656b5"/></svg>'}));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.evaluate(async()=>{
        const api=window.api=await import('/dist/index.js'),root=await navigator.storage.getDirectory(),store=api.createIndexedDbStore(indexedDB);
        const workspaceId=await store.workspace(root);
        const people=[{id:'a',githubUserId:1,login:'alice',name:'Alice',email:'a@example.test'},{id:'b',githubUserId:2,login:'bob',name:'Bob',email:'b@example.test'}];
        const views=window.views=people.map(p=>({id:p.id,mode:'desktop',write:true,state:{status:'connected',account:{id:p.githubUserId,login:p.login}}}));
        const accounts={modes:['desktop'],list:()=>views,bind:id=>async()=>({account:{id:id==='a'?1:2,login:id==='a'?'alice':'bob'}}),
            async disconnect(id){const view=views.find(v=>v.id===id),account=view.state.account??view.signOut.account;
                view.state={status:'disconnected'};view.signOut={account,local:'stopped',session:'pending',github:'unconfirmed',retryable:false};
                await new Promise((resolve,reject)=>{window.finishDisconnect=ok=>{
                    if(ok){view.signOut.session='revoked';resolve();}else{view.signOut.retryable=true;reject(Error('offline'));}
                };});},async dispose(){}};
        window.controller=new api.PairController({store,accounts,workspace:async()=>({id:workspaceId,root,
            point:{branch:'main',head:'a'.repeat(40)},remote:'https://github.com/owner/repo.git'}),handoff:async()=>{},showCommit(){}});
        await window.controller.start(people,'a','b','driver');await window.controller.selectRepresentative('a');
        window.sending=window.controller.runPush([],async()=> 'a',async get=>{window.pushStarted=true;
            await new Promise(resolve=>{window.finishPush=resolve;});return get('https://github.com/owner/repo.git',true);})
            .then(()=> 'sent',error=>error.code);
        await api.openPairPanel(document,window.controller,'ja',undefined,true);
    });
    const panel=page.getByRole('dialog',{name:'アカウント・ペアプロ',exact:true});
    const signOut=panel.locator('.tw-pair-account').first().getByRole('button',{name:'このエディターからサインアウト',exact:true});
    assert.equal(await signOut.isEnabled(),true);await signOut.click();
    const confirmation=page.getByRole('dialog',{name:'サインアウトを確認',exact:true});
    await confirmation.getByRole('button',{name:'このエディターからサインアウト',exact:true}).click();
    await panel.getByText('このエディター：利用停止済み',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.controller.selectedAccount()),undefined);
    await page.evaluate(()=>window.finishDisconnect(false));
    await panel.getByRole('button',{name:'失効を再試行',exact:true}).waitFor();
    await page.evaluate(()=>window.finishPush());assert.equal(await page.evaluate(()=>window.sending),'representative');
    assert.equal(await page.evaluate(()=>window.api.roles(window.controller.session).representative),null);
    assert.equal(await page.evaluate(()=>window.views[1].state.status),'connected');
    await panel.getByRole('button',{name:'失効を再試行',exact:true}).click();await page.evaluate(()=>window.finishDisconnect(true));
    await panel.getByText('プロキシ接続：失効を確認',{exact:true}).waitFor();
    assert.equal(await panel.getByText('GitHubトークン：失効は未確認',{exact:true}).isVisible(),true);
    assert.equal(await panel.getByRole('link',{name:/GitHubでアプリ認可を確認/}).getAttribute('href'),'https://github.com/settings/apps/authorizations');
    await panel.getByRole('button',{name:'全員をサインアウト',exact:true}).click();
    await confirmation.getByRole('button',{name:'全員をサインアウト',exact:true}).click();await page.evaluate(()=>window.finishDisconnect(true));
    await page.waitForFunction(()=>window.views.every(v=>v.signOut?.session==='revoked'));
    assert.equal(await page.evaluate(()=>window.controller.session.participants.length),2);
    await panel.getByRole('button',{name:'タイムライン',exact:true}).click();
    assert.equal(await panel.getByText('サインアウトに伴う代表者の解除',{exact:true}).count(),1);
    await panel.getByRole('button',{name:'閉じる',exact:true}).click();
    await page.evaluate(async()=>{
        for(const view of window.views){view.state={status:'connected',account:{id:view.id==='a'?1:2,login:view.id==='a'?'alice':'bob'}};delete view.signOut;}
        const host=window.controller.host;
        window.controller=new window.api.PairController(host);
        await window.controller.start([{id:'legacy-a',login:'alice',name:'Alice',email:'a@example.test'},
            {id:'legacy-b',login:'bob',name:'Bob',email:'b@example.test'}],'legacy-a','legacy-b','driver');
        await window.api.openPairPanel(document,window.controller,'ja',undefined,true);
    });
    assert.equal(await panel.locator('table img').count(),0);
    const first=panel.locator('.tw-pair-account').first();
    await first.getByLabel('保存済みの参加者',{exact:true}).selectOption('legacy-a');
    await first.getByRole('button',{name:'保存済みの参加者を本人確認',exact:true}).click();
    const link=page.getByRole('dialog',{name:'保存済みの参加者を本人確認',exact:true});
    assert.equal(await link.getByText('GitHubユーザーID: 1',{exact:true}).isVisible(),true);
    await link.getByRole('button',{name:'確定',exact:true}).click();
    await page.waitForFunction(()=>window.controller.session.participants[0].githubUserId===1);
    assert.equal(await page.evaluate(()=>window.controller.session.participants[0].id),'legacy-a');
    await panel.getByRole('button',{name:'タイムライン',exact:true}).click();
    assert.equal(await panel.getByText('GitHubアカウントの本人確認',{exact:true}).count(),1);
    assert.equal(await panel.locator('table img').getAttribute('src'),'https://avatars.githubusercontent.com/u/1?s=64');
    assert.deepEqual(errors,[]);
});
