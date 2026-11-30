// SPDX-License-Identifier: MPL-2.0
import {composeCommit, roleTotals, roles, sameGitHubUser, isGitHubUserId, suggestRepresentative, suggestFromTotals, type PushWork, type HandoffMethod, type PairSession,
    type Participant, type WorkRange} from './model.js';
import {PairController, type AccountView, type CommitChoice} from './controller.js';

const en = {
    accountTitle: 'Accounts and pair programming', accountMenu: 'Accounts and pair programming', chooseAccount: 'Use this account',
    accountHelp: 'The selected account creates future commits and pushes. During a pair session, it is the representative. Changing it keeps roles and existing commits unchanged.',
    pairTab: 'Pair programming', commitAccount: 'Account for commits', inUse: 'In use', noAccount: 'Choose an account', manageAccounts: 'Manage accounts', accountTab: 'Accounts', mode: 'Connection mode', remote: 'GitHub repository URL',
    reviewPermission: 'Allow pull request reviews', authMethod: 'Authentication method', remember: 'Save this token on this device',
    login: 'GitHub account name', pairMemberOnly: 'Choose a participant of the current pair session.',
    restoreDesktop: 'Restore saved Desktop connection',
    authApp: 'GitHub App', authPat: 'Personal access token', authHelper: 'Saved Git credentials', addHeading: 'Connect another account',

    title: 'Pair programming', driver: 'Driver', navigator: 'Navigator', representative: 'Representative',
    add: 'Add GitHub account', check: 'Check sign-in', name: 'Commit name', email: 'Confirmed commit email',
    emailHelp: 'Use the email you want recorded in shared commits, including your GitHub no-reply address.',
    start: 'Start pair session', swap: 'Swap roles', pause: 'Pause', resume: 'Resume', end: 'End session', close: 'Close',
    continue: 'Continue with current changes', commit: 'Commit before switching', branch: 'Commit and switch branch',
    branchName: 'Existing branch to open', preference: 'Default representative', driverPriority: 'Prefer driver time',
    navigatorPriority: 'Prefer navigator time', timeline: 'Timeline', noSession: 'Start a pair session to record its timeline here.', note: 'Retrospective note', addNote: 'Add note',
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
    pushAuth: 'Connect the representative for push under Participants and GitHub connections.', disconnect: 'Sign out of this editor',
    signOutAll: 'Sign everyone out', accounts: 'GitHub accounts', confirmSignOut: 'Confirm sign-out',
    signOutExplain: 'Stop new Git operations and remove these editor connections. Shared work and history remain.',
    signOutScope: 'GitHub app authorization and browser sign-in are separate. Check the intended account on GitHub.',
    localStopped: 'This editor: stopped', proxyRevoked: 'Proxy connection: revoked', proxyPending: 'Proxy connection: revocation unconfirmed',
    githubUnconfirmed: 'GitHub tokens: revocation unconfirmed', githubPending: 'GitHub tokens: revocation pending',
    githubRevoked: 'GitHub tokens: revocation confirmed', authorizationRevoked: 'GitHub app authorization: revocation confirmed',
    retrySignOut: 'Retry revocation', revokeOnGitHub: 'Review app authorization on GitHub',
    revokeImpact: 'Revoking this app authorization also affects this account’s connections to the app on other devices.',
    browserSignOut: 'How to sign out of GitHub in the browser', representativeCleared: 'Representative cleared after sign-out',
    signOutHistoryPending: 'Sign-out stopped access, but clearing the representative in the work history is not yet saved.',
    interruptedPush: 'Sign-out was requested during a push. A push may already have been accepted; check GitHub before retrying.',
    retryHistory: 'Retry saving representative removal', signOutReceipt: 'Sign-out result for this connection',
    unsavedSignOut: 'The revocation status could not be saved on this device. Review the GitHub authorization before closing this window.',
    identityRequired: 'Reconnect and verify the GitHub user ID. A login name alone cannot authorize pair operations.',
    savedParticipant: 'Saved participant', chooseParticipant: 'Choose a saved participant', linkAccount: 'Verify saved participant',
    confirmLegacy: 'Confirm that this GitHub account belongs to the saved participant. Names, previous commits and role history will remain unchanged.',
    identityLinked: 'GitHub account verified', githubId: 'GitHub user ID',
    resumePrompt: 'Paused while you were away. Resume pair work?', resumeNow: 'Resume', dismissResume: 'Stay paused',
    unavailableHelp: 'Open a Git project folder to swap roles, make shared commits and review the timeline.',
    openFolder: 'Open project folder'
};
const ja: typeof en = {
    accountTitle: 'アカウント・ペアプロ', accountMenu: 'アカウント・ペアプロ', chooseAccount: 'このアカウントを使う',
    accountHelp: '選んだアカウントで今後のコミットとプッシュを行います。ペア作業中は、このアカウントが代表者になります。切り替えても役割と既存コミットは変わりません。',
    pairTab: 'ペアプロ', commitAccount: 'コミットに使うアカウント', inUse: '使用中', noAccount: 'アカウントを選択', manageAccounts: 'アカウントの管理', accountTab: 'アカウント', mode: '接続方式', remote: 'GitHubリポジトリURL',
    reviewPermission: 'プルリクエストのレビューを許可する', authMethod: '認証方式', remember: 'このトークンを端末に保存する',
    login: 'GitHubアカウント名', pairMemberOnly: '現在のペア作業の参加者から選択してください。',
    restoreDesktop: '保存済みDesktop接続を復元',
    authApp: 'GitHub App', authPat: '個人アクセストークン', authHelper: '保存済みGit認証情報', addHeading: '別のアカウントを接続',

    title: 'ペアプログラミング', driver: 'ドライバー', navigator: 'ナビゲーター', representative: '代表者',
    add: 'GitHubアカウントを追加', check: '認証完了を確認', name: 'コミットに記録する名前', email: '本人が確認したコミット用メール',
    emailHelp: '共同コミットに記録したいメールを入力してください。GitHubの非公開用メールも使えます。',
    start: 'ペア作業を開始', swap: '役割を交代', pause: '休憩', resume: '再開', end: '作業を終了', close: '閉じる',
    continue: '変更をそのまま引き継ぐ', commit: '記録して交代', branch: '記録してブランチを交代',
    branchName: '切り替え先の既存ブランチ', preference: '代表者の既定候補', driverPriority: 'ドライバーの担当割合を優先',
    navigatorPriority: 'ナビゲーターの担当割合を優先', timeline: 'タイムライン', noSession: 'ペア作業を始めると、ここに記録が表示されます。', note: '振り返りメモ', addNote: 'メモを追加',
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
    pushAuth: '「参加者とGitHub接続」で代表者をプッシュ用に接続してください。', disconnect: 'このエディターからサインアウト',
    signOutAll: '全員をサインアウト', accounts: 'GitHubアカウント', confirmSignOut: 'サインアウトを確認',
    signOutExplain: '新しいGit操作を停止し、このエディターの接続を解除します。共同作業と履歴は保持します。',
    signOutScope: 'GitHub側のアプリ認可とブラウザーのサインイン状態は別です。GitHubで対象アカウントを確認してください。',
    localStopped: 'このエディター：利用停止済み', proxyRevoked: 'プロキシ接続：失効を確認', proxyPending: 'プロキシ接続：失効は未確認',
    githubUnconfirmed: 'GitHubトークン：失効は未確認', githubPending: 'GitHubトークン：失効待ち',
    githubRevoked: 'GitHubトークン：失効を確認', authorizationRevoked: 'GitHubアプリ認可：取り消しを確認',
    retrySignOut: '失効を再試行', revokeOnGitHub: 'GitHubでアプリ認可を確認',
    revokeImpact: 'このアプリの認可を取り消すと、同じアカウントの他端末でのこのアプリへの接続にも影響します。',
    browserSignOut: 'ブラウザーからGitHubをサインアウトする手順', representativeCleared: 'サインアウトに伴う代表者の解除',
    signOutHistoryPending: '利用は停止済みですが、代表者解除の履歴はまだ保存できていません。',
    interruptedPush: 'プッシュ中にサインアウトしました。受理されている場合があるため、再試行前にGitHubの履歴を確認してください。',
    retryHistory: '代表者解除の保存を再試行', signOutReceipt: 'この接続のサインアウト結果',
    unsavedSignOut: '失効状況をこの端末に保存できませんでした。画面を閉じる前にGitHub側の認可を確認してください。',
    identityRequired: '再接続してGitHubユーザーIDを確認してください。ログイン名だけではペアの操作を許可できません。',
    savedParticipant: '保存済みの参加者', chooseParticipant: '保存済みの参加者を選択', linkAccount: '保存済みの参加者を本人確認',
    confirmLegacy: 'このGitHubアカウントが保存済みの参加者本人のものか確認してください。名前、既存コミット、役割の履歴は変更しません。',
    identityLinked: 'GitHubアカウントの本人確認', githubId: 'GitHubユーザーID',
    resumePrompt: '休憩中です。ペア作業を再開しますか？', resumeNow: '再開', dismissResume: '休憩を続ける',
    unavailableHelp: 'Git管理された作品フォルダーを開くと、役割交代・共同コミット・振り返りを使えます。',
    openFolder: '作品フォルダーを開く'
};
export const labelsFor = (locale: string) => locale.startsWith('ja') ? ja : en;
function node<K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, text?: string) {
    const element = document.createElement(tag); if (text !== undefined) element.textContent = text; return element;
}
function divider(document: Document) {
    const element = node(document, 'hr'); element.className = 'tw-pair-divider'; element.setAttribute('role', 'separator'); return element;
}
function button(document: Document, text: string, action: () => void, disabled = false) {
    const result = node(document, 'button', text); result.type = 'button'; result.disabled = disabled;
    result.addEventListener('click', action); return result;
}
function closeButton(document: Document, label: string, action: () => void) {
    const result = button(document, '', action); result.className = 'tw-pair-close';
    result.setAttribute('aria-label', label); result.title = label;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18');
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M4 4l8 8M12 4l-8 8'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.6');
    path.setAttribute('stroke-linecap', 'round'); path.setAttribute('fill', 'none');
    svg.append(path); result.append(svg); return result;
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
function avatar(document: Document, login: string, githubUserId?: number) {
    const result = node(document, 'span'); result.className = 'tw-pair-avatar'; result.setAttribute('aria-hidden', 'true');
    const fallback = node(document, 'span', login.slice(0, 1).toUpperCase() || '?');
    fallback.className = 'tw-pair-avatar__fallback'; result.append(fallback);
    // Public GitHub avatars need no token, cookies or referrer, including for saved sessions.
    if (isGitHubUserId(githubUserId)) {
        const image = node(document, 'img'); image.alt = ''; image.width = image.height = 24;
        image.crossOrigin = 'anonymous'; image.referrerPolicy = 'no-referrer'; image.loading = 'lazy'; image.decoding = 'async';
        image.addEventListener('load', () => {result.dataset.loaded = 'true';});
        image.addEventListener('error', () => {image.remove();});
        image.src = `https://avatars.githubusercontent.com/u/${githubUserId}?s=64`;
        result.append(image);
    }
    return result;
}
function personView(document: Document, person: {login: string; name?: string; githubUserId?: number; id?: string | number}) {
    const result = node(document, 'span'); result.className = 'tw-pair-person';
    result.append(avatar(document, person.login, person.githubUserId ?? (typeof person.id === 'number' ? person.id : undefined)),
        node(document, 'span', person.name ?? '@' + person.login)); return result;
}
function personField(document: Document, text: string, input: HTMLSelectElement,
    people: readonly {id: string; login: string; githubUserId?: number}[]) {
    const result = field(document, text, input), portrait = node(document, 'span');
    const update = () => {
        const person = people.find(p => p.id === input.value);
        portrait.replaceChildren(...(person ? [avatar(document, person.login, person.githubUserId)] : [])); portrait.hidden = !person;
    };
    result.insertBefore(portrait, input); input.addEventListener('change', update); update(); return result;
}

