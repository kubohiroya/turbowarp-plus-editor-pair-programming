import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {head, serve} from './server.js';

test('headless pair UI records swaps, preserves shared attribution, hands push to another account and restores IndexedDB',async t=>{
    const origin=await serve(t,`<!doctype html><html lang="ja"><head>${head}</head><body></body></html>`);
    const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:1040,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://avatars.githubusercontent.com/**', route=>route.fulfill({
        contentType:'image/svg+xml',headers:{'access-control-allow-origin':'*'},
        body:'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="12" fill="#7656b5"/></svg>'}));
    await page.goto(origin);
    await page.evaluate(async()=>{
        const api=window.api=await import('/dist/index.js'),root=await navigator.storage.getDirectory();
        const store=window.store=api.createIndexedDbStore(indexedDB),id=await store.workspace(root);
        window.time=1000000;window.sent=[];
        const accounts={modes:['desktop'],list:()=>['alice','bob'].map(login=>({id:login,write:true,state:{status:'connected',account:{id:login==='alice'?1:2,login}}})),
            bind:login=>async(remote,write)=>{window.sent.push({login,remote,write});return {connection:{mode:'desktop',proxyOrigin:'http://127.0.0.1:4000'},account:{id:login==='alice'?1:2,login},bearer:'SECRET_ONLY_IN_MEMORY',expiresAt:Date.now()+60000};},
            refresh:async id=>({id,state:{status:'connected',account:{login:id}}}),dispose:async()=>{}};
        const host=window.host={store,accounts,now:()=>window.time,workspace:async()=>({id,root,point:{branch:'main',head:'a'.repeat(40)},remote:'https://github.com/owner/repo.git'}),
            handoff:async()=>{},showCommit:oid=>{window.opened=oid;},hasCommit:async()=>true};
        window.controller=new api.PairController(host);await api.openPairPanel(document,window.controller,'ja');
    });
    const panel=page.getByRole('dialog',{name:'ペアプログラミング',exact:true}),people=page.getByRole('dialog',{name:'アカウント',exact:true});
    const start=panel.getByRole('button',{name:'ペア作業を開始',exact:true});
    assert.equal(await start.isDisabled(),true);
    await panel.getByRole('button',{name:'アカウントの管理',exact:true}).click();
    // The accounts are drawn once the dialog has read the open folder.
    await people.locator('.tw-pair-account').nth(1).waitFor();
    assert.equal(await people.locator('.tw-pair-account img').count(),2);

    await people.getByLabel('本人が確認したコミット用メール').nth(0).fill('alice@example.test');
    await people.getByLabel('本人が確認したコミット用メール').nth(1).fill('bob@example.test');
    await people.getByRole('button',{name:'閉じる',exact:true}).click();
    await start.click();
    await page.waitForFunction(()=>window.controller.session?.events.length===1);
    await page.evaluate(()=>{window.time+=40000;});
    await panel.getByRole('button',{name:'役割を交代',exact:true}).click();
    await page.waitForFunction(()=>window.controller.session.events.some(e=>e.kind==='swap'));
    assert.match(await panel.getByLabel('ドライバー',{exact:true}).locator('..').locator('img').getAttribute('src'),/\/u\/2\?s=64$/);
    assert.equal(await panel.locator('.tw-pair-timeline').count(),0);
    await panel.getByRole('button',{name:'タイムライン',exact:true}).click();
    const look=name=>panel.locator('nav').getByRole('button',{name,exact:true}).evaluate(b=>{const s=getComputedStyle(b);return [s.fontWeight,s.boxShadow].join(' ');});
    assert.notEqual(await look('タイムライン'),await look('ペアプロ'),'the selected panel button looks different from the others');
    assert.equal(await panel.locator('table .tw-pair-avatar').count(),2);
    assert.equal(await panel.locator('.tw-pair-timeline li').last().locator('.tw-pair-avatar').count(),2);
    assert.equal(await panel.getByRole('button',{name:'役割を交代',exact:true}).count(),0);
    await panel.getByRole('button',{name:'ペアプロ',exact:true}).click();
    await page.evaluate(()=>{window.time+=20000;});
    await panel.getByRole('button',{name:'休憩',exact:true}).click();
    await page.waitForFunction(()=>window.api.roles(window.controller.session).paused);
    await page.evaluate(()=>{window.time+=100000;});
    await panel.getByRole('button',{name:'再開',exact:true}).click();
    await page.waitForFunction(()=>!window.api.roles(window.controller.session).paused);
    await panel.getByRole('button',{name:'タイムライン',exact:true}).click();
    await panel.getByLabel('振り返りメモ').fill('衝突判定の方法を相談 <img src=x onerror=alert(1)>');
    await panel.getByRole('button',{name:'メモを追加',exact:true}).click();
    await page.waitForFunction(()=>window.controller.session.events.some(e=>e.kind==='note'));
    assert.equal(await panel.locator('img[src="x"]').count(),0);
    await panel.getByRole('button',{name:'閉じる',exact:true}).click();
    await page.evaluate(()=>{window.preparing=window.controller.prepareCommit('衝突判定を追加',(s,r)=>window.api.confirmRepresentative(document,window.controller,'ja',s,[r],'commit','衝突判定を追加'));});
    const confirmation=page.getByRole('dialog',{name:'共同コミットを確認',exact:true});
    await confirmation.waitFor();
    // Shared frame: the × in the header bar closes, cancel sits left of confirm, and screen changes stay in the body.
    assert.equal(await confirmation.locator('.tw-plus-dialog__header').getByRole('button',{name:'閉じる',exact:true}).count(),1);
    assert.deepEqual(await confirmation.locator('.tw-plus-dialog-actions > button').evaluateAll(buttons=>buttons.map(b=>b.dataset.dialogAction)),['cancel','confirm']);
    assert.equal(await confirmation.locator('.tw-plus-dialog-actions').getByRole('button',{name:'GitHubアカウント',exact:true}).count(),0);
    await confirmation.screenshot({path:fileURLToPath(new URL('../test-results/pair-commit-dialog.png',import.meta.url))});assert.equal(await confirmation.getByLabel('代表者',{exact:true}).inputValue(),'github-user:1');
    assert.match(await confirmation.getByLabel('代表者',{exact:true}).locator('..').locator('img').getAttribute('src'),/\/u\/1\?s=64$/);
    assert.equal(await confirmation.locator('li .tw-pair-avatar').count(),2);
    await confirmation.getByRole('button',{name:'確定',exact:true}).click();
    const prepared=await page.evaluate(async()=>{window.prepared=await window.preparing;await window.controller.recordCommit('b'.repeat(40),window.prepared.collaboration);return window.prepared;});
    assert.equal(prepared.author.name,'alice');assert.match(prepared.message,/Drivers: alice.*bob/);assert.match(prepared.message,/Navigators: alice.*bob/);
    assert.match(prepared.message,/Co-authored-by: bob <bob@example.test>/);
    await page.evaluate(()=>{window.push=window.controller.runPush(['b'.repeat(40)],(s,r)=>window.api.confirmRepresentative(document,window.controller,'ja',s,r,'push'),async get=>{await get('https://github.com/owner/repo.git',true);});});
    const pushing=page.getByRole('dialog',{name:'プッシュする代表者を確認',exact:true});await pushing.waitFor();
    await pushing.getByLabel('代表者',{exact:true}).selectOption('github-user:2');
    assert.match(await pushing.getByLabel('代表者',{exact:true}).locator('..').locator('img').getAttribute('src'),/\/u\/2\?s=64$/);
    await pushing.getByRole('button',{name:'確定',exact:true}).click();
    await page.evaluate(()=>window.push);
    const result=await page.evaluate(async()=>{
        const s=await window.store.load(window.controller.session.id),totals=window.api.roleTotals(s);
        const next=new window.api.PairController(window.host);await next.open();window.restored=next;
        await window.api.openPairPanel(document,next,'ja',undefined,false,false,undefined,true);return {s,totals,sent:window.sent,author:window.prepared.author};
    });
    assert.equal(result.sent[0].login,'bob');assert.equal(result.author.name,'alice');
    assert.equal(result.totals[0].driverMs,40000);assert.equal(result.totals[1].driverMs,20000);
    assert.doesNotMatch(JSON.stringify(result.s),/SECRET_ONLY_IN_MEMORY|bearer|accessToken/);
    await page.getByRole('button',{name:'bbbbbbbb',exact:true}).click();assert.equal(await page.evaluate(()=>window.opened),'b'.repeat(40));
    await page.screenshot({path:fileURLToPath(new URL('../test-results/pair-timeline.png',import.meta.url)),fullPage:true});
    const conflict=await page.evaluate(async()=>{
        const old=await window.store.load(window.controller.session.id),at=old.events.at(-1).at;
        const results=await Promise.allSettled([
            window.store.save(window.api.appendEvent(old,{kind:'note',text:'first'},at),old.revision),
            window.store.save(window.api.appendEvent(old,{kind:'note',text:'second'},at),old.revision)
        ]);return results.map(r=>r.status==='rejected'?r.reason.code:r.status).sort();
    });
    assert.deepEqual(conflict,['conflict','fulfilled']);
    const leases=await page.evaluate(async()=>{
        const workspace=await window.host.workspace();
        const options={vm:{},document,locale:'ja',accounts:window.host.accounts,
            getRepository:()=>({root:workspace.root,current:()=>true}),inspect:async()=>({point:workspace.point,remote:workspace.remote}),
            outgoing:async()=>[],hasCommit:async()=>true,showCommit(){},commitForHandoff:async()=>{},switchBranch:async()=>{},getSession:async()=>null};
        const first=window.api.createPairProgrammingIntegration(options),second=window.api.createPairProgrammingIntegration({...options,vm:{}});
        await first.restore();await second.restore();const before=[first.controller.editable,second.controller.editable];
        let rejected;try{await second.controller.command('resume');}catch(e){rejected=e.code;}
        first.dispose();await second.restore();const after=second.controller.editable;second.dispose();return {before,after,rejected};
    });
    assert.deepEqual(leases,{before:[true,false],after:true,rejected:'otherTab'});
    assert.deepEqual(errors,[]);
});
