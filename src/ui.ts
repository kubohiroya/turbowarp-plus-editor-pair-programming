// SPDX-License-Identifier: MPL-2.0
import {composeCommit, roleTotals, roles, suggestRepresentative, suggestFromTotals, type PushWork, type HandoffMethod, type PairSession,
    type Participant, type WorkRange} from './model.js';
import {PairController, type AccountView, type CommitChoice} from './controller.js';

const en = {
    title: 'Pair programming', driver: 'Driver', navigator: 'Navigator', representative: 'Representative',
    add: 'Add GitHub account', check: 'Check sign-in', name: 'Commit name', email: 'Confirmed commit email',
    emailHelp: 'Use the email you want recorded in shared commits, including your GitHub no-reply address.',
    start: 'Start pair session', swap: 'Swap roles', pause: 'Pause', resume: 'Resume', end: 'End session', close: 'Close',
    continue: 'Continue with current changes', commit: 'Commit before switching', branch: 'Commit and switch branch',
    branchName: 'Existing branch to open', preference: 'Default representative', driverPriority: 'Prefer driver time',
    navigatorPriority: 'Prefer navigator time', timeline: 'Timeline', note: 'Retrospective note', addNote: 'Add note',
    export: 'Export timeline', confirmCommit: 'Confirm shared commit', confirmPush: 'Confirm representative for push',
    confirm: 'Confirm', cancel: 'Cancel', reason: 'Suggested from recorded role time', keep: 'Keeping the confirmed representative',
    unknown: 'No measured time or tied candidates: choose a representative.', unavailable: 'Open a Git project folder to start.',
    missingAuth: 'GitHub authentication is not configured for this host.', failed: 'The operation could not be confirmed. Check the timeline, Git history and connection before retrying.',
    pending: 'Finish GitHub authorization, then check sign-in.', openAuth: 'Open GitHub authorization', participants: 'Shared contributors',
    noParticipants: 'Connect at least two GitHub accounts and confirm their commit names and emails.',
    reconnect: 'Reconnect your GitHub accounts before pushing. The saved timeline remains available.',
    missingCommit: 'Commit unavailable in the current repository', back: 'Related work', session: 'Session',
    saved: 'Recorded on this device', method: 'Handoff method',
    interrupted: 'Restored paused; time since the last recorded event was excluded.',
    readOnly: 'Viewing a past session or a session open in another tab.', unlinked: 'No work record is linked to this commit.',
    connections: 'Participants and GitHub connections', allowPush: 'Connect for push', canPush: 'Push connection ready',
    pushAuth: 'Connect the representative for push under Participants and GitHub connections.', disconnect: 'Disconnect account'
};
const ja: typeof en = {
    title: 'ペアプログラミング', driver: 'ドライバー', navigator: 'ナビゲーター', representative: '代表者',
    add: 'GitHubアカウントを追加', check: '認証完了を確認', name: 'コミットに記録する名前', email: '本人が確認したコミット用メール',
    emailHelp: '共同コミットに記録したいメールを入力してください。GitHubの非公開用メールも使えます。',
    start: 'ペア作業を開始', swap: '役割を交代', pause: '休憩', resume: '再開', end: '作業を終了', close: '閉じる',
    continue: '変更をそのまま引き継ぐ', commit: '記録して交代', branch: '記録してブランチを交代',
    branchName: '切り替え先の既存ブランチ', preference: '代表者の既定候補', driverPriority: 'ドライバーの担当割合を優先',
    navigatorPriority: 'ナビゲーターの担当割合を優先', timeline: 'タイムライン', note: '振り返りメモ', addNote: 'メモを追加',
    export: 'タイムラインを書き出す', confirmCommit: '共同コミットを確認', confirmPush: 'プッシュする代表者を確認',
    confirm: '確定', cancel: 'キャンセル', reason: '記録した担当時間からの候補', keep: '確定済みの代表者を維持',
    unknown: '担当時間が未記録か同率です。代表者を選んでください。', unavailable: 'Git管理された作品フォルダーを開いてください。',
    missingAuth: 'この環境にはGitHub認証が設定されていません。', failed: '操作の完了を確認できませんでした。タイムラインとGit履歴、接続を確認して再試行してください。',
    pending: 'GitHubで認証を終えてから、認証完了を確認してください。', openAuth: 'GitHubの認証を開く', participants: '共同作業者',
    noParticipants: '2つ以上のGitHubアカウントを接続し、それぞれの名前とメールを確認してください。',
    reconnect: 'プッシュ前にGitHubアカウントを再接続してください。保存済みのタイムラインは引き続き閲覧できます。',
    missingCommit: '現在のリポジトリにはこのコミットがありません', back: '関連する作業区間', session: '作業セッション',
    saved: 'この端末に記録', method: '引き継ぎ方法',
    interrupted: '休憩状態で復元（前回の記録以降の未観測時間を集計から除外）',
    readOnly: '過去のセッション、または別タブで開いているセッションを閲覧しています。', unlinked: 'このコミットに結びついた作業記録はありません。',
    connections: '参加者とGitHub接続', allowPush: 'プッシュ用に接続', canPush: 'プッシュ用の接続あり',
    pushAuth: '「参加者とGitHub接続」で代表者をプッシュ用に接続してください。', disconnect: 'アカウントを切断'
};
export const labelsFor = (locale: string) => locale.startsWith('ja') ? ja : en;
function node<K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, text?: string) {
    const element = document.createElement(tag); if (text !== undefined) element.textContent = text; return element;
}
function button(document: Document, text: string, action: () => void, disabled = false) {
    const result = node(document, 'button', text); result.type = 'button'; result.disabled = disabled;
    result.addEventListener('click', action); return result;
}
function field(document: Document, text: string, input: HTMLElement) {
    input.setAttribute('aria-label', text);
    const label = node(document, 'label', text); label.append(input); return label;
}
function select(document: Document, choices: readonly {value: string; label: string}[], value = '') {
    const element = node(document, 'select');
    for (const choice of choices) {const option = node(document, 'option', choice.label); option.value = choice.value; element.append(option);}
    element.value = value; return element;
}

