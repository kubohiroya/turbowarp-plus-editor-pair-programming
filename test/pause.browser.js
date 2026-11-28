import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

test('hiding the page pauses pair work and returning offers to resume instead of resuming silently',async t=>{
    const server=createServer(async(req,res)=>{
        try{
            if(req.url==='/'){res.setHeader('content-type','text/html');res.end('<!doctype html><html lang="ja"><meta charset="utf-8"><link rel="stylesheet" href="/src/styles.css"><header></header>');return;}
            if(!/^\/(?:dist\/[a-z-]+\.js|src\/styles\.css)$/u.test(req.url))throw Error('path');
            res.setHeader('content-type',req.url.endsWith('.css')?'text/css':'text/javascript');res.end(await readFile(new URL('..'+req.url,import.meta.url)));
        }catch{res.statusCode=404;res.end();}
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
    const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
    const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.evaluate(async()=>{
        const api=await import('/dist/index.js'),root=await navigator.storage.getDirectory(),vm=window.vm={};
        let hidden=false;Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>hidden?'hidden':'visible'});
        window.setHidden=value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'));};
        const accounts={modes:[],list:()=>[],dispose:async()=>{},bind:()=>async()=>null};
        const pair=window.pair=api.createPairProgrammingIntegration({vm,document,locale:'ja',accounts,
            getRepository:()=>({root,current:()=>true}),inspect:async()=>({point:{branch:'main',head:null},remote:null}),
            outgoing:async()=>[],hasCommit:async()=>false,showCommit(){},commitForHandoff:async()=>{},switchBranch:async()=>{},getSession:async()=>null});
        await pair.restore();
        await pair.controller.start([{id:'a',githubUserId:1,login:'alice',name:'Alice',email:'a@example.test'},
            {id:'b',githubUserId:2,login:'bob',name:'Bob',email:'b@example.test'}],'a','b','driver');
        api.mountPairProgrammingControls(document.querySelector('header'),vm,'ja');
    });
    const resume=page.getByRole('button',{name:'休憩中です。ペア作業を再開しますか？',exact:true});
    assert.equal(await resume.count(),0);
    await page.evaluate(()=>window.setHidden(true));
    await page.waitForFunction(()=>document.querySelector('.tw-pair-trigger')?.dataset.state==='paused');
    await page.evaluate(()=>window.setHidden(false));
    await resume.waitFor();
    // Returning alone does not resume: the time away stays recorded as a pause until the pair resumes.
    assert.equal(await page.evaluate(()=>window.pair.controller.session.events.at(-1).kind),'pause');
    await resume.click();
    await page.waitForFunction(()=>document.querySelector('.tw-pair-trigger')?.dataset.state==='active');
    assert.deepEqual(await page.evaluate(()=>window.pair.controller.session.events.map(e=>e.kind)),['start','pause','resume']);
    assert.equal(await resume.count(),0);
    await page.evaluate(()=>window.pair.dispose());
    assert.deepEqual(errors,[]);
});