async function confirmSignOut(document: Document, controller: PairController, locale: string, id?: string) {
    const l = labelsFor(locale), dialog = node(document, 'dialog'); dialog.className = 'tw-pair-dialog';
    dialog.setAttribute('aria-label', l.confirmSignOut);
    dialog.append(node(document, 'h2', id === undefined ? l.signOutAll : l.disconnect),
        node(document, 'p', l.signOutExplain), node(document, 'p', l.signOutScope));
    const list = node(document, 'ul');
    for (const account of controller.host.accounts.list().filter(a => id === undefined || a.id === id)) {
        if (account.signOut && !account.signOut.retryable) continue;
        const actor = account.state.account ?? account.signOut?.account;
        const item = node(document, 'li'); item.append(actor ? personView(document, actor) : node(document, 'span', l.pending)); list.append(item);
    }
    dialog.append(list);
    const accepted = await new Promise<boolean>(resolve => {
        let done = false;
        const finish = (value: boolean) => {if (done) return; done = true; dialog.close(); dialog.remove(); resolve(value);};
        dialog.append(button(document, l.cancel, () => finish(false)),
            button(document, id === undefined ? l.signOutAll : l.disconnect, () => finish(true)));
        dialog.addEventListener('cancel', () => finish(false)); dialog.addEventListener('close', () => finish(false));
        document.body.append(dialog); dialog.showModal();
    });
    if (accepted) await controller.signOut(id);
}

