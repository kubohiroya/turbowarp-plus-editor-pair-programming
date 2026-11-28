// SPDX-License-Identifier: MPL-2.0
import {PairError, parseSession, type PairSession} from './model.js';
export interface SessionStore {
    load(id: string): Promise<PairSession | null>;
    list(workspaceId: string): Promise<PairSession[]>;
    save(session: PairSession, expectedRevision: number | null): Promise<void>;
    workspace(root: FileSystemDirectoryHandle): Promise<string>;
}

export function createIndexedDbStore(factory: IDBFactory): SessionStore {
    let connection: Promise<IDBDatabase> | undefined;
    const connect = () => connection ??= new Promise((resolve, reject) => {
        const request = factory.open('tw-plus-pair-programming', 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('sessions', {keyPath: 'id'}).createIndex('workspaceId', 'workspaceId');
            request.result.createObjectStore('workspaces', {keyPath: 'id'});
        };
        request.onerror = () => {connection = undefined; reject(request.error);};
        request.onsuccess = () => {
            request.result.onversionchange = () => {request.result.close(); connection = undefined;};
            resolve(request.result);
        };
    });
    const read = async (name: string, key?: IDBValidKey, index?: string) => {
        const db = await connect();
        return new Promise<unknown>((resolve, reject) => {
            const tx = db.transaction(name, 'readonly'), store = tx.objectStore(name);
            const request = index ? store.index(index).getAll(key) : key === undefined ? store.getAll() : store.get(key);
            tx.oncomplete = () => resolve(request.result);
            tx.onerror = tx.onabort = () => reject(tx.error ?? new PairError('unavailable'));
        });
    };
    return {
        async load(id) {const raw = await read('sessions', id); return raw ? parseSession(raw) : null;},
        /** Unreadable records (corrupt, or written by a newer version) are skipped and kept as they are, never rewritten. */
        async list(workspaceId) {
            return (await read('sessions', workspaceId, 'workspaceId') as unknown[]).flatMap(raw => {
                try {return [parseSession(raw)];} catch {return [];}
            }).filter(s => s.workspaceId === workspaceId).sort((a, b) => b.events[0].at - a.events[0].at);
        },
        async save(input, expectedRevision) {
            const session = parseSession(input);
            const db = await connect();
            await new Promise<void>((resolve, reject) => {
                const tx = db.transaction('sessions', 'readwrite');
                let conflict = false;
                const store = tx.objectStore('sessions'), request = store.get(session.id);
                request.onsuccess = () => {
                    if ((request.result?.revision ?? null) !== expectedRevision) {conflict = true; tx.abort();}
                    else store.put(session);
                };
                tx.oncomplete = () => resolve();
                tx.onerror = tx.onabort = () => reject(conflict ? new PairError('conflict') : tx.error ?? new PairError('unavailable'));
            });
        },
        async workspace(root) {
            const locate = async () => {
                for (const record of await read('workspaces') as {id: string; root: FileSystemDirectoryHandle}[]) {
                    if (await root.isSameEntry(record.root)) return record.id;
                }
                const id = crypto.randomUUID(), db = await connect();
                await new Promise<void>((resolve, reject) => {
                    const tx = db.transaction('workspaces', 'readwrite');
                    tx.objectStore('workspaces').add({id, root});
                    tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error);
                });
                return id;
            };
            return globalThis.navigator?.locks ? navigator.locks.request('tw-plus-pair-workspaces', locate) : locate();
        }
    };
}
