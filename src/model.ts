// SPDX-License-Identifier: MPL-2.0
export interface Participant {id: string; login: string; name: string; email: string; githubUserId?: number}
export const isGitHubUserId = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
export const sameGitHubUser = (person: {githubUserId?: number} | undefined, account: {id?: number} | undefined) =>
    isGitHubUserId(person?.githubUserId) && person.githubUserId === account?.id;
export type PreferredRole = 'driver' | 'navigator';
export type HandoffMethod = 'continue' | 'commit' | 'branch';
export interface GitPoint {branch: string | null; head: string | null}
export interface WorkRange {sessionId: string; from: number; to: number}
export type PairEvent = {seq: number; at: number} & (
    | {kind: 'start'; driver: string; navigator: string; point: GitPoint}
    | {kind: 'swap'; driver: string; navigator: string; method: HandoffMethod; point: GitPoint}
    | {kind: 'pause' | 'resume' | 'end' | 'checkpoint'; point: GitPoint}
    | {kind: 'suspend'; point: GitPoint; lastActiveAt: number}
    | {kind: 'note'; text: string}
    | {kind: 'representative'; participant: string; identity?: Participant}
    | {kind: 'clear-representative'}
    | {kind: 'link-account'; participant: string; githubUserId: number}
    | {kind: 'preference'; role: PreferredRole}
    | {kind: 'commit'; oid: string; range: WorkRange; representative: string}
);
export type EventInput = PairEvent extends infer E ? E extends PairEvent ? Omit<E, 'seq' | 'at'> : never : never;
export interface PairSession {
    schema: 1; id: string; workspaceId: string; revision: number; preferredRole: PreferredRole;
    participants: Participant[]; events: PairEvent[];
}
export interface Roles {driver: string; navigator: string; paused: boolean; ended: boolean; representative: string | null}
export class PairError extends Error {
    constructor(readonly code: 'invalid' | 'identity' | 'conflict' | 'busy' | 'otherTab' | 'ended' | 'representative' | 'changed' | 'unavailable' | 'cancelled') {
        super(code); this.name = 'PairError';
    }
}
const text = (value: unknown, max = 256): value is string => typeof value === 'string' &&
    value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value);
const identifier = (value: unknown): value is string => text(value, 128) && /^[A-Za-z0-9._:-]+$/u.test(value);
const safeInteger = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
export const isOid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(value);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export function participant(value: Participant): Participant {
    if (!identifier(value.id) || !text(value.login, 100) || !/^[A-Za-z0-9_-]+$/u.test(value.login) ||
        !text(value.name) || /[<>]/u.test(value.name) || !text(value.email) ||
        !/^[^\s<>@]+@[^\s<>@]+$/u.test(value.email) ||
        value.githubUserId !== undefined && !isGitHubUserId(value.githubUserId)) throw new PairError('invalid');
    return {id: value.id, login: value.login, name: value.name, email: value.email,
        ...(value.githubUserId !== undefined && {githubUserId: value.githubUserId})};
}
function point(value: GitPoint): GitPoint {
    if (!value || !(value.branch === null || text(value.branch)) || !(value.head === null || isOid(value.head)))
        throw new PairError('invalid');
    return {branch: value.branch, head: value.head};
}
export function roles(session: PairSession): Roles {
    const start = session.events[0];
    if (!start || start.kind !== 'start') throw new PairError('invalid');
    const state: Roles = {driver: start.driver, navigator: start.navigator, paused: false, ended: false, representative: null};
    for (const event of session.events) {
        if (event.kind === 'swap') {state.driver = event.driver; state.navigator = event.navigator;}
        if (event.kind === 'pause' || event.kind === 'suspend') state.paused = true;
        if (event.kind === 'resume') state.paused = false;
        if (event.kind === 'end') state.ended = true;
        if (event.kind === 'representative') state.representative = event.participant;
        if (event.kind === 'clear-representative') state.representative = null;
    }
    return state;
}
export function createSession(input: {id: string; workspaceId: string; participants: readonly Participant[];
    driver: string; navigator: string; preferredRole: PreferredRole; point: GitPoint; at: number}): PairSession {
    if (!identifier(input.id) || !identifier(input.workspaceId) || !safeInteger(input.at) ||
        !['driver', 'navigator'].includes(input.preferredRole)) throw new PairError('invalid');
    const people = input.participants.map(participant);
    if (people.length < 2 || people.length > 16 || new Set(people.map(p => p.id)).size !== people.length ||
        new Set(people.map(p => p.login.toLowerCase())).size !== people.length ||
        new Set(people.flatMap(p => p.githubUserId === undefined ? [] : [p.githubUserId])).size !== people.filter(p => p.githubUserId !== undefined).length ||
        input.driver === input.navigator || !people.some(p => p.id === input.driver) || !people.some(p => p.id === input.navigator))
        throw new PairError('invalid');
    return {schema: 1, id: input.id, workspaceId: input.workspaceId, revision: 0, preferredRole: input.preferredRole,
        participants: people, events: [{seq: 0, at: input.at, kind: 'start', driver: input.driver,
            navigator: input.navigator, point: point(input.point)}]};
}