async function confirmParticipantLink(document: Document, controller: PairController, locale: string, participantId: string, accountId: string) {
    const l = labelsFor(locale), person = controller.session?.participants.find(p => p.id === participantId),
        account = controller.host.accounts.list().find(a => a.id === accountId)?.state.account;
    if (!person || !isGitHubUserId(account?.id)) return;
    const dialog = node(document, 'dialog'); dialog.className = 'tw-pair-dialog'; dialog.setAttribute('aria-label', l.linkAccount);
    dialog.append(node(document, 'h2', l.linkAccount), node(document, 'p', l.confirmLegacy), personView(document, person),
        node(document, 'p', '↓'), personView(document, account), node(document, 'p', `${l.githubId}: ${account.id}`));
    const accepted = await new Promise<boolean>(resolve => {
        let done = false;
        const finish = (value: boolean) => {if (done) return; done = true; dialog.close(); dialog.remove(); resolve(value);};
        dialog.append(button(document, l.cancel, () => finish(false)), button(document, l.confirm, () => finish(true)));
        dialog.addEventListener('cancel', () => finish(false)); dialog.addEventListener('close', () => finish(false));
        document.body.append(dialog); dialog.showModal();
    });
    if (accepted) await controller.linkParticipant(participantId, accountId);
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
    const previous = session.participants.find(p => p.id === state.representative);
    const suggested = summary ? suggestFromTotals(totals, session.preferredRole,
        totals.find(t => isGitHubUserId(previous?.githubUserId) && t.participant.githubUserId === previous.githubUserId)?.participant.id ?? state.representative) :
        suggestRepresentative(session, ranges, controller.now());
    const people = [...session.participants, ...totals.map(t => t.participant)].filter((p, i, all) =>
        all.findIndex(other => other.id === p.id || isGitHubUserId(p.githubUserId) && p.githubUserId === other.githubUserId) === i);
    const candidate = totals.find(t => t.participant.id === suggested.participant)?.participant;
    const suggestedId = people.find(p => p.id === suggested.participant || isGitHubUserId(candidate?.githubUserId) && p.githubUserId === candidate.githubUserId)?.id;
    const chooser = select(document, [{value: '', label: l.representative}, ...people.map(p =>
        ({value: p.id, label: `${p.name} (@${p.login})`}))], state.representative ?? suggestedId ?? '');
    dialog.append(node(document, 'h2', kind === 'commit' ? l.confirmCommit : l.confirmPush), personField(document, l.representative, chooser, people));
    dialog.append(node(document, 'p', state.representative ? l.keep : suggested.participant ?
        `${l.reason}: ${suggested.role === 'driver' ? l.driver : l.navigator} ${Math.round(suggested.fraction * 100)}%` : l.unknown));
    dialog.append(node(document, 'h3', l.participants));
    const list = node(document, 'ul');
    const contributor = (total: typeof totals[number]) => {
        const item = node(document, 'li');
        item.append(personView(document, {...total.participant, name: `${total.participant.name} (@${total.participant.login})`}),
            document.createTextNode(': ' + [total.driver && l.driver, total.navigator && l.navigator].filter(Boolean).join(' / ')));
        return item;
    };
    for (const total of totals.filter(t => t.driver || t.navigator)) list.append(contributor(total));
    dialog.append(list);
    if (people.some(p => !isGitHubUserId(p.githubUserId))) dialog.append(node(document, 'p', l.identityRequired));
    const preview = node(document, 'pre');
    let selectedRange = {...ranges[0]};
    const update = () => {
        const person = people.find(p => p.id === chooser.value);
        accept.disabled = !chooser.value || controller.participantStopped(chooser.value) || !isGitHubUserId(person?.githubUserId);
        if (kind === 'push') {
            accept.disabled ||= !controller.host.accounts.list().some(a => a.state.status === 'connected' && a.write && sameGitHubUser(person, a.state.account));
        }
        if (kind === 'commit') {
            list.replaceChildren();
            for (const total of roleTotals(session, [selectedRange]).filter(t => t.driver || t.navigator)) list.append(contributor(total));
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
    const stop = controller.subscribe(() => {
        if (chooser.value && controller.participantStopped(chooser.value)) finish(null); else update();
    });
    const stopAccounts = controller.host.accounts.subscribe?.(update);
    dialog.addEventListener('close', () => {stop(); stopAccounts?.();}, {once: true});
    dialog.append(accept, button(document, l.cancel, () => finish(null)),
        button(document, l.accounts, () => {void openPairPanel(document, controller, locale, undefined, true);}));
    document.body.append(dialog); dialog.showModal(); return result;
}

export async function openPairPanel(document: Document, controller: PairController, locale = 'en', commitOid?: string, showAccounts = false, addAccount = false, returnFocus?: HTMLElement, showTimeline = false) {
    const l = labelsFor(locale), dialog = node(document, 'dialog'); dialog.className = 'tw-pair-dialog';
    dialog.setAttribute('aria-label', l.accountTitle);
    const header = node(document, 'header'); header.append(node(document, 'h2', l.accountTitle), closeButton(document, l.close, () => dialog.close()));
    const content = node(document, 'div'), error = node(document, 'p'); error.setAttribute('role', 'alert');
    dialog.append(header, error, content);
    const identities = new Map<string, {name: string; email: string}>();
    let tab: 'accounts' | 'pair' | 'timeline' = showAccounts ? 'accounts' : showTimeline || commitOid ? 'timeline' : 'pair';
    let remote = '', mode = controller.host.accounts.modes[0], authMethod = 'github-app', remember = false, credentialLogin = '';
    let write = false, review = false, methods: readonly string[] = ['github-app'];
    let addButton: HTMLButtonElement | undefined;
    const nav = node(document, 'nav'); nav.setAttribute('aria-label', l.accountTitle);
    const accountTab = button(document, l.accountTab, () => {tab = 'accounts'; viewedSession = null; render();});
    const pairTab = button(document, l.pairTab, () => {tab = 'pair'; render();});
    const timelineTab = button(document, l.timeline, () => {tab = 'timeline'; render();});
    nav.append(accountTab, pairTab, timelineTab); header.after(nav);
    const loadMethods = async () => {
        methods = mode === 'desktop' ? await controller.host.accounts.getDesktopAuthMethods?.(remote || undefined) ?? ['github-app'] : ['github-app'];
        if (!methods.includes(authMethod)) authMethod = methods[0] ?? '';
    };
    let selectedRange: WorkRange | undefined, method: HandoffMethod = 'continue', branch = '', initialDriver = '', initialNavigator = '';
    let history: PairSession[] = [], viewedSession: PairSession | null = null, noteDraft = '';
    let accountsOpen = true;

    const run = async (action: () => Promise<unknown>) => {
        error.textContent = '';
        try {
            await action();
            const workspace = await controller.host.workspace();
            if (workspace) history = await controller.host.store.list(workspace.id);
        } catch (failure) {
            const code = (failure as {code?: string; message?: string}).code ?? (failure as Error).message;
            if (code !== 'cancelled') error.textContent = code === 'identity' || code === 'ACCOUNT_ID_REQUIRED' ? l.identityRequired : l.failed;
        }
        render();
    };
    const renderAccount = (view: AccountView, parent: HTMLElement) => {
        const section = node(document, 'section'); section.className = 'tw-pair-account';
        if (view.signOut) {
            const status = view.signOut;
            section.append(node(document, 'small', l.signOutReceipt + (status.at ? ' · ' + new Date(status.at).toLocaleString(locale) : '')));
            if (status.account) section.append(personView(document, status.account));
            section.append(node(document, 'p', l.localStopped),
                node(document, 'p', status.session === 'revoked' ? l.proxyRevoked : l.proxyPending),
                node(document, 'p', status.github === 'token-revoked' ? l.githubRevoked :
                    status.github === 'authorization-revoked' ? l.authorizationRevoked :
                    status.github === 'pending' ? l.githubPending : l.githubUnconfirmed));
            if (status.recorded === false) section.append(node(document, 'p', l.unsavedSignOut));
            if (status.retryable) section.append(button(document, l.retrySignOut,
                () => {void run(() => controller.signOut(view.id));}, controller.signingOut.has(view.id)));
            const link = node(document, 'a', l.revokeOnGitHub + (status.account ? ` (@${status.account.login})` : ''));
            link.href = 'https://github.com/settings/apps/authorizations'; link.target = '_blank'; link.rel = 'noopener noreferrer';
            section.append(link, node(document, 'p', l.revokeImpact));
            parent.append(section); return;
        } else if (view.state.status !== 'connected' || !view.state.account) {
            section.append(node(document, 'p', view.state.status === 'reauth-required' ? l.identityRequired : l.pending));
            if (view.authorization) {
                const link = node(document, 'a', l.openAuth); link.href = view.authorization.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
                section.append(link);
                if (view.authorization.userCode) section.append(node(document, 'code', view.authorization.userCode));
            }
            section.append(button(document, l.check, () => {void run(async () => {const updated = await controller.host.accounts.refresh(view.id); if (updated.state.status === 'connected' && !controller.activePair && !controller.selectedAccount()) await controller.selectAccount(updated.id);});}, controller.busy));
        } else {
            const account = view.state.account, login = account.login,
                saved = controller.session?.participants.find(p => sameGitHubUser(p, account));
            const identity = identities.get(view.id) ?? controller.accountIdentity(view) ?? {name: saved?.name ?? login, email: saved?.email ?? ''}; identities.set(view.id, identity);
            const heading = node(document, 'strong'); heading.append(personView(document, account)); section.append(heading);
            if (isGitHubUserId(account.id)) section.append(node(document, 'small', `${l.githubId}: ${account.id}`));
            const name = node(document, 'input'); name.value = identity.name; name.maxLength = 256; name.oninput = () => {identity.name = name.value; controller.setAccountIdentity(view, identity.name, identity.email);};
            const email = node(document, 'input'); email.type = 'email'; email.value = identity.email; email.maxLength = 256;
            email.oninput = () => {identity.email = email.value; controller.setAccountIdentity(view, identity.name, identity.email);};
            section.append(field(document, l.name, name), field(document, l.email, email), node(document, 'small', l.emailHelp));
            section.append(view.write ? node(document, 'small', l.canPush) : button(document, l.allowPush, () => {
                void run(async () => {
                    const workspace = await controller.host.workspace();
                    if (!workspace?.remote) throw new Error('remote');
                    await controller.host.accounts.begin(workspace.remote, view.mode ?? undefined, true);
                });
            }, controller.busy));
            section.append(button(document, controller.selectedAccount()?.id === view.id ? '✓ ' + l.inUse : l.chooseAccount,
                () => {void run(() => controller.selectAccount(view.id));}, controller.busy || !controller.editable || !controller.canSelectAccount(view)));
            if (saved) section.append(button(document, l.check, () => {
                void run(async () => {await controller.host.accounts.refresh(view.id); controller.bindParticipant(saved, view.id);});
            }, controller.busy));
            const legacy = controller.session?.participants.filter(p => p.githubUserId === undefined) ?? [];
            if (legacy.length && isGitHubUserId(account.id) && !viewedSession) {
                const choice = select(document, [{value: '', label: l.chooseParticipant}, ...legacy.map(p =>
                    ({value: p.id, label: `${p.name} (@${p.login})`}))]);
                const link = button(document, l.linkAccount, () => {void run(() =>
                    confirmParticipantLink(document, controller, locale, choice.value, view.id));}, true);
                choice.onchange = () => {link.disabled = !choice.value || controller.busy || !controller.editable;};
                section.append(field(document, l.savedParticipant, choice), link);
            }
        }
        section.append(divider(document), button(document, l.disconnect,
            () => {void run(() => confirmSignOut(document, controller, locale, view.id));}, controller.signingOut.has(view.id)));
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
        if (sessions.length && tab !== 'accounts') {
            const choice = select(document, sessions.map(s => ({value: s.id,
                label: `${new Date(s.events[0].at).toLocaleString(locale)} · ${s.participants.map(p => p.name).join(' / ')}`})), session?.id);
            choice.onchange = () => {viewedSession = choice.value === controller.session?.id ? null : sessions.find(s => s.id === choice.value)!;
                selectedRange = undefined; render();};
            content.append(field(document, l.session, choice));
        }
        if (!controller.editable || historical) content.append(node(document, 'p', l.readOnly));
        if (controller.pushInterrupted) content.append(node(document, 'p', l.interruptedPush));
        if (controller.signOutHistoryPending) content.append(node(document, 'p', l.signOutHistoryPending),
            button(document, l.retryHistory, () => {void run(() => controller.retrySignOutHistory());}, controller.busy || !controller.editable));
        const accounts = controller.host.accounts.list();
        accountTab.setAttribute('aria-pressed', String(tab === 'accounts')); pairTab.setAttribute('aria-pressed', String(tab === 'pair'));
        timelineTab.setAttribute('aria-pressed', String(tab === 'timeline'));
        if (tab === 'accounts') {
        content.append(node(document, 'p', l.accountHelp));
        if (controller.activePair) content.append(node(document, 'small', l.pairMemberOnly));
        content.append(button(document, l.signOutAll, () => {void run(() => confirmSignOut(document, controller, locale));},
            !accounts.some(a => !a.signOut || a.signOut.retryable)));
        const connections = node(document, 'details'); connections.open = accountsOpen;
        connections.append(node(document, 'summary', l.connections));
        connections.ontoggle = () => {if (connections.isConnected) accountsOpen = connections.open;};
        for (const account of accounts) renderAccount(account, connections);
        if (accounts.length) connections.append(divider(document));
        connections.append(node(document, 'h3', l.addHeading));
        const target = node(document, 'input'); target.type = 'url'; target.value = remote; target.placeholder = 'https://github.com/owner/repository';
        target.oninput = () => {remote = target.value;}; target.onchange = () => {void run(loadMethods);};
        const modeChoice = select(document, controller.host.accounts.modes.map(value => ({value, label: value === 'desktop' ? 'Desktop' : 'Cloudflare'})), mode);
        modeChoice.onchange = () => {mode = modeChoice.value as typeof mode; void run(loadMethods);};
        connections.append(field(document, l.remote, target), field(document, l.mode, modeChoice));
        const method = select(document, methods.map(value => ({value, label: value === 'github-app' ? l.authApp : value === 'fine-grained-pat' ? l.authPat : l.authHelper})), authMethod);
        method.onchange = () => {authMethod = method.value; render();};
        if (mode === 'desktop') connections.append(field(document, l.authMethod, method));
        const check = (label: string, value: boolean, set: (value: boolean) => void) => {
            const input = node(document, 'input'); input.type = 'checkbox'; input.checked = value; input.onchange = () => set(input.checked);
            return field(document, label, input);
        };
        if (authMethod === 'fine-grained-pat') connections.append(check(l.remember, remember, value => {remember = value;}));
        if (authMethod === 'git-credential-helper') {
            const login = node(document, 'input'); login.value = credentialLogin; login.oninput = () => {credentialLogin = login.value;};
            connections.append(field(document, l.login, login));
        }
        connections.append(check(l.allowPush, write, value => {write = value;}), check(l.reviewPermission, review, value => {review = value;}));
        addButton = button(document, l.add, () => {void run(async () => {
            const auth = authMethod === 'fine-grained-pat' ? {method: authMethod, remember} as const :
                authMethod === 'git-credential-helper' ? {method: authMethod, login: credentialLogin} as const : {method: 'github-app'} as const;
            const view = await controller.host.accounts.begin(remote, mode, write, review, auth);
            if (view.state.status === 'connected' && !controller.activePair && !controller.selectedAccount()) await controller.selectAccount(view.id);
        });}, controller.busy || !controller.host.accounts.modes.length || !authMethod);
        connections.append(addButton);
        if (mode === 'desktop' && controller.host.accounts.canRestoreDesktop) connections.append(button(document, l.restoreDesktop,
            () => {void run(async () => {const view = await controller.host.accounts.restoreDesktop!(remote, write, review);
                if (!controller.activePair && !controller.selectedAccount()) await controller.selectAccount(view.id);});}, controller.busy));
        if (!controller.host.accounts.modes.length) connections.append(node(document, 'p', l.missingAuth));
        const browserSignOut = node(document, 'a', l.browserSignOut);
        browserSignOut.href = 'https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/switching-between-accounts#removing-accounts-from-the-account-switcher';
        browserSignOut.target = '_blank'; browserSignOut.rel = 'noopener noreferrer'; connections.append(divider(document), browserSignOut);
        content.append(connections);
        return;
        }
        if (tab === 'pair') {
        const preference = select(document, [{value: 'driver', label: l.driverPriority}, {value: 'navigator', label: l.navigatorPriority}],
            session?.preferredRole ?? 'driver');
        preference.disabled = locked;
        preference.onchange = () => {if (session) void run(() => controller.setPreference(preference.value as 'driver' | 'navigator'));};
        content.append(field(document, l.preference, preference));
        if (!historical && (!session || state!.ended)) {
            const connected = accounts.filter(a => a.state.status === 'connected' && isGitHubUserId(a.state.account?.id));
            const choices = connected.map(a => ({value: a.id, label: '@' + a.state.account!.login}));
            initialDriver ||= choices[0]?.value ?? ''; initialNavigator ||= choices[1]?.value ?? '';
            const driver = select(document, choices, initialDriver), navigator = select(document, choices, initialNavigator);
            driver.onchange = () => {initialDriver = driver.value;}; navigator.onchange = () => {initialNavigator = navigator.value;};
            const people = connected.map(a => ({id: a.id, login: a.state.account!.login, githubUserId: a.state.account!.id}));
            content.append(personField(document, l.driver, driver, people), personField(document, l.navigator, navigator, people));
            content.append(node(document, 'p', l.noParticipants), button(document, l.start, () => {void run(async () => {
                const connected = accounts.filter(a => a.state.status === 'connected' && isGitHubUserId(a.state.account?.id));
                const people: Participant[] = connected.map(a => ({id: 'github-user:' + a.state.account!.id,
                    githubUserId: a.state.account!.id, login: a.state.account!.login, name: identities.get(a.id)!.name, email: identities.get(a.id)!.email}));
                for (let i = 0; i < people.length; i++) controller.bindParticipant(people[i], connected[i].id);
                const chosen = (id: string) => people[connected.findIndex(a => a.id === id)]?.id;
                await controller.start(people, chosen(initialDriver), chosen(initialNavigator), preference.value as 'driver' | 'navigator');
                accountsOpen = false;
            });}, locked || connected.length < 2 || connected.some(a => !identities.get(a.id)?.email)));
        }
        }
        if (!session) {if (tab === 'timeline') content.append(node(document, 'p', l.noSession)); return;}
        const person = (id: string) => {
            const participant = session.participants.find(p => p.id === id);
            return participant ? personView(document, participant) : node(document, 'span', id);
        };
        const totals = roleTotals(session, selectedRange ? [selectedRange] : undefined, controller.now());
        if (tab === 'pair') {
        const currentRoles = node(document, 'p');
        currentRoles.append(document.createTextNode(`${l.driver}: `), person(state!.driver),
            document.createTextNode(` / ${l.navigator}: `), person(state!.navigator)); content.append(currentRoles);
        if (!state!.ended && !historical) {
            const roleChoices = session.participants.map(p => ({value: p.id, label: `${p.name} (@${p.login})`}));
            const driverChoice = select(document, roleChoices, state!.driver);
            driverChoice.disabled = locked || state!.paused;
            driverChoice.onchange = () => {
                const id = driverChoice.value;
                void run(() => controller.swap(method, branch, {driver: id,
                    navigator: id === state!.navigator ? state!.driver : state!.navigator}));
            };
            content.append(personField(document, l.driver, driverChoice, session.participants));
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
            ({value: p.id, label: p.name}))], state!.representative && !controller.participantStopped(state!.representative) &&
                isGitHubUserId(session.participants.find(p => p.id === state!.representative)?.githubUserId) ? state!.representative : '');
        for (const option of representative.options) if (option.value &&
            !isGitHubUserId(session.participants.find(p => p.id === option.value)?.githubUserId)) option.disabled = true;
        representative.disabled = locked;
        representative.onchange = () => {if (representative.value) void run(() => controller.selectRepresentative(representative.value));};
        content.append(personField(document, l.representative, representative, session.participants));
        return;
        }
        const table = node(document, 'table'), head = node(document, 'tr');
        for (const title of [l.participants, l.driver, l.navigator]) head.append(node(document, 'th', title)); table.append(head);
        const driverMs = totals.reduce((sum, t) => sum + t.driverMs, 0), navigatorMs = totals.reduce((sum, t) => sum + t.navigatorMs, 0);
        const duration = (ms: number, all: number) => {
            const seconds = Math.floor(ms / 1000), minutes = Math.floor(seconds / 60);
            return `${minutes}:${String(seconds % 60).padStart(2, '0')} (${all ? Math.round(ms / all * 100) : 0}%)`;
        };
        for (const total of totals) {
            const row = node(document, 'tr');
            const identity = node(document, 'td'); identity.append(personView(document, total.participant)); row.append(identity);
            for (const value of [duration(total.driverMs, driverMs), duration(total.navigatorMs, navigatorMs)])
                row.append(node(document, 'td', value));
            table.append(row);
        }
        content.append(table);
        if (selectedRange) content.append(button(document, l.timeline, () => {selectedRange = undefined; render();}));
        const timeline = node(document, 'ol'); timeline.className = 'tw-pair-timeline';
        for (const event of session.events) {
            if (event.kind === 'checkpoint' || selectedRange && (event.seq < selectedRange.from || event.seq > selectedRange.to)) continue;
            const item = node(document, 'li'); item.dataset.sequence = String(event.seq);
            const time = node(document, 'time', new Date(event.at).toLocaleTimeString(locale)); time.dateTime = new Date(event.at).toISOString(); item.append(time);
            const descriptions: Record<string, string> = {start: l.start, swap: l.swap, pause: l.pause, resume: l.resume,
                end: l.end, representative: l.representative, 'clear-representative': l.representativeCleared,
                'link-account': l.identityLinked, preference: l.preference, suspend: l.interrupted};
            if (event.kind === 'commit') {
                item.append(button(document, event.oid.slice(0, 8), () => {void run(async () => {
                    if (controller.host.hasCommit && !await controller.host.hasCommit(event.oid)) {error.textContent = l.missingCommit; return;}
                    await controller.host.showCommit(event.oid);
                });}), button(document, l.back, () => {selectedRange = event.range; render();}));
            } else if (event.kind === 'note') item.append(node(document, 'span', event.text));
            else {
                item.append(node(document, 'span', descriptions[event.kind] ?? event.kind));
                if ('driver' in event) item.append(document.createTextNode(': '), person(event.driver), document.createTextNode(' / '), person(event.navigator));
                else if (event.kind === 'representative') item.append(document.createTextNode(': '), person(event.participant));
                else if (event.kind === 'link-account') item.append(document.createTextNode(': '), person(event.participant));
            }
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
    const stopAccounts = controller.host.accounts.subscribe?.(render);
    dialog.addEventListener('close', () => {unsubscribe(); stopAccounts?.(); dialog.remove(); returnFocus?.focus();}, {once: true});
    document.body.append(dialog); dialog.showModal();
    try {
        await controller.host.onOpen?.(); if (await controller.host.workspace()) await controller.open(); accountsOpen = showAccounts || !controller.session;
        const workspace = await controller.host.workspace();
        if (workspace) {history = await controller.host.store.list(workspace.id); remote = workspace.remote ?? '';}
        await loadMethods();
        if (commitOid) {
            const related = history.find(s => s.events.some(e => e.kind === 'commit' && e.oid === commitOid));
            viewedSession = related?.id === controller.session?.id ? null : related ?? null;
            const event = related?.events.find(e => e.kind === 'commit' && e.oid === commitOid);
            if (event?.kind === 'commit') selectedRange = event.range;
            else error.textContent = l.unlinked;
        }
        render(); if (addAccount) {tab = 'accounts'; render(); addButton?.focus();}
    } catch {error.textContent = l.unavailable; render();}
}

const controllers = new WeakMap<object, PairController>();
const registrations = new WeakMap<object, Set<() => void>>();
export function registerPairController(vm: object, controller: PairController) {
    controllers.set(vm, controller);
    registrations.get(vm)?.forEach(listener => listener());
    return () => {if (controllers.get(vm) === controller) {controllers.delete(vm); registrations.get(vm)?.forEach(listener => listener());}};
}
export const pairControllerFor = (vm: object) => controllers.get(vm);
function openUnavailable(document: Document, locale: string, openFolder: (() => void) | undefined, returnFocus: HTMLElement) {
    const l = labelsFor(locale), dialog = node(document, 'dialog'); dialog.className = 'tw-pair-dialog tw-pair-unavailable';
    dialog.setAttribute('aria-label', l.title);
    const close = () => {dialog.close();};
    dialog.addEventListener('close', () => {dialog.remove(); if (returnFocus.isConnected) returnFocus.focus();}, {once: true});
    const header = node(document, 'header'); header.append(node(document, 'h2', l.title), closeButton(document, l.close, close));
    dialog.append(header, node(document, 'p', l.unavailableHelp));
    const choose = openFolder ? button(document, l.openFolder, () => {close(); openFolder();}) : undefined;
    if (choose) dialog.append(choose);
    document.body.append(dialog); dialog.showModal();
    (choose ?? dialog.querySelector<HTMLButtonElement>('button'))?.focus();
}
export interface PairProgrammingControlOptions {
    /** Opens the host's project folder chooser; shown in the guidance while no Git project folder is open. */
    openFolder?: () => void;
}
export function mountPairProgrammingControls(element: HTMLElement, vm: object, locale = 'en', options: PairProgrammingControlOptions = {}) {
    const l = labelsFor(locale), document = element.ownerDocument;
    const control = button(document, l.title, () => {
        const controller = controllers.get(vm);
        if (controller) void openPairPanel(document, controller, locale);
        else openUnavailable(document, locale, options.openFolder, control);
    });
    control.className = 'tw-pair-trigger';
    control.setAttribute('aria-haspopup', 'dialog');
    const icon = node(document, 'span', '👥'); icon.className = 'tw-pair-trigger__icon'; icon.setAttribute('aria-hidden', 'true');
    const indicator = node(document, 'span'); indicator.className = 'tw-pair-trigger__driver';
    indicator.setAttribute('aria-hidden', 'true');
    const portrait = node(document, 'span'); portrait.className = 'tw-pair-trigger__portrait'; portrait.hidden = true;
    control.replaceChildren(icon, portrait, indicator);
    // Announced politely so a returning pair hears that work is paused without losing focus.
    const prompt = node(document, 'span'); prompt.className = 'tw-pair-resume'; prompt.setAttribute('aria-live', 'polite');
    const resume = button(document, '▶ ' + l.resumeNow, () => {
        const controller = controllers.get(vm);
        if (controller) void controller.command('resume').catch(() => {});
    });
    resume.className = 'tw-pair-resume__button'; resume.title = l.resumePrompt; resume.setAttribute('aria-label', l.resumePrompt);
    const dismiss = button(document, '×', () => {controllers.get(vm)?.dismissResume();});
    dismiss.className = 'tw-pair-resume__dismiss'; dismiss.title = l.dismissResume; dismiss.setAttribute('aria-label', l.dismissResume);
    element.append(control, prompt);
    let stop: (() => void) | undefined;
    const update = () => {
        const controller = controllers.get(vm), session = controller?.session;
        control.disabled = false;
        if (controller?.resumeSuggested) {
            if (!prompt.hasChildNodes()) prompt.replaceChildren(resume, dismiss);
            resume.disabled = dismiss.disabled = controller.busy;
        } else if (prompt.hasChildNodes()) prompt.replaceChildren();
        if (session && !roles(session).ended) {
            const state = roles(session), person = (id: string) => session.participants.find(p => p.id === id)?.name ?? id;
            indicator.hidden = false;
            const driver = session.participants.find(p => p.id === state.driver)!;
            const identity = String(driver.githubUserId ?? 'legacy:' + driver.id);
            if (portrait.dataset.login !== identity) {
                portrait.replaceChildren(avatar(document, driver.login, driver.githubUserId)); portrait.dataset.login = identity;
            }
            portrait.hidden = false;
            indicator.textContent = `${person(state.driver)}${state.paused ? ' ⏸' : ''}`;
            control.dataset.state = state.paused ? 'paused' : 'active';
            control.title = `${l.title} — ${l.driver}: ${person(state.driver)} / ${l.navigator}: ${person(state.navigator)}` +
                (state.paused ? ` (${l.pause})` : '');
        } else {
            indicator.hidden = true; indicator.textContent = '';
            portrait.hidden = true; portrait.replaceChildren(); delete portrait.dataset.login;
            control.dataset.state = controller ? 'idle' : 'unavailable';
            control.title = controller ? l.title : `${l.title} — ${l.unavailable}`;
        }
        control.setAttribute('aria-label', control.title);
    };
    const bind = () => {stop?.(); stop = controllers.get(vm)?.subscribe(update); update();};
    let listeners = registrations.get(vm);
    if (!listeners) registrations.set(vm, listeners = new Set());
    listeners.add(bind); bind();
    return () => {stop?.(); listeners!.delete(bind); control.remove(); prompt.remove();};
}

/** The header avatar and Git connection actions share this controller and its account pool. */
export function openPairAccounts(vm: object, locale = 'en') {
    const controller = controllers.get(vm);
    if (controller) void openPairPanel(controllerDocument.get(vm) ?? globalThis.document, controller, locale, undefined, true);
}
const controllerDocument = new WeakMap<object, Document>();
export function mountPairAccountControls(element: HTMLElement, vm: object, locale = 'en') {
    const document = element.ownerDocument, l = labelsFor(locale);
    controllerDocument.set(vm, document); element.classList.add('tw-pair-account-slot');
    const trigger = button(document, l.accountMenu, () => {if (menu.hidden) open(); else close();});
    trigger.className = 'tw-pair-account-trigger'; trigger.setAttribute('aria-haspopup', 'menu'); trigger.setAttribute('aria-expanded', 'false');
    const menu = node(document, 'div'); menu.className = 'tw-pair-account-menu'; menu.role = 'menu'; menu.hidden = true;
    menu.setAttribute('aria-label', l.accountMenu);
    element.append(trigger); document.body.append(menu);
    let stop: (() => void) | undefined, stopAccounts: (() => void) | undefined, error = '', opening = false;
    const close = (focus = false) => {menu.hidden = true; trigger.setAttribute('aria-expanded', 'false'); if (focus) trigger.focus();};
    const show = (accounts: boolean, add = false) => {
        const controller = controllers.get(vm); close();
        if (controller) void openPairPanel(document, controller, locale, undefined, accounts, add, trigger);
    };
    const run = async (action: () => Promise<unknown>) => {
        error = '';
        try {await action(); close(true);} catch {error = l.failed; render();}
    };
    const render = () => {
        const controller = controllers.get(vm), selected = controller?.selectedAccount();
        trigger.disabled = !controller;
        trigger.replaceChildren(selected?.state.account ? avatar(document, selected.state.account.login, selected.state.account.id) : node(document, 'span', '👤'));
        trigger.title = `${l.accountMenu} — ${selected?.state.account ? l.inUse + ': @' + selected.state.account.login : l.noAccount}`;
        trigger.setAttribute('aria-label', trigger.title);
        menu.replaceChildren();
        const add = (label: string, action: () => void, disabled = false) => {
            const item = button(document, label, action, disabled); item.role = 'menuitem'; menu.append(item); return item;
        };
        menu.append(node(document, 'strong', l.commitAccount));
        if (error) {const message = node(document, 'p', error); message.role = 'alert'; menu.append(message);}
        const connected = controller?.host.accounts.list().filter(account => account.state.status === 'connected' && account.state.account) ?? [];
        for (const account of connected) {
            const item = add('', () => {void run(() => controller!.selectAccount(account.id));}, controller!.busy || !controller!.editable || !controller!.canSelectAccount(account));
            item.append(personView(document, account.state.account!)); item.role = 'menuitemradio';
            item.setAttribute('aria-checked', String(selected?.id === account.id));
            if (selected?.id === account.id) item.append(document.createTextNode(' ✓'));
            item.setAttribute('aria-label', l.chooseAccount + ' @' + account.state.account!.login);
        }
        if (connected.length) menu.append(divider(document));
        add(l.add, () => show(true, true));
        menu.append(divider(document));
        add(l.manageAccounts, () => show(true));
        add(l.title, () => show(false));
        menu.append(divider(document));
        for (const account of connected) add('@' + account.state.account!.login + ' — ' + l.disconnect, () => {
            close(); void confirmSignOut(document, controller!, locale, account.id).finally(() => trigger.focus());
        }, controller!.signingOut.has(account.id));
        add(l.signOutAll, () => {close(); if (controller) void confirmSignOut(document, controller, locale).finally(() => trigger.focus());},
            !controller?.host.accounts.list().some(a => !a.signOut || a.signOut.retryable));
    };
    const open = async () => {
        if (opening) return; opening = true;
        try {await controllers.get(vm)?.host.onOpen?.();} catch {error = l.unavailable;} finally {opening = false;}
        if (!trigger.isConnected || !controllers.has(vm)) return;
        render(); const rect = trigger.getBoundingClientRect();
        menu.style.top = `${rect.bottom + 4}px`;
        menu.style.right = `${Math.max(8, document.documentElement.clientWidth - rect.right)}px`;
        menu.hidden = false; trigger.setAttribute('aria-expanded', 'true'); menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    };
    const keydown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {event.preventDefault(); event.stopPropagation(); close(true); return;}
        if (event.key === 'Tab') {close(); return;}
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const items = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')], index = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
        items[next]?.focus();
    };
    menu.addEventListener('keydown', keydown);
    trigger.onkeydown = event => {if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {event.preventDefault(); void open();}};
    const outside = (event: PointerEvent) => {if (!menu.contains(event.target as Node) && !trigger.contains(event.target as Node)) close();};
    const resize = () => close();
    document.addEventListener('pointerdown', outside); document.defaultView?.addEventListener('resize', resize);
    const bind = () => {
        stop?.(); stopAccounts?.(); const controller = controllers.get(vm);
        stop = controller?.subscribe(render); stopAccounts = controller?.host.accounts.subscribe?.(render); close(); render();
    };
    let listeners = registrations.get(vm);
    if (!listeners) registrations.set(vm, listeners = new Set());
    listeners.add(bind); bind();
    return () => {
        stop?.(); stopAccounts?.(); listeners!.delete(bind); menu.remove(); trigger.remove(); element.classList.remove('tw-pair-account-slot');
        document.removeEventListener('pointerdown', outside); document.defaultView?.removeEventListener('resize', resize);
        if (controllerDocument.get(vm) === document) controllerDocument.delete(vm);
    };
}
