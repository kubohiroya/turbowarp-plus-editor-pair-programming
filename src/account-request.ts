// SPDX-License-Identifier: MPL-2.0
import type {AccountConnections} from './controller.js';

export type Mode = 'desktop' | 'cloudflare';
export type Auth = {method: 'github-app'} | {method: 'fine-grained-pat'; remember: boolean} |
    {method: 'git-credential-helper'; login: string};
export interface Access {
    write?: boolean;
    review?: boolean;
    issues?: boolean;
}
export interface AccountRequest extends Access {
    mode?: Mode;
    auth?: Auth;
    restore?: boolean;
}

/** Only legacy account pools need the positional adapter. */
export function requestAccount(accounts: AccountConnections, remote: string, request: AccountRequest) {
    if (accounts.beginWithAccess) return accounts.beginWithAccess(remote, request);
    const {mode, write = false, review = false, issues = false, auth} = request;
    if (request.restore) {
        if (!accounts.restoreDesktop) throw new Error('GIT_UNAVAILABLE');
        return accounts.restoreDesktop(remote, write, review, issues);
    }
    return accounts.begin(remote, mode, write, review, auth, false, issues);
}