/** Whitelist every persisted field: host credentials and arbitrary object properties never enter the log. */
export function appendEvent(session: PairSession, input: EventInput, at: number): PairSession {
    const state = roles(session);
    if (!safeInteger(at) || at < session.events.at(-1)!.at || session.events.length >= 100_000) throw new PairError('invalid');
    if (state.ended && !['commit', 'representative', 'clear-representative', 'link-account', 'preference'].includes(input.kind)) throw new PairError('ended');
    const has = (id: string) => session.participants.some(p => p.id === id);
    let clean: EventInput;
    switch (input.kind) {
    case 'link-account': {
        const person = session.participants.find(p => p.id === input.participant);
        if (!person || !isGitHubUserId(input.githubUserId) ||
            person.githubUserId !== undefined && person.githubUserId !== input.githubUserId ||
            session.participants.some(p => p.id !== person.id && p.githubUserId === input.githubUserId)) throw new PairError('invalid');
        clean = {kind: input.kind, participant: input.participant, githubUserId: input.githubUserId}; break;
    }
    case 'clear-representative': clean = {kind: input.kind}; break;
    case 'suspend':
        if (state.paused || !safeInteger(input.lastActiveAt) || input.lastActiveAt < session.events.at(-1)!.at || input.lastActiveAt > at)
            throw new PairError('invalid');
        clean = {kind: input.kind, point: point(input.point), lastActiveAt: input.lastActiveAt}; break;
    case 'swap':
        if (state.paused || input.driver === input.navigator || !has(input.driver) || !has(input.navigator) ||
            !['continue', 'commit', 'branch'].includes(input.method)) throw new PairError('invalid');
        clean = {kind: input.kind, driver: input.driver, navigator: input.navigator, method: input.method, point: point(input.point)};
        break;
    case 'pause': case 'resume': case 'end': case 'checkpoint':
        if (input.kind === 'pause' && state.paused || input.kind === 'resume' && !state.paused) throw new PairError('invalid');
        clean = {kind: input.kind, point: point(input.point)}; break;
    case 'note':
        if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 4000 || /[\u0000\u000b\u000c]/u.test(input.text))
            throw new PairError('invalid');
        clean = {kind: input.kind, text: input.text}; break;
    case 'representative': {
        const identity = input.identity && participant(input.identity);
        if (!has(input.participant)) {
            // An added participant must satisfy the same rules createSession applies on reload, or the session becomes unreadable.
            if (!identity || identity.id !== input.participant || session.participants.length >= 16 ||
                session.participants.some(p => p.login.toLowerCase() === identity.login.toLowerCase() ||
                    identity.githubUserId !== undefined && p.githubUserId === identity.githubUserId)) throw new PairError('invalid');
        }
        clean = {kind: input.kind, participant: input.participant, ...identity && {identity}}; break;
    }
    case 'preference':
        if (!['driver', 'navigator'].includes(input.role)) throw new PairError('invalid');
        clean = {kind: input.kind, role: input.role}; break;
    case 'commit': {
        const {range} = input;
        if (!isOid(input.oid) || !has(input.representative) || !validRange(session, range)) throw new PairError('invalid');
        if (session.events.some(e => e.kind === 'commit' && e.oid === input.oid &&
            e.range.from === range.from && e.range.to === range.to)) return clone(session);
        clean = {kind: input.kind, oid: input.oid, range: {sessionId: range.sessionId, from: range.from, to: range.to},
            representative: input.representative}; break;
    }
    default: throw new PairError('invalid');
    }
    return {...clone(session), revision: session.revision + 1,
        participants: clean.kind === 'representative' && clean.identity && !has(clean.participant) ?
            [...clone(session.participants), clean.identity] : clean.kind === 'link-account' ?
                session.participants.map(p => p.id === clean.participant ? {...clone(p), githubUserId: clean.githubUserId} : clone(p)) : clone(session.participants),
        preferredRole: clean.kind === 'preference' ? clean.role : session.preferredRole,
        events: [...clone(session.events), {...clean, seq: session.events.length, at}]};
}
export function validRange(session: PairSession, range: WorkRange) {
    return range && range.sessionId === session.id && safeInteger(range.from) && safeInteger(range.to) &&
        range.from < range.to && range.to < session.events.length &&
        ['checkpoint', 'end'].includes(session.events[range.to].kind);
}
export interface RoleTotal {participant: Participant; driverMs: number; navigatorMs: number; driver: boolean; navigator: boolean}
/** Ranges address event intervals, not commit timestamps. A set union prevents double counting. */
export function roleTotals(session: PairSession, ranges?: readonly WorkRange[], until?: number): RoleTotal[] {
    if (ranges?.some(range => !validRange(session, range))) throw new PairError('invalid');
    const totals = new Map(session.participants.map(p => [p.id, {participant: clone(p), driverMs: 0, navigatorMs: 0,
        driver: false, navigator: false}]));
    let driver = '', navigator = '', active = false;
    for (let seq = 0; seq < session.events.length; seq++) {
        const event = session.events[seq];
        if (event.kind === 'start' || event.kind === 'swap') {driver = event.driver; navigator = event.navigator; active = true;}
        if (event.kind === 'pause' || event.kind === 'suspend' || event.kind === 'end') active = false;
        if (event.kind === 'resume') active = true;
        const next = session.events[seq + 1];
        const nextAt = next?.kind === 'suspend' ? next.lastActiveAt : next?.at ?? until ?? event.at;
        if (!safeInteger(nextAt) || nextAt < event.at) throw new PairError('invalid');
        if (!active || ranges && !ranges.some(r => seq >= r.from && seq < r.to)) continue;
        const d = totals.get(driver)!, n = totals.get(navigator)!;
        d.driver = true; n.navigator = true;
        d.driverMs += nextAt - event.at; n.navigatorMs += nextAt - event.at;
    }
    return [...totals.values()];
}
export function suggestRepresentative(session: PairSession, ranges?: readonly WorkRange[], until?: number) {
    const totals = roleTotals(session, ranges, until);
    return suggestFromTotals(totals, session.preferredRole, roles(session).representative);
}
export function suggestFromTotals(totals: readonly RoleTotal[], role: PreferredRole, previous: string | null) {
    const key = role === 'driver' ? 'driverMs' : 'navigatorMs';
    const max = Math.max(0, ...totals.map(t => t[key]));
    const candidates = max ? totals.filter(t => t[key] === max).map(t => t.participant.id) : [];
    return {participant: candidates.length === 1 ? candidates[0] : previous && candidates.includes(previous) ? previous : null,
        role, milliseconds: max, fraction: max ? max / totals.reduce((sum, t) => sum + t[key], 0) : 0,
        candidates};
}
export interface PushWork {totals: RoleTotal[]; sessions: {sessionId: string; ranges: WorkRange[]}[]}
export function summarizePushWork(sessions: readonly PairSession[], oids: readonly string[]): PushWork {
    const totals = new Map<string, RoleTotal>(), related: PushWork['sessions'] = [];
    for (const session of sessions) {
        const ranges = session.events.flatMap(e => e.kind === 'commit' && oids.includes(e.oid) ? [e.range] : []);
        if (!ranges.length) continue;
        related.push({sessionId: session.id, ranges});
        for (const item of roleTotals(session, ranges)) {
            const key = isGitHubUserId(item.participant.githubUserId) ? 'github-user:' + item.participant.githubUserId :
                'legacy:' + session.id + ':' + item.participant.id;
            const old = totals.get(key);
            if (old) {old.driverMs += item.driverMs; old.navigatorMs += item.navigatorMs;
                old.driver ||= item.driver; old.navigator ||= item.navigator;}
            else totals.set(key, {...clone(item), participant: {...clone(item.participant),
                ...(!isGitHubUserId(item.participant.githubUserId) && {id: key})}});
        }
    }
    return {totals: [...totals.values()], sessions: related};
}
export function nextWorkStart(session: PairSession) {
    return Math.max(0, ...session.events.flatMap(e => e.kind === 'commit' ? [e.range.to] : []));
}
export function composeCommit(session: PairSession, range: WorkRange, representative: string, message: string) {
    if (!validRange(session, range) || typeof message !== 'string' || !message.trim() || message.length > 64_000)
        throw new PairError('invalid');
    const author = session.participants.find(p => p.id === representative);
    if (!author) throw new PairError('representative');
    const totals = roleTotals(session, [range]);
    const drivers = totals.filter(p => p.driver).map(p => p.participant);
    const navigators = totals.filter(p => p.navigator).map(p => p.participant);
    const contributors = totals.filter(p => p.driver || p.navigator).map(p => p.participant);
    if (!contributors.length) throw new PairError('invalid');
    const names = (people: Participant[]) => people.map(p => `${p.name} (@${p.login})`).join(', ');
    const coauthors = contributors.filter(p => p.id !== representative).map(p => `Co-authored-by: ${p.name} <${p.email}>`);
    return {author: {name: author.name, email: author.email}, explicitAuthor: true as const,
        message: `${message.trim()}\n\nPair programming:\nDrivers: ${names(drivers)}\nNavigators: ${names(navigators)}\n\n` +
            `Pair-Session: ${session.id}\nPair-Range: ${range.from}..${range.to}\n${coauthors.join('\n')}`.trimEnd(),
        range: clone(range), representative, contributors};
}

/** Rebuild through validated commands so corrupt or future-format records never silently change meaning. */
export function parseSession(value: unknown): PairSession {
    if (!value || typeof value !== 'object') throw new PairError('invalid');
    const raw = value as PairSession;
    if (raw.schema !== 1 || !Array.isArray(raw.events) || !raw.events.length || !Array.isArray(raw.participants) ||
        !safeInteger(raw.revision) || raw.revision !== raw.events.length - 1 || raw.events[0]?.kind !== 'start') throw new PairError('invalid');
    const start = raw.events[0];
    let session = createSession({id: raw.id, workspaceId: raw.workspaceId, participants: raw.participants,
        driver: start.driver, navigator: start.navigator, preferredRole: raw.preferredRole, at: start.at, point: start.point});
    if (start.seq !== 0) throw new PairError('invalid');
    for (const event of raw.events.slice(1)) {
        if (event.seq !== session.events.length) throw new PairError('invalid');
        session = appendEvent(session, event, event.at);
    }
    if (session.revision !== raw.revision) throw new PairError('invalid');
    return session;
}
