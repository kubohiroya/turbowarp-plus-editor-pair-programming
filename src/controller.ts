// SPDX-License-Identifier: MPL-2.0
import {appendEvent, composeCommit, createSession, nextWorkStart, PairError, roles, suggestRepresentative,
    summarizePushWork, sameGitHubUser, isGitHubUserId, type PushWork,
    type EventInput, type GitPoint, type HandoffMethod, type PairSession, type Participant, type PreferredRole,
    type WorkRange} from './model.js';
import type {SessionStore} from './store.js';

export interface Workspace {id: string; root: FileSystemDirectoryHandle; point: GitPoint; remote: string | null}
export interface ProxySession {connection: {mode: 'desktop' | 'cloudflare'; proxyOrigin: string};
    account: {login: string; id?: number}; bearer: string; expiresAt: number}
export type GetSession = (remote: string, write: boolean, review?: boolean, issues?: boolean) => Promise<ProxySession | null>;
export interface AccountView {
    id: string; state: {status: string; account?: {login: string; id?: number}};
    mode?: 'desktop' | 'cloudflare' | null; proxyOrigin?: string; write?: boolean; review?: boolean; issues?: boolean;
    authorization?: {url: string; userCode?: string};
    signOut?: {local: 'stopped'; session: 'pending' | 'revoked';
        github: 'unconfirmed' | 'pending' | 'token-revoked' | 'authorization-revoked';
        account?: {login: string; id?: number}; retryable?: boolean; recorded?: boolean; at?: number};
}
export interface AccountConnections {
    modes: readonly ('desktop' | 'cloudflare')[];
    begin(remote: string, mode?: 'desktop' | 'cloudflare', write?: boolean, review?: boolean,
        auth?: {method: 'github-app'} | {method: 'fine-grained-pat'; remember: boolean} | {method: 'git-credential-helper'; login: string},
        restore?: boolean, issues?: boolean): Promise<AccountView>;
    canRestoreDesktop?: boolean;
    restoreDesktop?(remote: string, write?: boolean, review?: boolean, issues?: boolean): Promise<AccountView>;
    getDesktopAuthMethods?(remote?: string): Promise<readonly ('github-app' | 'fine-grained-pat' | 'git-credential-helper')[]>;
    refresh(id: string): Promise<AccountView>;
    list(): AccountView[];
    bind(id: string): GetSession;
    disconnect(id: string): Promise<void>;
    disconnectAll?(): Promise<void>;
    subscribe?(listener: () => void): () => void;
    dispose(): Promise<void>;
}
export interface CommitAttribution {
    author: {name: string; email: string}; explicitAuthor: true; message: string;
    collaboration: {sessionId: string; range: WorkRange; representative: string};
}
export type CommitChoice = string | {representative: string; range: WorkRange} | null;
export interface PairHost {
    onOpen?(): Promise<void>;
    canEdit?(): boolean;
    workspace(): Promise<Workspace | null>;
    store: SessionStore; accounts: AccountConnections;
    handoff(method: HandoffMethod, branch: string | undefined,
        prepare: (message: string, confirm: (session: PairSession, range: WorkRange) => Promise<CommitChoice>) => Promise<CommitAttribution | null>): Promise<void>;
    showCommit(oid: string): void | Promise<void>;
    hasCommit?(oid: string): Promise<boolean>;
    now?(): number;
}
export class PairController {
    session: PairSession | null = null;
    busy = false;
    private listeners = new Set<() => void>();
    private confirmedAccounts = new Map<string, string>();
    private stoppedAccounts = new Set<string>();
    private stoppedParticipants = new Set<string>();
    readonly signingOut = new Set<string>();
    signOutHistoryPending = false;
    pushInterrupted = false;
    /** Set when work was paused automatically (hidden page or restart); cleared on resume, end or dismissal. */
    private resumeRequested = false;
    private pushing = false;
    private soloAccount: number | null = null;
    private soloWasSelected = false;
    private accountIdentities = new Map<number, {name: string; email: string}>();
    constructor(readonly host: PairHost) {}
    /** Whether this tab may change the record of pair work. Only one tab at a time may. */
    get editable() {return this.host.canEdit?.() !== false;}
    /** Pair work goes on in another tab, which then also decides whose account is used. */
    get pairInOtherTab() {return this.activePair && !this.editable;}
    subscribe(listener: () => void) {this.listeners.add(listener); return () => {this.listeners.delete(listener);};}
    private changed() {for (const listener of this.listeners) listener();}
    /** Tells the views that something they read beside the session changed, such as the open folder. */
    refresh() {this.changed();}
    now() {return Math.max(this.host.now?.() ?? Date.now(), this.session?.events.at(-1)?.at ?? 0);}
    get activePair() {return !!this.session && !roles(this.session).ended;}
    /** The toolbar offers to resume only an automatic pause; a pause the pair chose stays quiet. */
    get resumeSuggested() {
        if (!this.resumeRequested || !this.session || !this.editable) return false;
        const state = roles(this.session);
        return state.paused && !state.ended;
    }
    suggestResume() {if (!this.resumeRequested) {this.resumeRequested = true; this.changed();}}
    dismissResume() {if (this.resumeRequested) {this.resumeRequested = false; this.changed();}}
    selectedAccount() {
        const person = this.activePair ? this.session!.participants.find(p => p.id === roles(this.session!).representative) : undefined;
        const id = this.activePair ? person?.githubUserId : this.soloAccount;
        return this.host.accounts.list().find(a => a.state.status === 'connected' && isGitHubUserId(id) && a.state.account?.id === id);
    }
    canSelectAccount(account: AccountView) {
        return account.state.status === 'connected' && isGitHubUserId(account.state.account?.id) &&
            !this.pairInOtherTab && (!this.activePair || this.session!.participants.some(p => sameGitHubUser(p, account.state.account)));
    }
    async selectAccount(id: string) {
        const account = this.host.accounts.list().find(a => a.id === id);
        if (!account || !this.canSelectAccount(account)) throw new PairError('identity');
        if (this.activePair) {
            const person = this.session!.participants.find(p => sameGitHubUser(p, account.state.account))!;
            this.bindParticipant(person, id); await this.selectRepresentative(person.id);
        } else {
            await this.exclusive(async () => {this.soloAccount = account.state.account!.id!; this.soloWasSelected = true; this.changed();}, true);
        }
    }
    accountIdentity(account: AccountView) {
        const id = account.state.account?.id;
        return isGitHubUserId(id) ? this.accountIdentities.get(id) : undefined;
    }
    setAccountIdentity(account: AccountView, name: string, email: string) {
        if (!isGitHubUserId(account.state.account?.id)) throw new PairError('identity');
        this.accountIdentities.set(account.state.account.id, {name, email});
    }
    soloCommit(message: string) {
        const account = this.selectedAccount();
        if (!account) {
            if (this.soloWasSelected) throw new PairError('identity');
            return undefined;
        }
        const identity = this.accountIdentity(account);
        if (!identity?.name.trim() || !/^[^\s<>@]+@[^\s<>@]+$/u.test(identity.email) || /[\r\n<>]/u.test(identity.name))
            throw new PairError('identity');
        return {message, author: {...identity}, explicitAuthor: true as const};
    }
    async runSoloPush<T>(execute: (getSession: GetSession) => Promise<T>) {
        return this.exclusive(async () => {
            const workspace = await this.current(), account = this.selectedAccount();
            if (!account || !isGitHubUserId(account.state.account?.id)) throw new PairError('representative');
            const actorId = account.state.account.id, bound = this.host.accounts.bind(account.id);
            this.pushing = true;
            try {
                return await execute(async (remote, write, review) => {
                    if (remote !== workspace.remote || this.stoppedAccounts.has(account.id)) throw new PairError('representative');
                    const check = async () => {
                        const current = await this.current();
                        if (current.point.branch !== workspace.point.branch || current.point.head !== workspace.point.head || current.remote !== workspace.remote)
                            throw new PairError('changed');
                    };
                    await check(); const session = await bound(remote, write, review); await check();
                    if (this.stoppedAccounts.has(account.id) || session?.account.id !== actorId) throw new PairError('identity');
                    return session;
                });
            } finally {this.pushing = false;}
        }, true);
    }
    /** `solo` work changes nothing that tabs share, so it needs no edit right unless pair work goes on elsewhere. */
    async exclusive<T>(action: () => Promise<T>, solo = false): Promise<T> {
        if (this.busy) throw new PairError('busy');
        if (solo ? this.pairInOtherTab : !this.editable) throw new PairError('otherTab');
        this.busy = true; this.changed();
        try {return await action();} finally {
            try {await this.clearSignedOutRepresentative();} catch {this.signOutHistoryPending = true;}
            this.busy = false; this.changed();
        }
    }
    private async current() {
        const workspace = await this.host.workspace();
        if (!workspace || this.session && workspace.id !== this.session.workspaceId) throw new PairError('changed');
        return workspace;
    }
    private async append(event: EventInput) {
        if (!this.session) throw new PairError('invalid');
        const previous = this.session, next = appendEvent(previous, event, this.now());
        if (next.revision === previous.revision) return;
        try {await this.host.store.save(next, previous.revision);} catch (error) {
            if (error instanceof PairError && error.code === 'conflict') {
                this.session = await this.host.store.load(previous.id); this.changed();
            }
            throw error;
        }
        this.session = next;
        if (event.kind === 'representative') {
            const person = next.participants.find(p => p.id === event.participant);
            if (isGitHubUserId(person?.githubUserId)) {
                this.soloAccount = person.githubUserId; this.soloWasSelected = true;
                this.accountIdentities.set(person.githubUserId, {name: person.name, email: person.email});
            }
        }
        this.changed();
    }
    async open(refresh = false) {
        const workspace = await this.host.workspace();
        if (!workspace) throw new PairError('unavailable');
        if (!refresh && this.session?.workspaceId === workspace.id) return;
        this.session = (await this.host.store.list(workspace.id))[0] ?? null;
        for (const account of this.host.accounts.list()) if (account.signOut?.account) {
            const userId = account.signOut.account.id;
            if (isGitHubUserId(userId) && !this.host.accounts.list().some(a => a.state.status === 'connected' && a.state.account?.id === userId)) {
                this.stoppedAccounts.add(account.id);
                this.session?.participants.filter(p => p.githubUserId === userId).forEach(p => this.stoppedParticipants.add(p.id));
            }
        }
        if (!this.busy) {try {await this.clearSignedOutRepresentative();} catch {this.signOutHistoryPending = true;}}
        this.changed();
    }
    bindParticipant(person: Participant, accountId: string) {
        const view = this.host.accounts.list().find(a => a.id === accountId);
        if (view?.state.status !== 'connected' || !sameGitHubUser(person, view.state.account)) throw new PairError('identity');
        this.confirmedAccounts.set(person.id, accountId);
        this.stoppedParticipants.delete(person.id); this.stoppedAccounts.delete(accountId);
    }
    async linkParticipant(participantId: string, accountId: string) {
        return this.exclusive(async () => {
            await this.current();
            const person = this.session?.participants.find(p => p.id === participantId);
            const account = this.host.accounts.list().find(a => a.id === accountId);
            if (!person || account?.state.status !== 'connected' || !isGitHubUserId(account.state.account?.id) ||
                person.githubUserId !== undefined && !sameGitHubUser(person, account.state.account)) throw new PairError('identity');
            if (person.githubUserId === undefined) await this.append({kind: 'link-account', participant: participantId, githubUserId: account.state.account.id});
            this.bindParticipant(this.session!.participants.find(p => p.id === participantId)!, accountId);
        });
    }
    participantStopped(id: string) {return this.stoppedParticipants.has(id);}
    retrySignOutHistory() {return this.exclusive(() => this.clearSignedOutRepresentative());}
    private async clearSignedOutRepresentative() {
        if (!this.session || !this.editable) return;
        const representative = roles(this.session).representative;
        if (representative && this.participantStopped(representative)) {
            await this.current(); await this.append({kind: 'clear-representative'});
        }
        this.signOutHistoryPending = false;
    }
    /** Credential disposal is deliberately independent of the Git operation lock. */
    async signOut(id?: string) {
        const targets = this.host.accounts.list().filter(a => (id === undefined || a.id === id) &&
            (!a.signOut || a.signOut.retryable));
        for (const account of targets) {
            this.stoppedAccounts.add(account.id); this.signingOut.add(account.id);
            const actor = account.state.account ?? account.signOut?.account;
            if (actor?.id === this.soloAccount) this.soloAccount = null;
            this.session?.participants.filter(p => sameGitHubUser(p, actor))
                .forEach(p => this.stoppedParticipants.add(p.id));
        }
        if (targets.length && this.pushing) this.pushInterrupted = true;
        const stopping = targets.map(account => {
            try {return this.host.accounts.disconnect(account.id);} catch (error) {return Promise.reject(error);}
        });
        this.changed();
        // A tab without the edit right leaves the record to the tab that has it.
        const saving = !this.busy && this.editable ? this.exclusive(() => this.clearSignedOutRepresentative()) : Promise.resolve();
        try {
            const results = await Promise.allSettled([...stopping, saving]);
            const failed = results.find(result => result.status === 'rejected');
            if (failed?.status === 'rejected') throw failed.reason;
        } finally {targets.forEach(account => this.signingOut.delete(account.id)); this.changed();}
    }
    async start(people: Participant[], driver: string, navigator: string, preferredRole: PreferredRole) {
        return this.exclusive(async () => {
            if (this.session && !roles(this.session).ended) throw new PairError('invalid');
            const workspace = await this.host.workspace();
            if (!workspace) throw new PairError('unavailable');
            const session = createSession({id: crypto.randomUUID(), workspaceId: workspace.id, participants: people,
                driver, navigator, preferredRole, point: workspace.point,
                at: Math.max(this.now(), (this.session?.events[0].at ?? -1) + 1)});
            await this.host.store.save(session, null); this.session = session;
            const selected = people.find(p => p.githubUserId === this.soloAccount);
            if (selected) await this.append({kind: 'representative', participant: selected.id});
            this.changed();
        });
    }
    async command(kind: 'pause' | 'resume' | 'end', text?: never): Promise<void>;
    async command(kind: 'note', text: string): Promise<void>;
    async command(kind: 'pause' | 'resume' | 'end' | 'note', text?: string) {
        return this.exclusive(async () => {
            const workspace = await this.current();
            await this.append(kind === 'note' ? {kind, text: text!} : {kind, point: workspace.point});
            if (kind !== 'note') this.resumeRequested = false;
        });
    }
    async swap(method: HandoffMethod, branch?: string, assignment?: {driver: string; navigator: string}) {
        return this.exclusive(async () => {
            const workspace = await this.current();
            if (!this.session) throw new PairError('invalid');
            const state = roles(this.session);
            if (state.paused || state.ended) throw new PairError('invalid');
            // Preflight validates roles before any host-side save/commit/checkout.
            const event = {kind: 'swap' as const, driver: assignment?.driver ?? state.navigator,
                navigator: assignment?.navigator ?? state.driver, method, point: workspace.point};
            appendEvent(this.session, event, this.now());
            await this.host.handoff(method, branch, (message, confirm) => this.prepareUnlocked(message, confirm));
            const after = await this.current();
            await this.append({...event, point: after.point});
        });
    }
    async selectRepresentative(id: string) {
        return this.exclusive(async () => {
            if (this.participantStopped(id)) throw new PairError('representative');
            if (!isGitHubUserId(this.session?.participants.find(p => p.id === id)?.githubUserId)) throw new PairError('identity');
            await this.current(); await this.append({kind: 'representative', participant: id});
        });
    }
    async recover() {
        return this.exclusive(async () => {
            const workspace = await this.current();
            if (!this.session || roles(this.session).ended || roles(this.session).paused) return;
            await this.append({kind: 'suspend', point: workspace.point, lastActiveAt: this.session.events.at(-1)!.at});
        });
    }
    async setPreference(role: PreferredRole) {
        return this.exclusive(async () => {await this.current(); await this.append({kind: 'preference', role});});
    }
    /** Confirmation runs while the controller is locked. Identity and attribution are immutable afterwards. */
    async prepareCommit(message: string, confirm: (session: PairSession, range: WorkRange) => Promise<CommitChoice>): Promise<CommitAttribution | null> {
        return this.exclusive(() => this.prepareUnlocked(message, confirm));
    }
    private async prepareUnlocked(message: string, confirm: (session: PairSession, range: WorkRange) => Promise<CommitChoice>): Promise<CommitAttribution | null> {
            const workspace = await this.current();
            if (!this.session) throw new PairError('invalid');
            if (!roles(this.session).ended) await this.append({kind: 'checkpoint', point: workspace.point});
            const to = this.session.events.findLast(e => e.kind === 'checkpoint' || e.kind === 'end')!.seq;
            let range = {sessionId: this.session.id, from: nextWorkStart(this.session), to};
            const choice = await confirm(this.session, range);
            if (!choice) return null;
            const id = typeof choice === 'string' ? choice : choice.representative;
            if (this.participantStopped(id)) throw new PairError('representative');
            if (!isGitHubUserId(this.session.participants.find(p => p.id === id)?.githubUserId)) throw new PairError('identity');
            if (typeof choice !== 'string') {
                if (choice.range.sessionId !== this.session.id || choice.range.to !== to) throw new PairError('invalid');
                range = {...choice.range};
            }
            const attribution = composeCommit(this.session!, range, id, message);
            await this.current();
            await this.append({kind: 'representative', participant: id});
            return {author: attribution.author, message: attribution.message, explicitAuthor: true,
                collaboration: {sessionId: this.session!.id, range, representative: id}};
    }
    async recordCommit(oid: string, context: CommitAttribution['collaboration']) {
        const apply = async () => {
            const session = this.session?.id === context.sessionId ? this.session : await this.host.store.load(context.sessionId);
            if (!session) throw new PairError('invalid');
            const next = appendEvent(session, {kind: 'commit', oid, range: context.range,
                representative: context.representative}, Math.max(this.now(), session.events.at(-1)!.at));
            if (next.revision !== session.revision) await this.host.store.save(next, session.revision);
            if (this.session?.id === session.id) this.session = next;
            this.changed();
        };
        return this.busy ? apply() : this.exclusive(apply);
    }
    /** An ended session only governs a push that sends commits linked to recorded pair work. */
    async pushNeedsPair(oids: readonly string[]) {
        if (!this.session) return false;
        if (!roles(this.session).ended) return true;
        const workspace = await this.current();
        return summarizePushWork(await this.host.store.list(workspace.id), oids).sessions.length > 0;
    }
    async runPush<T>(oids: readonly string[], confirm: (session: PairSession, ranges: WorkRange[], summary: PushWork) => Promise<string | null>,
        execute: (getSession: GetSession) => Promise<T>): Promise<T | undefined> {
        return this.exclusive(async () => {
            this.pushing = true;
            try {
            const workspace = await this.current();
            const session = this.session;
            if (!session) throw new PairError('invalid');
            const ranges = session.events.flatMap(e => e.kind === 'commit' && oids.includes(e.oid) ? [e.range] : []);
            const summary = summarizePushWork(await this.host.store.list(workspace.id), oids);
            const id = await confirm(session, ranges, summary);
            if (!id) throw new PairError('cancelled');
            const listed = session.participants.find(p => p.id === id) ?? summary.totals.find(t => t.participant.id === id)?.participant;
            // A verified person from another session is this session's participant when the GitHub IDs match.
            const person = listed && (session.participants.find(p => p.id === listed.id) ??
                session.participants.find(p => isGitHubUserId(listed.githubUserId) && p.githubUserId === listed.githubUserId) ?? listed);
            const available = this.host.accounts.list().filter(a => a.state.status === 'connected' &&
                !this.stoppedAccounts.has(a.id) && sameGitHubUser(person, a.state.account));
            const accountId = person && (available.find(a => a.id === this.confirmedAccounts.get(person.id))?.id ?? available[0]?.id);
            if (!person || !accountId || this.participantStopped(person.id)) throw new PairError('representative');
            const checkSelection = async () => {
                if (this.stoppedAccounts.has(accountId)) throw new PairError('representative');
                const current = await this.current();
                if (current.point.branch !== workspace.point.branch || current.point.head !== workspace.point.head ||
                    current.remote !== workspace.remote) throw new PairError('changed');
            };
            await checkSelection();
            await this.append({kind: 'representative', participant: person.id, identity: person});
            const getSession = this.host.accounts.bind(accountId);
            return await execute(async (remote, write, review) => {
                await checkSelection();
                const value = await getSession(remote, write, review);
                await checkSelection();
                if (!value || !sameGitHubUser(person, value.account)) throw new PairError('identity');
                return value;
            });
            } finally {this.pushing = false;}
        });
    }
    suggestion(ranges?: WorkRange[]) {
        return this.session ? suggestRepresentative(this.session, ranges, this.now()) : null;
    }
}
