import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

test('header account menu shares identity, keeps roles, supports keyboard and account addition, and clears on sign-out', async t => {
    const server=createServer(async(req,res)=>{
        try {
            if(req.url==='/') {res.setHeader('content-type','text/html');res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/src/styles.css"><header style="display:flex;justify-content:space-between"><div id="pair"></div><div id="account"></div></header>');return;}
            if(!/^\/(?:dist\/[a-z-]+\.js|src\/styles\.css)$/u.test(req.url))throw Error('path');
            res.setHeader('content-type',req.url.endsWith('.css')?'text/css':'text/javascript');res.end(await readFile(new URL('..'+req.url,import.meta.url)));
        } catch {res.statusCode=404;res.end();}
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
    const browser=await chromium.launch({headless:true});t.after(()=>browser.close());const page=await browser.newPage();
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://avatars.githubusercontent.com/**',route=>route.fulfill({contentType:'image/svg+xml',headers:{'access-control-allow-origin':'*'},body:'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="12" fill="blue"/></svg>'}));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.evaluate(async()=>{
        const api=window.api=await import('/dist/index.js'),vm=window.vm={},root=await navigator.storage.getDirectory(),store=api.createIndexedDbStore(indexedDB),id=await store.workspace(root);
        const people=window.people=[{id:'a',githubUserId:1,login:'alice',name:'Alice',email:'a@example.test'},{id:'b',githubUserId:2,login:'bob',name:'Bob',email:'b@example.test'}];
        let views=people.map(p=>({id:p.id,write:true,mode:'desktop',state:{status:'connected',account:{id:p.githubUserId,login:p.login}}}));const listeners=new Set();
        const accounts={modes:['desktop'],list:()=>views,subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener);},
            async begin(remote,mode,write,review){window.added={remote,mode,write,review};const view={id:'new',mode,write,review,state:{status:'connecting'},authorization:{url:'https://github.com/login/device',userCode:'ABCD-EFGH'}};views.push(view);listeners.forEach(fn=>fn());return view;},
            async refresh(id){const view=views.find(v=>v.id===id);view.state={status:'connected',account:{id:3,login:'carol'}};listeners.forEach(fn=>fn());return view;},
            async disconnect(id){views=views.filter(a=>a.id!==id);listeners.forEach(fn=>fn());},async dispose(){},bind:id=>async()=>({account:views.find(a=>a.id===id).state.account})};
        const controller=window.controller=new api.PairController({accounts,store,workspace:async()=>({id,root,point:{branch:'main',head:null},remote:'https://github.com/owner/repo'}),handoff:async()=>{},showCommit(){}});
        window.unregister=api.registerPairController(vm,controller);window.unmount=api.mountPairAccountControls(document.querySelector('#account'),vm,'ja');api.mountPairProgrammingControls(document.querySelector('#pair'),vm,'ja');
    });
    const trigger=page.locator('.tw-pair-account-trigger'),menu=page.getByRole('menu',{name:'アカウント・ペアプロ',exact:true});
    await trigger.focus();await page.keyboard.press('ArrowDown');await menu.waitFor();
    assert.equal(await menu.getByRole('menuitemradio',{name:'このアカウントを使う @alice',exact:true}).evaluate(e=>e===document.activeElement),true);
    await page.keyboard.press('End');await page.keyboard.press('Escape');assert.equal(await trigger.evaluate(e=>e===document.activeElement),true);
    await trigger.click();await menu.getByRole('menuitemradio',{name:'このアカウントを使う @bob',exact:true}).click();
    assert.equal(await trigger.locator('img').getAttribute('src'),'https://avatars.githubusercontent.com/u/2?s=64');
    assert.equal(await page.evaluate(()=>window.controller.session),null);
    await trigger.click();
    assert.equal(await menu.locator('strong').textContent(),'コミットに使うアカウント');
    assert.equal(await trigger.getAttribute('title'),'アカウント・ペアプロ — 使用中: @bob');
    assert.deepEqual(await menu.getByRole('menuitem').evaluateAll(items=>items.map(i=>i.textContent).slice(0,3)),['GitHubアカウントを追加','アカウントの管理','ペアプログラミング']);
    await menu.getByRole('menuitem',{name:'アカウントの管理',exact:true}).click();
    const panel=page.getByRole('dialog',{name:'アカウント・ペアプロ',exact:true});
    await panel.getByRole('button',{name:'✓ 使用中',exact:true}).waitFor();
    await panel.getByLabel('本人が確認したコミット用メール').nth(1).fill('bob@example.test');
    assert.equal(await page.evaluate(()=>window.controller.soloCommit('Solo').author.email),'bob@example.test');
    await panel.getByRole('button',{name:'閉じる',exact:true}).click();
    await page.waitForFunction(()=>document.activeElement?.matches('.tw-pair-account-trigger'));
    await page.evaluate(()=>window.controller.start(window.people,'a','b','driver'));
    await trigger.click();await menu.getByRole('menuitemradio',{name:'このアカウントを使う @alice',exact:true}).click();
    await page.waitForFunction(()=>window.api.roles(window.controller.session).representative==='a');
    assert.equal(await page.evaluate(()=>window.api.roles(window.controller.session).driver),'a');
    await trigger.click();await menu.getByRole('menuitemradio',{name:'このアカウントを使う @bob',exact:true}).click();
    await page.waitForFunction(()=>window.api.roles(window.controller.session).representative==='b');
    assert.equal(await page.evaluate(()=>window.api.roles(window.controller.session).driver),'a');
    assert.equal(await page.locator('.tw-pair-trigger__driver').textContent(),'Alice');
    await trigger.click();await menu.getByRole('menuitem',{name:'GitHubアカウントを追加',exact:true}).click();
    assert.equal(await panel.getByLabel('GitHubリポジトリURL',{exact:true}).inputValue(),'https://github.com/owner/repo');
    await panel.getByRole('button',{name:'GitHubアカウントを追加',exact:true}).click();
    await panel.getByText('ABCD-EFGH',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.added),{remote:'https://github.com/owner/repo',mode:'desktop',write:false,review:false});
    await panel.locator('.tw-pair-account').filter({hasText:'ABCD-EFGH'}).getByRole('button',{name:'認証完了を確認',exact:true}).click();
    await panel.getByText('@carol',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'閉じる',exact:true}).click();
    await trigger.click();assert.equal(await menu.getByRole('menuitemradio',{name:'このアカウントを使う @carol',exact:true}).isDisabled(),true);
    await menu.getByRole('menuitem',{name:'@bob — このエディターからサインアウト',exact:true}).click();
    const confirmation=page.getByRole('dialog',{name:'サインアウトを確認',exact:true});
    await confirmation.getByRole('button',{name:'このエディターからサインアウト',exact:true}).click();
    await page.waitForFunction(()=>window.api.roles(window.controller.session).representative===null);
    assert.equal(await trigger.locator('img').count(),0);assert.equal(await page.locator('.tw-pair-trigger__driver').textContent(),'Alice');
    await page.evaluate(()=>{window.unregister();window.unmount();});assert.equal(await trigger.count(),0);assert.equal(await menu.count(),0);assert.deepEqual(errors,[]);
});
