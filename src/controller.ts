// SPDX-License-Identifier: MPL-2.0
import {appendEvent, composeCommit, createSession, nextWorkStart, PairError, roles, suggestRepresentative,
    summarizePushWork, type PushWork,
    type EventInput, type GitPoint, type HandoffMethod, type PairSession, type Participant, type PreferredRole,
    type WorkRange} from './model.js';
import type {SessionStore} from './store.js';

export interface Workspace {id: string; root: FileSystemDirectoryHandle; point: GitPoint; remote: string | null}
export interface ProxySession {connection: {mode: 'desktop' | 'cloudflare'; proxyOrigin: string};
    account: {login: string}; bearer: string; expiresAt: number}
export type GetSession = (remote: string, write: boolean, review?: boolean) => Promise<ProxySession | null>;
export interface AccountView {
    id: string; state: {status: string; account?: {login: string}};
    mode?: 'desktop' | 'cloudflare' | null; proxyOrigin?: string; write?: boolean;
    authorization?: {url: string; userCode?: string};
}
export interface AccountConnections {
    modes: readonly ('desktop' | 'cloudflare')[];
    begin(remote: string, mode?: 'desktop' | 'cloudflare', write?: boolean): Promise<AccountView>;
    refresh(id: string): Promise<AccountView>;
    list(): AccountView[];
    bind(id: string): GetSession;
    disconnect(id: string): Promise<void>;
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
    constructor(readonly host: PairHost) {}
    get editable() {return this.host.canEdit?.() !== false;}
    subscribe(listener: () => void) {this.listeners.add(listener); return () => {this.listeners.delete(listener);};}
    private changed() {for (const listener of this.listeners) listener();}
    now() {return Math.max(this.host.now?.() ?? Date.now(), this.session?.events.at(-1)?.at ?? 0);}
    async exclusive<T>(action: () => Promise<T>): Promise<T> {
        if (this.busy || !this.editable) throw new PairError('busy');
        this.busy = true; this.changed();
        try {return await action();} finally {this.busy = false; this.changed();}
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
        this.session = next; this.changed();
    }
    async open(refresh = false) {
        const workspace = await this.host.workspace();
        if (!workspace) throw new PairError('unavailable');
        if (!refresh && this.session?.workspaceId === workspace.id) return;
        this.session = (await this.host.store.list(workspace.id))[0] ?? null;
        this.changed();
    }
    bindParticipant(person: Participant, accountId: string) {
        const view = this.host.accounts.list().find(a => a.id === accountId);
        if (view?.state.status !== 'connected' || view.state.account?.login.toLowerCase() !== person.login.toLowerCase())
            throw new PairError('invalid');
        this.confirmedAccounts.set(person.id, accountId);
    }
    async start(people: Participant[], driver: string, navigator: string, preferredRole: PreferredRole) {
        return this.exclusive(async () => {
            if (this.session && !roles(this.session).ended) throw new PairError('invalid');
            const workspace = await this.host.workspace();
            if (!workspace) throw new PairError('unavailable');
            const session = createSession({id: crypto.randomUUID(), workspaceId: workspace.id, participants: people,
                driver, navigator, preferredRole, point: workspace.point,
                at: Math.max(this.now(), (this.session?.events[0].at ?? -1) + 1)});
            await this.host.store.save(session, null); this.session = session; this.changed();
        });
    }
    async command(kind: 'pause' | 'resume' | 'end', text?: never): Promise<void>;
    async command(kind: 'note', text: string): Promise<void>;
    async command(kind: 'pause' | 'resume' | 'end' | 'note', text?: string) {
        return this.exclusive(async () => {
            const workspace = await this.current();
            await this.append(kind === 'note' ? {kind, text: text!} : {kind, point: workspace.point});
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
        return this.exclusive(async () => {await this.current(); await this.append({kind: 'representative', participant: id});});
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
    async runPush<T>(oids: readonly string[], confirm: (session: PairSession, ranges: WorkRange[], summary: PushWork) => Promise<string | null>,
        execute: (getSession: GetSession) => Promise<T>): Promise<T | undefined> {
        return this.exclusive(async () => {
            const workspace = await this.current();
            const session = this.session;
            if (!session) throw new PairError('invalid');
            const ranges = session.events.flatMap(e => e.kind === 'commit' && oids.includes(e.oid) ? [e.range] : []);
            const summary = summarizePushWork(await this.host.store.list(workspace.id), oids);
            const id = await confirm(session, ranges, summary);
            if (!id) throw new PairError('cancelled');
            const person = session.participants.find(p => p.id === id) ?? summary.totals.find(t => t.participant.id === id)?.participant;
            const accountId = this.confirmedAccounts.get(id) ?? this.host.accounts.list().find(a =>
                a.state.status === 'connected' && a.state.account?.login.toLowerCase() === person?.login.toLowerCase())?.id;
            if (!person || !accountId) throw new PairError('representative');
            const checkSelection = async () => {
                const current = await this.current();
                if (current.point.branch !== workspace.point.branch || current.point.head !== workspace.point.head ||
                    current.remote !== workspace.remote) throw new PairError('changed');
            };
            await checkSelection();
            await this.append({kind: 'representative', participant: id, identity: person});
            const getSession = this.host.accounts.bind(accountId);
            return execute(async (remote, write, review) => {
                await checkSelection();
                const value = await getSession(remote, write, review);
                await checkSelection();
                if (!value || value.account.login.toLowerCase() !== person.login.toLowerCase()) throw new PairError('representative');
                return value;
            });
        });
    }
    suggestion(ranges?: WorkRange[]) {
        return this.session ? suggestRepresentative(this.session, ranges, this.now()) : null;
    }
}
