import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestAccount} from '../dist/account-request.js';

test('the pool receives the named request or its exact legacy argument order', async () => {
    const legacy = {begin: (...args) => args, restoreDesktop: (...args) => args};
    const modern = {...legacy, beginWithAccess: (remote, request) => [remote, request]};
    for (let mask = 0; mask < 8; mask++) {
        const write = !!(mask & 1), review = !!(mask & 2), issues = !!(mask & 4);
        const request = {mode: 'desktop', write, review, issues, auth: {method: 'github-app'}};
        assert.deepEqual(await requestAccount(modern, 'repo', request), ['repo', request]);
        assert.deepEqual(await requestAccount(legacy, 'repo', request),
            ['repo', 'desktop', write, review, request.auth, false, issues]);
        assert.deepEqual(await requestAccount(legacy, 'repo', {...request, restore: true}),
            ['repo', write, review, issues]);
    }
    assert.deepEqual(await requestAccount(legacy, 'repo', {}), ['repo', undefined, false, false, undefined, false, false]);
});
