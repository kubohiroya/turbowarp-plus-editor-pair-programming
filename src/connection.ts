// SPDX-License-Identifier: MPL-2.0
import type {AccountConnections, PairController, ProxySession} from './controller.js';
import {PairError, sameGitHubUser, isGitHubUserId} from './model.js';
type Mode = 'desktop' | 'cloudflare';
type Auth = {method: 'github-app'} | {method: 'fine-grained-pat'; remember: boolean} | {method: 'git-credential-helper'; login: string};
interface BaseSettings {
    getView(): {mode: Mode | null; state: {status: string; account?: {login: string; id?: number}};
        write?: boolean; review?: boolean; issues?: boolean; proxyOrigin?: string};
    getSession(target?: string, write?: boolean, review?: boolean, issues?: boolean): Promise<ProxySession | null>;
    disconnect(): Promise<void>;
}
/** One account pool owns both the Git settings and the avatar menu. No hidden single-account executor. */
export function createPairConnectionSettings<T extends BaseSettings>(base: T, getController: () => PairController | null | undefined,
    accounts: AccountConnections, openAccounts?: (locale: string) => void): T & {openAccountSettings?: (locale: string) => void} {
    let mode: Mode | null = accounts.modes[0] ?? null;
    let pending: string | undefined, fallback: string | undefined;
    const selected = () => getController() ? getController()!.selectedAccount() : accounts.list().find(a => a.id === fallback && a.state.status === 'connected');
    const accept = async (view: Awaited<ReturnType<AccountConnections['begin']>>) => {
        pending = view.id;
        if (view.state.status === 'connected') {
            const controller = getController();
            // During pair work only participants can represent; any other account stays connected without being selected.
            if (controller?.canSelectAccount(view)) await controller.selectAccount(view.id);
            fallback = view.id; pending = undefined;
        }
    };
    return {...base,
        modes: accounts.modes,
        canRestoreDesktop: accounts.canRestoreDesktop ?? false,
        async restoreDesktop(target: string, write = false, review = false, issues = false) {
            if (!accounts.restoreDesktop) throw new Error('GIT_UNAVAILABLE');
            await accept(await accounts.restoreDesktop(target, write, review, issues));
        },
        get openAccountSettings() {return getController() ? openAccounts : undefined;},
        getDesktopAuthMethods: accounts.getDesktopAuthMethods ?? (async () => ['github-app']),
        async select(value: Mode) {
            if (!accounts.modes.includes(value)) throw new Error('GIT_UNAVAILABLE');
            mode = value;
        },
        async connect(target: string, write = false, review = false, auth?: Auth, issues = false) {
            if (!mode) throw new Error('GIT_UNAVAILABLE');
            // Read the record again: the other tab may have started or ended pair work, or may be closed by now.
            const controller = getController();
            if (controller && !controller.editable) await controller.host.onOpen?.();
            if (controller?.pairInOtherTab) throw new PairError('otherTab');
            const view = await accounts.begin(target, mode, write, review, auth, false, issues);
            await accept(view);
        },
        async refresh() {
            const view = pending && accounts.list().find(a => a.id === pending && !a.signOut);
            if (!view) return;
            const updated = await accounts.refresh(view.id);
            await accept(updated);
        },
        getView() {
            const view = pending ? accounts.list().find(a => a.id === pending && a.state.status !== 'connected' && !a.signOut) : undefined;
            const active = view ?? selected();
            if (active) return {...active, mode: active.mode ?? mode};
            // Read-only discovery can use a connected participant; writes require an explicit representative.
            const read = getController()?.activePair && accounts.list().find(a => a.state.status === 'connected');
            return read ? {...read, write: accounts.list().some(a => a.state.status === 'connected' && a.write), review: false, issues: false, mode: read.mode ?? mode} : {mode, state: {status: 'disconnected'}};
        },
        async getSession(target?: string, write = false, review = false, issues = false) {
            const controller = getController();
            let view = selected();
            if (!view && controller?.activePair && !write && !review && !issues)
                view = accounts.list().find(a => a.state.status === 'connected' && isGitHubUserId(a.state.account?.id));
            if (!target || !view) return null;
            const result = await accounts.bind(view.id)(target, write, review, issues);
            return isGitHubUserId(view.state.account?.id) && sameGitHubUser({githubUserId: view.state.account.id}, result?.account) ? result : null;
        },
        async disconnect() {
            const controller = getController(), view = (pending ? accounts.list().find(a => a.id === pending) : undefined) ?? selected();
            if (view && controller) await controller.signOut(view.id);
            else if (view) await accounts.disconnect(view.id);
        }
    } as T & {openAccountSettings?: (locale: string) => void};
}
