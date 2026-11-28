// SPDX-License-Identifier: MPL-2.0
import {PairController, type AccountConnections, type CommitAttribution, type ProxySession} from './controller.js';
import {nextWorkStart, PairError, roles, type GitPoint, type WorkRange} from './model.js';
import {createIndexedDbStore} from './store.js';
import {confirmRepresentative, labelsFor, openPairPanel, registerPairController} from './ui.js';

export interface PairIntegrationOptions {
    vm: object; document: Document; locale: string; accounts: AccountConnections;
    getRepository(): {root: FileSystemDirectoryHandle; current(): boolean} | null | undefined;
    inspect(root: FileSystemDirectoryHandle): Promise<{point: GitPoint; remote: string | null}>;
    outgoing(root: FileSystemDirectoryHandle): Promise<string[]>;
    hasCommit(root: FileSystemDirectoryHandle, oid: string): Promise<boolean>;
    showCommit(oid: string): void;
    commitForHandoff(attribution: CommitAttribution): Promise<void>;
    switchBranch(branch: string): Promise<void>;
    getSession(remote: string, write: boolean, review?: boolean): Promise<ProxySession | null>;
}
async function askMessage(document: Document, locale: string): Promise<string | null> {
    const l = labelsFor(locale), dialog = document.createElement('dialog'); dialog.className = 'tw-pair-dialog';
    const label = document.createElement('label'); label.textContent = l.confirmCommit;
    const input = document.createElement('textarea'); input.maxLength = 64000; label.append(input);
    const accept = document.createElement('button'); accept.textContent = l.confirm; accept.disabled = true;
    const cancel = document.createElement('button'); cancel.textContent = l.cancel;
    input.oninput = () => {accept.disabled = !input.value.trim();};
    return new Promise(resolve => {
        let done = false;
        const finish = (value: string | null) => {if (done) return; done = true; dialog.close(); dialog.remove(); resolve(value);};
        accept.onclick = () => finish(input.value.trim()); cancel.onclick = () => finish(null);
        dialog.addEventListener('cancel', () => finish(null)); dialog.addEventListener('close', () => finish(null));
        dialog.append(label, accept, cancel); document.body.append(dialog); dialog.showModal(); input.focus();
    });
}
/** Host wiring supplies Git and folder operations; role, identity and retrospective behavior remain here. */
export function createPairProgrammingIntegration(options: PairIntegrationOptions) {
    const {document, locale} = options;
    const factory = document.defaultView?.indexedDB;
    if (!factory) return undefined;
    const store = createIndexedDbStore(factory);
    let releaseLease: (() => void) | undefined, leaseWorkspace: string | undefined, editable = true;
    let restoring: Promise<void> | undefined;
    const workspace = async () => {
        const repository = options.getRepository();
        if (!repository) return null;
        const id = await store.workspace(repository.root), inspected = await options.inspect(repository.root);
        if (!repository.current()) return null;
        return {id, root: repository.root, ...inspected};
    };
    const confirmCommit = (session: NonNullable<PairController['session']>, range: WorkRange, message: string) =>
        confirmRepresentative(document, controller, locale, session, [range], 'commit', message);
    const controller = new PairController({workspace, store, accounts: options.accounts, canEdit: () => editable,
        onOpen: () => restore(),
        async handoff(method, branch, prepare) {
            if (method === 'continue') return;
            if (method === 'branch' && !branch?.trim()) throw new Error('branch');
            const message = await askMessage(document, locale);
            if (!message) throw new PairError('cancelled');
            const attribution = await prepare(message, (session, range) => confirmCommit(session, range, message));
            if (!attribution) throw new PairError('cancelled');
            await options.commitForHandoff(attribution);
            if (method === 'branch') await options.switchBranch(branch!);
        }, showCommit: options.showCommit,
        async hasCommit(oid) {
            const repository = options.getRepository();
            return !!repository && await options.hasCommit(repository.root, oid) && repository.current();
        }
    });
    const restore = () => restoring ??= (async () => {
        const current = await workspace();
        if (!current) return;
        const changed = controller.session?.workspaceId !== current.id;
        let acquired = false;
        if (leaseWorkspace !== current.id || !editable) {
            releaseLease?.(); releaseLease = undefined; leaseWorkspace = current.id; editable = false;
            const locks = document.defaultView?.navigator.locks;
            if (locks) {
                await new Promise<void>((ready, reject) => {
                    void locks.request('tw-plus-pair-session:' + current.id, {ifAvailable: true}, async lock => {
                        editable = !!lock;
                        acquired = !!lock;
                        if (!lock) {ready(); return;}
                        const held = new Promise<void>(resolve => {releaseLease = resolve;});
                        ready(); await held;
                    }).catch(reject);
                });
            } else editable = true;
        }
        await controller.open(!editable || acquired);
        if ((changed || acquired) && editable && controller.session) {
            const before = controller.session.revision;
            await controller.recover();
            // Restored after a restart in the paused state: offer to resume, as after an automatic pause.
            if (controller.session && controller.session.revision !== before) controller.suggestResume();
        }
    })().finally(() => {restoring = undefined;});
    const pause = () => {
        const session = controller.session;
        if (editable && !controller.busy && session && !roles(session).paused && !roles(session).ended)
            void controller.command('pause').then(() => {
                // Returning to the page offers to resume; the pause itself stays in the record.
                controller.suggestResume();
            }, () => {});
    };
    const visibility = () => {if (document.visibilityState === 'hidden') pause();};
    let shutdown: Promise<{pending: boolean}> | undefined;
    const stopAccounts = () => shutdown ??= options.accounts.dispose().then(
        () => ({pending: false}), () => ({pending: true}));
    const pagehide = (event: PageTransitionEvent) => {
        pause();
        if (event.persisted && options.accounts.disconnectAll) {
            // A cached page may return, but its old credentials must not return with it.
            void options.accounts.disconnectAll().catch(() => { /* Pending receipts remain in the auth host. */ });
        } else void stopAccounts();
    };
    document.addEventListener('visibilitychange', visibility);
    document.defaultView?.addEventListener('pagehide', pagehide);
    const unregister = registerPairController(options.vm, controller);
    const requireRoot = async (root: FileSystemDirectoryHandle) => {
        const current = options.getRepository();
        if (!current || !await root.isSameEntry(current.root) || !current.current()) throw new Error('changed');
    };
    return {controller, restore, collaboration: {
        workLabel: labelsFor(locale).back,
        async prepareCommit(root: FileSystemDirectoryHandle, message: string) {
            await requireRoot(root); await restore();
            const session = controller.session;
            if (!session || roles(session).ended && nextWorkStart(session) >= session.events.findLast(e => e.kind === 'end')!.seq)
                return controller.soloCommit(message);
            return controller.prepareCommit(message, (session, range) => confirmCommit(session, range, message));
        },
        async committed(root: FileSystemDirectoryHandle, oid: string, context: CommitAttribution['collaboration']) {
            await requireRoot(root); await controller.recordCommit(oid, context);
        },
        async runPush<T>(root: FileSystemDirectoryHandle, execute: (getSession: PairIntegrationOptions['getSession']) => Promise<T>) {
            await requireRoot(root); await restore();
            if (!controller.session) return controller.runSoloPush(execute);
            const oids = await options.outgoing(root);
            // After pair work ends, commits made alone are pushed by the selected account, as they were committed.
            if (!await controller.pushNeedsPair(oids)) return controller.runSoloPush(execute);
            return controller.runPush(oids, (session, ranges, summary) =>
                confirmRepresentative(document, controller, locale, session, ranges, 'push', undefined, summary), execute);
        },
        showCommitWork(oid: string) {
            void openPairPanel(document, controller, locale, oid);
        }
    }, dispose() {
        pause(); unregister(); releaseLease?.();
        document.removeEventListener('visibilitychange', visibility); document.defaultView?.removeEventListener('pagehide', pagehide);
        // The auth host retains display-only pending receipts even if page shutdown interrupts a request.
        return stopAccounts();
    }};
}
