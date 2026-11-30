import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from '@playwright/test';
import {head, serve} from './server.js';

test('an unreadable stored session is skipped and kept while the readable ones still load',async t=>{
    const origin=await serve(t,`<!doctype html>${head}`);
    const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
    const page=await browser.newPage();
    await page.goto(origin);
    const result=await page.evaluate(async()=>{
        const api=await import('/dist/index.js'),store=api.createIndexedDbStore(indexedDB);
        const people=[{id:'a',githubUserId:1,login:'alice',name:'Alice',email:'a@example.test'},{id:'b',githubUserId:2,login:'bob',name:'Bob',email:'b@example.test'}];
        const make=(id,workspaceId,at)=>api.createSession({id,workspaceId,participants:people,driver:'a',navigator:'b',preferredRole:'driver',point:{branch:'main',head:null},at});
        await store.save(make('readable','w1',1000),null);await store.save(make('other-workspace','w2',3000),null);
        const future={...make('future','w1',2000),schema:2};
        await new Promise((resolve,reject)=>{const open=indexedDB.open('tw-plus-pair-programming',1);open.onerror=()=>reject(open.error);open.onsuccess=()=>{
            const tx=open.result.transaction('sessions','readwrite');tx.objectStore('sessions').put(future);tx.oncomplete=()=>{open.result.close();resolve();};tx.onerror=()=>reject(tx.error);};});
        const listed=(await store.list('w1')).map(s=>s.id);
        const kept=await new Promise((resolve,reject)=>{const open=indexedDB.open('tw-plus-pair-programming',1);open.onerror=()=>reject(open.error);open.onsuccess=()=>{
            const request=open.result.transaction('sessions').objectStore('sessions').get('future');request.onsuccess=()=>{open.result.close();resolve(request.result.schema);};};});
        return {listed,kept};
    });
    assert.deepEqual(result.listed,['readable']);assert.equal(result.kept,2);
});
