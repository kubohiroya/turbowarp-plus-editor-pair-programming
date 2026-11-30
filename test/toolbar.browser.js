import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

test('toolbar icon opens the panel and tracks driver, pause, end and controller lifetime', async t => {
    const server = createServer(async (req, res) => {
        try {
            if (req.url === '/') {
                res.setHeader('content-type', 'text/html');
                res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/src/styles.css"><header></header>'); return;
            }
            if (!/^\/(?:dist\/[a-z-]+\.js|src\/styles\.css)$/u.test(req.url)) throw Error('path');
            res.setHeader('content-type', req.url.endsWith('.css') ? 'text/css' : 'text/javascript');
            res.end(await readFile(new URL('..' + req.url, import.meta.url)));
        } catch {res.statusCode = 404; res.end();}
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const browser = await chromium.launch({headless: true}); t.after(() => browser.close());
    const page = await browser.newPage(), errors = []; page.on('pageerror', error => errors.push(error.message));
    const avatarRequests = [];
    await page.context().addCookies([{name: 'avatar-test-cookie', value: 'MUST_NOT_BE_SENT',
        domain: 'avatars.githubusercontent.com', path: '/', secure: true, sameSite: 'None'}]);
    await page.route('https://avatars.githubusercontent.com/**', async route => {
        avatarRequests.push({url: route.request().url(), headers: await route.request().allHeaders()});
        if (new URL(route.request().url()).pathname === '/u/2') return route.abort();
        return route.fulfill({contentType: 'image/svg+xml', headers: {'access-control-allow-origin': '*'},
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="12" fill="#7656b5"/></svg>'});
    });
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.evaluate(async () => {
        const api = window.api = await import('/dist/index.js');
        window.vm = {};
        window.folderOpened = 0;
        window.unmount = api.mountPairProgrammingControls(document.querySelector('header'), window.vm, 'ja', {openFolder: () => {window.folderOpened++;}});
    });
    const trigger = page.locator('.tw-pair-trigger'), name = trigger.locator('.tw-pair-trigger__driver');
    assert.equal(await trigger.isEnabled(), true); assert.equal(await trigger.getAttribute('data-state'), 'unavailable');
    assert.equal(await trigger.textContent(), '👥');
    assert.equal(await trigger.getAttribute('aria-haspopup'), 'dialog');
    // Without a Git project folder the button explains how to start and offers the host's folder chooser.
    await trigger.click();
    const guide = page.getByRole('dialog', {name: 'ペアプログラミング', exact: true});
    assert.match(await guide.textContent(), /Git管理された作品フォルダーを開くと/);
    const closeGuide = guide.getByRole('button', {name: '閉じる', exact: true});
    assert.equal((await closeGuide.textContent()).trim(), ''); assert.equal(await closeGuide.getAttribute('title'), '閉じる');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), '作品フォルダーを開く');
    await guide.getByRole('button', {name: '作品フォルダーを開く', exact: true}).click();
    assert.equal(await guide.count(), 0); assert.equal(await page.evaluate(() => window.folderOpened), 1);
    assert.equal(await page.evaluate(() => document.activeElement?.className), 'tw-pair-trigger');
    await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory(), store = window.api.createIndexedDbStore(indexedDB);
        const id = await store.workspace(root);
        window.controller = new window.api.PairController({store,
            accounts: {modes: [], list: () => [], dispose: async () => {}}, handoff: async () => {},
            workspace: async () => ({id, root, point: {branch: 'main', head: 'a'.repeat(40)}, remote: null}), showCommit() {}});
        window.unregister = window.api.registerPairController(window.vm, window.controller);
        window.people = [{id: 'github:alice', githubUserId: 1, login: 'alice', name: '田中 & Alice', email: 'alice@example.test'},
            {id: 'github:bob', githubUserId: 2, login: 'bob', name: '佐藤とても長い表示名'.repeat(8), email: 'bob@example.test'}];
    });
    assert.equal(await trigger.isEnabled(), true);
    await trigger.click();
    const panel = page.getByRole('dialog', {name: 'アカウント・ペアプロ', exact: true}); await panel.waitFor();
    const closePanel = panel.getByRole('button', {name: '閉じる', exact: true});
    // Like the other dialogs, the close button is an X icon: no visible text, a localized title and accessible name.
    assert.equal((await closePanel.textContent()).trim(), ''); assert.equal(await closePanel.getAttribute('title'), '閉じる');
    assert.equal(await closePanel.locator('svg').count(), 1);
    await closePanel.click();
    await page.evaluate(() => window.controller.start(window.people, 'github:alice', 'github:bob', 'driver'));
    assert.equal(await name.textContent(), '田中 & Alice');
    await trigger.locator('.tw-pair-avatar[data-loaded="true"]').waitFor();
    assert.equal(await trigger.locator('img').getAttribute('src'), 'https://avatars.githubusercontent.com/u/1?s=64');
    assert.match(await trigger.getAttribute('aria-label'), /ドライバー: 田中 & Alice \/ ナビゲーター: 佐藤/);
    await page.evaluate(() => window.controller.swap('continue'));
    await page.waitForFunction(() => document.querySelector('.tw-pair-trigger__portrait .tw-pair-avatar')?.textContent === 'B' &&
        !document.querySelector('.tw-pair-trigger__portrait img'));
    assert.equal(await trigger.locator('.tw-pair-avatar__fallback').isVisible(), true);
    assert.equal(await name.textContent(), await page.evaluate(() => window.people[1].name));
    assert.equal(await name.evaluate(element => element.scrollWidth > element.clientWidth), true);
    const resume = page.getByRole('button', {name: '休憩中です。ペア作業を再開しますか？', exact: true});
    await page.evaluate(() => window.controller.command('pause'));
    assert.equal(await trigger.getAttribute('data-state'), 'paused'); assert.match(await name.textContent(), /⏸$/);
    // A pause the pair chose stays quiet; an automatic pause offers to resume.
    assert.equal(await resume.count(), 0);
    await page.evaluate(() => window.controller.suggestResume());
    assert.equal(await resume.isVisible(), true); assert.equal(await page.locator('.tw-pair-resume').getAttribute('aria-live'), 'polite');
    await page.getByRole('button', {name: '休憩を続ける', exact: true}).click();
    assert.equal(await resume.count(), 0); assert.equal(await trigger.getAttribute('data-state'), 'paused');
    await page.evaluate(() => window.controller.suggestResume());
    await resume.click();
    await page.waitForFunction(() => document.querySelector('.tw-pair-trigger')?.dataset.state === 'active');
    assert.doesNotMatch(await name.textContent(), /⏸/); assert.equal(await resume.count(), 0);
    await page.evaluate(() => window.controller.command('end'));
    assert.equal(await name.isVisible(), false); assert.equal(await trigger.getAttribute('aria-label'), 'ペアプログラミング');
    await page.evaluate(() => window.unregister()); assert.equal(await trigger.getAttribute('data-state'), 'unavailable');
    await page.evaluate(() => window.unmount()); assert.equal(await trigger.count(), 0);
    assert.equal(await page.locator('.tw-pair-resume').count(), 0);
    assert.ok(avatarRequests.some(request => new URL(request.url).pathname === '/u/1'));
    assert.ok(avatarRequests.some(request => new URL(request.url).pathname === '/u/2'));
    for (const request of avatarRequests) {
        assert.equal(request.headers.cookie, undefined); assert.equal(request.headers.authorization, undefined);
        assert.equal(request.headers.referer, undefined);
    }
    assert.deepEqual(errors, []);
});