export function confirmRepresentative(document: Document, controller: PairController, locale: string,
    session: PairSession, ranges: WorkRange[], kind: 'commit', message: string): Promise<CommitChoice>;
export function confirmRepresentative(document: Document, controller: PairController, locale: string,
    session: PairSession, ranges: WorkRange[], kind: 'push', message?: undefined, summary?: PushWork): Promise<string | null>;
export function confirmRepresentative(document: Document, controller: PairController, locale: string,
    session: PairSession, ranges: WorkRange[], kind: 'commit' | 'push', message?: string, summary?: PushWork): Promise<CommitChoice> {
    const l = labelsFor(locale), dialog = node(document, 'dialog'); dialog.className = 'tw-pair-dialog';
    dialog.setAttribute('aria-label', kind === 'commit' ? l.confirmCommit : l.confirmPush);
    const state = roles(session), totals = summary?.totals ?? roleTotals(session, ranges);
    const suggested = summary ? suggestFromTotals(totals, session.preferredRole, state.representative) : suggestRepresentative(session, ranges, controller.now());
    const people = [...session.participants, ...totals.map(t => t.participant)].filter((p, i, all) => all.findIndex(other => other.id === p.id) === i);
    const chooser = select(document, [{value: '', label: l.representative}, ...people.map(p =>
        ({value: p.id, label: `${p.name} (@${p.login})`}))], state.representative ?? suggested.participant ?? '');
    dialog.append(node(document, 'h2', kind === 'commit' ? l.confirmCommit : l.confirmPush), field(document, l.representative, chooser));
    dialog.append(node(document, 'p', state.representative ? l.keep : suggested.participant ?
        `${l.reason}: ${suggested.role === 'driver' ? l.driver : l.navigator} ${Math.round(suggested.fraction * 100)}%` : l.unknown));
    dialog.append(node(document, 'h3', l.participants));
    const list = node(document, 'ul');
    for (const total of totals.filter(t => t.driver || t.navigator)) list.append(node(document, 'li',
        `${total.participant.name} (@${total.participant.login}): ` + [total.driver && l.driver, total.navigator && l.navigator].filter(Boolean).join(' / ')));
    dialog.append(list);
    const preview = node(document, 'pre');
    let selectedRange = {...ranges[0]};
    const update = () => {
        accept.disabled = !chooser.value;
        if (kind === 'push') {
            const login = people.find(p => p.id === chooser.value)?.login.toLowerCase();
            accept.disabled ||= !controller.host.accounts.list().some(a => a.state.status === 'connected' && a.write && a.state.account?.login.toLowerCase() === login);
        }
        if (kind === 'commit') {
            list.replaceChildren();
            for (const total of roleTotals(session, [selectedRange]).filter(t => t.driver || t.navigator)) list.append(node(document, 'li',
                `${total.participant.name} (@${total.participant.login}): ` + [total.driver && l.driver, total.navigator && l.navigator].filter(Boolean).join(' / ')));
            preview.textContent = chooser.value ? composeCommit(session, selectedRange, chooser.value, message!).message : '';
        }
    };
    let finish: (choice: CommitChoice) => void;
    const accept = button(document, l.confirm, () => finish(kind === 'commit' ?
        {representative: chooser.value, range: selectedRange} : chooser.value), !chooser.value);
    chooser.onchange = update;
    if (kind === 'commit') {
        const starts = session.events.filter(e => e.seq < ranges[0].to &&
            (e.seq === ranges[0].from || ['start', 'swap', 'resume'].includes(e.kind)));
        const range = select(document, starts.map(e => ({value: String(e.seq),
            label: `${new Date(e.at).toLocaleTimeString(locale)} · ${e.seq === 0 ? l.start : e.kind === 'swap' ? l.swap : l.back}`})), String(ranges[0].from));
        range.onchange = () => {selectedRange = {...ranges[0], from: Number(range.value)}; update();};
        dialog.append(field(document, l.back, range), preview);
    } else dialog.append(node(document, 'p', l.pushAuth));
    update();
    const result = new Promise<CommitChoice>(resolve => {
        let settled = false;
        finish = id => {if (settled) return; settled = true; dialog.close(); dialog.remove(); resolve(id);};
        dialog.addEventListener('cancel', () => finish(null));
        dialog.addEventListener('close', () => finish(null));
    });
    dialog.append(accept, button(document, l.cancel, () => finish(null)));
    document.body.append(dialog); dialog.showModal(); return result;
}

