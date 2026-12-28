import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from '@playwright/test';
import {head, serve} from './server.js';

test('the panel follows the open folder, keeps a note being written and moves to another window', async t => {
    const origin = await serve(t, `<!doctype html><html lang="ja">${head}<main style="height:400px;display:flex"></main>`);
    const browser = await chromium.launch({headless: true}); t.after(() => browser.close());
    const page = await browser.newPage(), errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.route('https://avatars.githubusercontent.com/**', route => route.abort());
    await page.goto(origin);
    await page.evaluate(async () => {
        const api = window.api = await import('/dist/index.js'), root = await navigator.storage.getDirectory(), vm = window.vm = {};
        window.folder = null; window.chosen = 0;
        window.panel = api.mountPairPanel(document.querySelector('main'), vm, 'ja', {openFolder: () => {window.chosen++;}});
        window.connect = () => {
            const accounts = {modes: [], list: () => [], dispose: async () => {}, bind: () => async () => null};
            window.pair = api.createPairProgrammingIntegration({vm, document, locale: 'ja', accounts,
                getRepository: () => window.folder && {root, current: () => true}, inspect: async () => ({point: {branch: 'main', head: null}, remote: null}),
                outgoing: async () => [], hasCommit: async () => false, showCommit() {}, commitForHandoff: async () => {}, switchBranch: async () => {}, getSession: async () => null});
        };
    });
    const main = page.locator('main'), open = main.getByRole('button', {name: '作品フォルダーを開く', exact: true});
    // Before the integration exists, and then without a folder, the panel explains how to start.
    assert.match(await main.textContent(), /Git管理された作品フォルダーを開くと/);
    await open.click(); assert.equal(await page.evaluate(() => window.chosen), 1);
    await page.evaluate(() => window.connect());
    await open.waitFor(); assert.equal(await open.count(), 1);
    await page.evaluate(() => {window.folder = {}; return window.pair.restore();});
    await main.getByRole('button', {name: 'ペア作業を開始', exact: true}).waitFor();
    assert.equal(await open.count(), 0);
    // Work that ends in the panel is offered again; a session started elsewhere appears without reopening it.
    await page.evaluate(() => window.pair.controller.start([{id: 'a', githubUserId: 1, login: 'alice', name: 'Alice', email: 'a@example.test'},
        {id: 'b', githubUserId: 2, login: 'bob', name: 'Bob', email: 'b@example.test'}], 'a', 'b', 'driver'));
    await main.getByRole('button', {name: '役割を交代', exact: true}).waitFor();
    await main.getByRole('button', {name: 'タイムライン', exact: true}).click();
    const note = main.getByLabel('振り返りメモ', {exact: true});
    await note.fill('途中のメモ'); await note.press('Home');
    await page.evaluate(() => window.pair.controller.setPreference('navigator'));
    await main.getByText('代表者の既定候補', {exact: true}).waitFor();
    assert.equal(await note.inputValue(), '途中のメモ');
    assert.deepEqual(await note.evaluate(field => [field === document.activeElement, field.selectionStart]), [true, 0]);
    // Text still being composed is not replaced; the change appears once it is settled.
    await note.dispatchEvent('compositionstart');
    const kept = await note.elementHandle();
    await page.evaluate(() => window.pair.controller.command('pause'));
    assert.equal(await kept.evaluate(field => field.isConnected), true);
    await note.dispatchEvent('compositionend');
    await main.getByText('休憩', {exact: true}).waitFor();
    // In a separate window the dialogs open where the pair is working.
    const popup = page.waitForEvent('popup');
    await page.evaluate(() => {window.other = window.open('about:blank'); window.other.document.body.append(document.querySelector('main'));});
    const other = await popup;
    await other.evaluate(() => {document.hasFocus = () => true;});
    assert.equal(await page.evaluate(() => window.api.pairDialogDocument(window.pair.controller, document) === window.other.document), true);
    await other.getByRole('button', {name: 'ペアプロ', exact: true}).click();
    await other.getByRole('button', {name: '再開', exact: true}).click();
    await page.waitForFunction(() => !window.api.roles(window.pair.controller.session).paused);
    // Closing the folder brings the guidance back, also when the same folder is opened again afterwards.
    await page.evaluate(() => {window.folder = null; return window.pair.restore();});
    await other.getByRole('button', {name: '作品フォルダーを開く', exact: true}).waitFor();
    await page.evaluate(() => {window.folder = {}; return window.pair.restore();});
    await other.getByRole('button', {name: '役割を交代', exact: true}).waitFor();
    await page.evaluate(async () => {window.panel.dispose(); await window.pair.dispose();});
    assert.equal(await other.locator('.tw-pair-panel').count(), 0);
    assert.deepEqual(errors, []);
});
