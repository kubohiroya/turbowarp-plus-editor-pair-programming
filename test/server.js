// SPDX-License-Identifier: MPL-2.0
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

const own = new URL('../', import.meta.url);
const windows = new URL('../node_modules/@kubohiroya/turbowarp-plus-editor-windows/', import.meta.url);
/**
 * The editor bundles the Windows package together with React. These pages load the built modules
 * straight from disk, so the package name points at its React-free dialog module, which is all the
 * pair dialogs import.
 */
export const head = '<meta charset="utf-8">' +
    '<script type="importmap">{"imports":{"@kubohiroya/turbowarp-plus-editor-windows":"/windows/dist/dialog.js"}}</script>' +
    '<link rel="stylesheet" href="/windows/src/styles.css"><link rel="stylesheet" href="/src/styles.css">';

/** Serves `html` at `/`, this package's `dist` and styles, and the Windows dialog frame; returns the origin. */
export async function serve(t, html) {
    const server = createServer(async (req, res) => {
        try {
            if (req.url === '/') {res.setHeader('content-type', 'text/html'); res.end(html); return;}
            const match = /^\/(windows\/)?(dist\/[a-z-]+\.js|src\/styles\.css)$/u.exec(req.url);
            if (!match) throw Error('path');
            res.setHeader('content-type', req.url.endsWith('.css') ? 'text/css' : 'text/javascript');
            res.end(await readFile(new URL(match[2], match[1] ? windows : own)));
        } catch {res.statusCode = 404; res.end();}
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    return `http://127.0.0.1:${server.address().port}`;
}