export async function openPairPanel(document: Document, controller: PairController, locale = 'en', commitOid?: string) {
    const l = labelsFor(locale), dialog = node(document, 'dialog'); dialog.className = 'tw-pair-dialog';
    dialog.setAttribute('aria-label', l.title);
    const header = node(document, 'header'); header.append(node(document, 'h2', l.title), button(document, l.close, () => dialog.close()));
    const content = node(document, 'div'), error = node(document, 'p'); error.setAttribute('role', 'alert');
    dialog.append(header, error, content);
    const identities = new Map<string, {name: string; email: string}>();
    let selectedRange: WorkRange | undefined, method: HandoffMethod = 'continue', branch = '', initialDriver = '', initialNavigator = '';
    let history: PairSession[] = [], viewedSession: PairSession | null = null, noteDraft = '';
    let accountsOpen = true;
    const run = async (action: () => Promise<unknown>) => {
        error.textContent = '';
        try {
            await action();
            const workspace = await controller.host.workspace();
            if (workspace) history = await controller.host.store.list(workspace.id);
        } catch (failure) {if ((failure as {code?: string}).code !== 'cancelled') error.textContent = l.failed;}
        render();
    };
    const renderAccount = (view: AccountView, parent: HTMLElement) => {
        const section = node(document, 'section'); section.className = 'tw-pair-account';
        if (view.state.status !== 'connected' || !view.state.account) {
            section.append(node(document, 'p', l.pending));
            if (view.authorization) {
                const link = node(document, 'a', l.openAuth); link.href = view.authorization.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
                section.append(link);
                if (view.authorization.userCode) section.append(node(document, 'code', view.authorization.userCode));
            }
            section.append(button(document, l.check, () => {void run(() => controller.host.accounts.refresh(view.id));}, controller.busy));
        } else {
            const login = view.state.account.login, saved = controller.session?.participants.find(p => p.login.toLowerCase() === login.toLowerCase());
            const identity = identities.get(view.id) ?? {name: saved?.name ?? login, email: saved?.email ?? ''}; identities.set(view.id, identity);
            section.append(node(document, 'strong', '@' + login));
            const name = node(document, 'input'); name.value = identity.name; name.maxLength = 256; name.oninput = () => {identity.name = name.value;};
            const email = node(document, 'input'); email.type = 'email'; email.value = identity.email; email.maxLength = 256;
            email.oninput = () => {identity.email = email.value;};
            section.append(field(document, l.name, name), field(document, l.email, email), node(document, 'small', l.emailHelp));
            section.append(view.write ? node(document, 'small', l.canPush) : button(document, l.allowPush, () => {
                void run(async () => {
                    const workspace = await controller.host.workspace();
                    if (!workspace?.remote) throw new Error('remote');
                    await controller.host.accounts.begin(workspace.remote, view.mode ?? undefined, true);
                });
            }, controller.busy));
            if (saved) section.append(button(document, l.check, () => {
                void run(async () => {await controller.host.accounts.refresh(view.id); controller.bindParticipant(saved, view.id);});
            }, controller.busy));
        }
        section.append(button(document, l.disconnect, () => {void run(() => controller.host.accounts.disconnect(view.id));}, controller.busy));
        parent.append(section);
    };
    const render = () => {
        content.replaceChildren();
        const session = viewedSession ?? controller.session, state = session && roles(session);
        if (selectedRange && selectedRange.sessionId !== session?.id) selectedRange = undefined;
        const historical = !!viewedSession && viewedSession.id !== controller.session?.id;
        const locked = controller.busy || !controller.editable || historical;
        const sessions = [controller.session, ...history].filter((s): s is PairSession => !!s)
            .filter((s, i, all) => all.findIndex(other => other.id === s.id) === i);
        if (sessions.length) {
            const choice = select(document, sessions.map(s => ({value: s.id,
                label: `${new Date(s.events[0].at).toLocaleString(locale)} · ${s.participants.map(p => p.name).join(' / ')}`})), session?.id);
            choice.onchange = () => {viewedSession = choice.value === controller.session?.id ? null : sessions.find(s => s.id === choice.value)!;
                selectedRange = undefined; render();};
            content.append(field(document, l.session, choice));
        }
        if (!controller.editable || historical) content.append(node(document, 'p', l.readOnly));
        const accounts = controller.host.accounts.list();
        const connections = node(document, 'details'); connections.open = accountsOpen;
        connections.append(node(document, 'summary', l.connections));
        connections.ontoggle = () => {if (connections.isConnected) accountsOpen = connections.open;};
        for (const account of accounts) renderAccount(account, connections);
        connections.append(button(document, l.add, () => {void run(async () => {
            const workspace = await controller.host.workspace();
            if (!workspace?.remote) throw new Error('remote');
            await controller.host.accounts.begin(workspace.remote);
        });}, locked || !controller.host.accounts.modes.length));
        if (!controller.host.accounts.modes.length) connections.append(node(document, 'p', l.missingAuth));
        content.append(connections);
        const preference = select(document, [{value: 'driver', label: l.driverPriority}, {value: 'navigator', label: l.navigatorPriority}],
            session?.preferredRole ?? 'driver');
        preference.disabled = locked;
        preference.onchange = () => {if (session) void run(() => controller.setPreference(preference.value as 'driver' | 'navigator'));};
        content.append(field(document, l.preference, preference));
        if (!historical && (!session || state!.ended)) {
            const connected = accounts.filter(a => a.state.status === 'connected' && a.state.account);
            const choices = connected.map(a => ({value: a.id, label: '@' + a.state.account!.login}));
            initialDriver ||= choices[0]?.value ?? ''; initialNavigator ||= choices[1]?.value ?? '';
            const driver = select(document, choices, initialDriver), navigator = select(document, choices, initialNavigator);
            driver.onchange = () => {initialDriver = driver.value;}; navigator.onchange = () => {initialNavigator = navigator.value;};
            content.append(field(document, l.driver, driver), field(document, l.navigator, navigator));
            content.append(node(document, 'p', l.noParticipants), button(document, l.start, () => {void run(async () => {
                const connected = accounts.filter(a => a.state.status === 'connected' && a.state.account);
                const people: Participant[] = connected.map(a => ({id: 'github:' + a.state.account!.login.toLowerCase(),
                    login: a.state.account!.login, name: identities.get(a.id)!.name, email: identities.get(a.id)!.email}));
                for (let i = 0; i < people.length; i++) controller.bindParticipant(people[i], connected[i].id);
                const chosen = (id: string) => people[connected.findIndex(a => a.id === id)]?.id;
                await controller.start(people, chosen(initialDriver), chosen(initialNavigator), preference.value as 'driver' | 'navigator');
                accountsOpen = false;
            });}, locked || accounts.filter(a => a.state.status === 'connected').length < 2));
        }
        if (!session) return;
        const person = (id: string) => session.participants.find(p => p.id === id)?.name ?? id;
        const totals = roleTotals(session, selectedRange ? [selectedRange] : undefined, controller.now());
        content.append(node(document, 'p', `${l.driver}: ${person(state!.driver)} / ${l.navigator}: ${person(state!.navigator)}`));
        if (!state!.ended && !historical) {
            const roleChoices = session.participants.map(p => ({value: p.id, label: `${p.name} (@${p.login})`}));
            const driverChoice = select(document, roleChoices, state!.driver);
            driverChoice.disabled = locked || state!.paused;
            driverChoice.onchange = () => {
                const id = driverChoice.value;
                void run(() => controller.swap(method, branch, {driver: id,
                    navigator: id === state!.navigator ? state!.driver : state!.navigator}));
            };
            content.append(field(document, l.driver, driverChoice));
            const methodSelect = select(document, [{value: 'continue', label: l.continue}, {value: 'commit', label: l.commit},
                {value: 'branch', label: l.branch}], method);
            methodSelect.onchange = () => {method = methodSelect.value as HandoffMethod; render();};
            methodSelect.disabled = locked;
            content.append(field(document, l.method, methodSelect));
            if (method === 'branch') {
                const input = node(document, 'input'); input.value = branch; input.oninput = () => {branch = input.value;};
                content.append(field(document, l.branchName, input));
            }
            content.append(button(document, l.swap, () => {void run(() => controller.swap(method, branch));}, locked || state!.paused),
                button(document, state!.paused ? l.resume : l.pause, () => {void run(() => controller.command(state!.paused ? 'resume' : 'pause'));}, locked),
                button(document, l.end, () => {void run(() => controller.command('end'));}, locked));
        }
        const representative = select(document, [{value: '', label: l.representative}, ...session.participants.map(p =>
            ({value: p.id, label: p.name}))], state!.representative ?? '');
        representative.disabled = locked;
        representative.onchange = () => {if (representative.value) void run(() => controller.selectRepresentative(representative.value));};
        content.append(field(document, l.representative, representative));
        const table = node(document, 'table'), head = node(document, 'tr');
        for (const title of [l.participants, l.driver, l.navigator]) head.append(node(document, 'th', title)); table.append(head);
        const driverMs = totals.reduce((sum, t) => sum + t.driverMs, 0), navigatorMs = totals.reduce((sum, t) => sum + t.navigatorMs, 0);
        const duration = (ms: number, all: number) => {
            const seconds = Math.floor(ms / 1000), minutes = Math.floor(seconds / 60);
            return `${minutes}:${String(seconds % 60).padStart(2, '0')} (${all ? Math.round(ms / all * 100) : 0}%)`;
        };
        for (const total of totals) {
            const row = node(document, 'tr');
            for (const value of [total.participant.name, duration(total.driverMs, driverMs), duration(total.navigatorMs, navigatorMs)])
                row.append(node(document, 'td', value));
            table.append(row);
        }
        content.append(table, node(document, 'h3', l.timeline));
        if (selectedRange) content.append(button(document, l.timeline, () => {selectedRange = undefined; render();}));
        const timeline = node(document, 'ol'); timeline.className = 'tw-pair-timeline';
        for (const event of session.events) {
            if (event.kind === 'checkpoint' || selectedRange && (event.seq < selectedRange.from || event.seq > selectedRange.to)) continue;
            const item = node(document, 'li'); item.dataset.sequence = String(event.seq);
            const time = node(document, 'time', new Date(event.at).toLocaleTimeString(locale)); time.dateTime = new Date(event.at).toISOString(); item.append(time);
            const descriptions: Record<string, string> = {start: l.start, swap: l.swap, pause: l.pause, resume: l.resume,
                end: l.end, representative: l.representative, preference: l.preference, suspend: l.interrupted};
            if (event.kind === 'commit') {
                item.append(button(document, event.oid.slice(0, 8), () => {void run(async () => {
                    if (controller.host.hasCommit && !await controller.host.hasCommit(event.oid)) {error.textContent = l.missingCommit; return;}
                    await controller.host.showCommit(event.oid);
                });}), button(document, l.back, () => {selectedRange = event.range; render();}));
            } else if (event.kind === 'note') item.append(node(document, 'span', event.text));
            else item.append(node(document, 'span', (descriptions[event.kind] ?? event.kind) +
                ('driver' in event ? `: ${person(event.driver)} / ${person(event.navigator)}` :
                    event.kind === 'representative' ? `: ${person(event.participant)}` : '')));
            timeline.append(item);
        }
        content.append(timeline);
        if (!state!.ended && !historical) {
            const note = node(document, 'textarea'); note.maxLength = 4000;
            note.value = noteDraft; note.oninput = () => {noteDraft = note.value;};
            content.append(field(document, l.note, note), button(document, l.addNote, () => {void run(async () => {
                await controller.command('note', note.value); noteDraft = '';
            });}, locked));
        }
        content.append(node(document, 'small', l.saved), button(document, l.export, () => {
            const url = URL.createObjectURL(new Blob([JSON.stringify(session, null, 2)], {type: 'application/json'}));
            const link = node(document, 'a'); link.href = url; link.download = `pair-session-${session.id}.json`; link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }));
    };
    const unsubscribe = controller.subscribe(render);
    dialog.addEventListener('close', () => {unsubscribe(); dialog.remove();}, {once: true});
    document.body.append(dialog); dialog.showModal();
    try {
        await controller.host.onOpen?.(); await controller.open(); accountsOpen = !controller.session;
        const workspace = await controller.host.workspace();
        if (workspace) history = await controller.host.store.list(workspace.id);
        if (commitOid) {
            const related = history.find(s => s.events.some(e => e.kind === 'commit' && e.oid === commitOid));
            viewedSession = related?.id === controller.session?.id ? null : related ?? null;
            const event = related?.events.find(e => e.kind === 'commit' && e.oid === commitOid);
            if (event?.kind === 'commit') selectedRange = event.range;
            else error.textContent = l.unlinked;
        }
        render();
    } catch {error.textContent = l.unavailable;}
}

