// SPDX-License-Identifier: MPL-2.0
import type {createGitAccountConnections, GitProxySession} from '@kubohiroya/turbowarp-plus-editor-auth';
import type {AccountConnections, ProxySession} from '../dist/controller.js';

type Check<T extends true> = T;
type Host = ReturnType<typeof createGitAccountConnections>;
type AcceptHost = Check<Host extends AccountConnections ? true : false>;
type AcceptSession = Check<GitProxySession extends ProxySession ? true : false>;
