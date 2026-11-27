// SPDX-License-Identifier: MPL-2.0
import type {AccountConnections, PairController, ProxySession} from './controller.js';
import {roles} from './model.js';
interface BaseSettings {
    getView(): {mode: 'desktop' | 'cloudflare' | null; state: {status: string; account?: {login: string}};
        write?: boolean; proxyOrigin?: string};
    getSession(target?: string, write?: boolean, review?: boolean): Promise<ProxySession | null>;
    disconnect(): Promise<void>;
}
/** Keep the existing Git UI usable while its actual push executor is chosen in pair confirmation. */
export function createPairConnectionSettings<T extends BaseSettings>(base: T, getController: () => PairController | null | undefined,
    accounts: AccountConnections): T {
    const selected = () => {
        const session = getController()?.session;
        if (!session) return undefined;
        const representative = roles(session).representative;
        const login = session.participants.find(p => p.id === representative)?.login.toLowerCase();
        const views = accounts.list();
        return login ? views.find(a => a.state.account?.login.toLowerCase() === login) : views.find(a => a.state.status === 'connected');
    };
    return {...base,
        getView() {
            const view = selected();
            return view ? {...base.getView(), ...view, mode: view.mode ?? base.getView().mode,
                write: accounts.list().some(a => a.state.status === 'connected' && a.write === true)} : base.getView();
        },
        async getSession(target?: string, write = false, review = false) {
            const session = getController()?.session;
            if (!session) return base.getSession(target, write, review);
            const view = selected();
            if (!target || !view || write && !roles(session).representative) return null;
            const result = await accounts.bind(view.id)(target, write, review);
            return result?.account.login.toLowerCase() === view.state.account?.login.toLowerCase() ? result : null;
        },
        async disconnect() {
            const view = selected();
            if (view) await accounts.disconnect(view.id); else await base.disconnect();
        }
    } as T;
}