const controllers = new WeakMap<object, PairController>();
const registrations = new WeakMap<object, Set<() => void>>();
export function registerPairController(vm: object, controller: PairController) {
    controllers.set(vm, controller);
    registrations.get(vm)?.forEach(listener => listener());
    return () => {if (controllers.get(vm) === controller) {controllers.delete(vm); registrations.get(vm)?.forEach(listener => listener());}};
}
export const pairControllerFor = (vm: object) => controllers.get(vm);
export function mountPairProgrammingControls(element: HTMLElement, vm: object, locale = 'en') {
    const l = labelsFor(locale), document = element.ownerDocument;
    const control = button(document, l.title, () => {
        const controller = controllers.get(vm);
        if (controller) void openPairPanel(document, controller, locale);
    });
    control.className = 'tw-pair-trigger'; element.append(control);
    let stop: (() => void) | undefined;
    const update = () => {
        const controller = controllers.get(vm), session = controller?.session;
        control.disabled = !controller;
        if (session && !roles(session).ended) {
            const state = roles(session), person = (id: string) => session.participants.find(p => p.id === id)?.name ?? id;
            control.textContent = `${l.driver}: ${person(state.driver)} ⇄`;
            control.title = `${l.navigator}: ${person(state.navigator)}`;
        } else {control.textContent = l.title; control.title = controller ? l.title : l.unavailable;}
    };
    const bind = () => {stop?.(); stop = controllers.get(vm)?.subscribe(update); update();};
    let listeners = registrations.get(vm);
    if (!listeners) registrations.set(vm, listeners = new Set());
    listeners.add(bind); bind();
    return () => {stop?.(); listeners!.delete(bind); control.remove();};
}
