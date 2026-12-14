# TurboWarp Plus Editor Pair Programming

English | [日本語](README.ja.md)

An independent MPL-2.0 package for pairs who share the same PC and the same screen. It handles role switching, the representative, joint commits and retrospectives.
Tracking issue: [Editor #883](https://github.com/kubohiroya/turbowarp-plus-editor/issues/883). It is an independent package that supports role switching, joint commits, multiple GitHub accounts and retrospectives.

## Usage

1. Open a Git-managed project folder and press the 👥 button in the top bar, which follows "🐞 Debug → 🎥 Record → 👥 Pair programming". If you press it before opening a folder, it shows usage guidance and, when the host supplies it, "Open project folder" (the optional `openFolder` of `mountPairProgrammingControls`).
2. Each participant completes GitHub authentication and confirms the name and email to put on commits. A private (no-reply) email can also be specified.
   An account is added as a view-only connection. Only the representative who will push chooses "Connect for push". Reconnecting the same account keeps the participant's ID and does not disconnect the other participants' authentication.
3. Choose the first driver and navigator and start. After the start, the current driver's name is shown next to the 👥 button and updated on each switch. During a break, ⏸ is added. Long names are shortened, and the tooltip and screen reader text include the full names of the driver and the navigator.
4. With "Switch roles" you can choose to continue with the changes as they are, to record and then switch, or to record and switch to an existing branch.
5. For the representative candidates you can set whether driver time or navigator time takes priority. Time on each role and its share are counted excluding breaks. On a tie, the previous representative among the candidates is preferred, and if that cannot decide it, you choose. A confirmed representative is never changed automatically as time passes.
6. In the commit confirmation, check the work interval covered, the participants of both roles, the representative and the actual commit message. If you commit only part and earlier work remains, you can move back the start of the related work interval.
7. The representative can also be changed right before pushing. The change applies to later operations and does not rewrite commits already created. A push in progress keeps the account fixed at the time it was confirmed.

The Git author and committer are the representative, and the Drivers/Navigators lines in the message record the names of everyone who held each role in the covered interval. Participants other than the author get a Co-authored-by trailer. This is not a mechanism that infers the author of each edited line or block.

User names are shown with the GitHub public profile image. The same display is used for the driver in the top bar, connected participants, the current selection in a select field, collaborators, time on each role and the switch history. Images are loaded anonymously from GitHub's image host, and no authentication token, cookie or referrer is sent. If the request fails, the initial of the login name is shown and the name and operations are kept. Image data is not stored in the timeline or in commits.

## Shared entry for accounts and pair programming

The avatar at the upper right shows the account that will be used for creating commits and pushing from now on. Clicking it opens the choice of the "Account used for commits", adding an account, "Manage accounts", "Pair programming" and signing out individually or everyone. During pair work, the selected account becomes the representative of that pair. The word "representative" is used only on the pair work screens and confirmations, and is not shown in ordinary development without pair work. When nothing is selected, or after signing out, a generic person icon is shown. The Git panel's connection settings also lead to the same "Accounts / pair programming" screen.

In "Accounts" you connect by specifying the GitHub repository URL, the connection method, the authentication method and the push and review permissions, and enter the commit name and the email that the person has confirmed. It can also be used by one person, and choosing a representative does not require starting pair work. Even for single use, the actor is fixed while sending, and after signing out it never falls back automatically to another account or to the earlier Git author. The name, email and selection state are kept in memory and used after reconnecting and reconfirming.

The representatives you can choose during pair work are the participants of that work. If an account other than the participants is added, only the connection is kept and the representative does not change. After pair work ends, the representative is confirmed only when the commit to send includes recorded pair work, and a commit made by one person alone is sent with the selected account. Switching the selection does not change the driver, the navigator or existing commits. The 👥 button keeps showing the driver and opens role switching and the retrospective. The screen is divided into three panels: "Accounts", "Pair programming" and "Timeline". "Pair programming" operates roles, breaks and the representative, and "Timeline" handles time on each role, the switch history, retrospective notes and export. "Related work interval" in the commit history opens "Timeline".

This package owns the UI. The Editor handles the mount wiring, and Workbench handles the connection to Git. The upper-right placement is made with minimal wiring that calls an optional `renderAccountControls` port from the existing menu bar of the Scratch GUI, and a standalone GUI without that port keeps the previous display. For a published Editor, the supporting GUI revision and the version of this package are pinned.

## Timeline and storage

The relationships among start, switch, break, resume, end, notes, representative and commits are stored in IndexedDB. Past sessions can be selected for viewing and exported as JSON. Because the export contains names and confirmed emails, the user chooses where it goes. Credentials are not part of what is stored.

Events record the ID of the same work place, the session ID, the order, the time, and the branch and HEAD. A commit refers explicitly to a work interval, and the role is never inferred from the Git author time. Aggregation over multiple commits and sessions does not count the same interval twice. A commit that can no longer be referenced, for example after history is rewritten, is shown with its original record kept.

Past sessions are loaded from an index for each work place. Broken records and records written by a newer version are left out of the list and kept without being deleted or overwritten. Even if one cannot be read, the other records and the work place operations can continue.

When the page is hidden, a break is recorded. Returning to the screen does not resume automatically, and "Resume" is shown next to the 👥 button. Pressing it records the resume, and "×" keeps the break going. It is not shown for a break the user chose. After an abnormal exit it is restored in the break state (again showing "Resume"), and unobserved time after the last event that could be recorded is not added to time on a role. In an environment with Web Locks, role changes are restricted when the same project is opened in another tab. Saving detects conflicts by comparing versions and never overwrites existing records.

## Connection boundaries

- This package: model, UI, wording, aggregation, storage and control of collaboration.
- editor-auth / Desktop / BFF: per-account credentials and per-repository permissions. What is passed to the renderer is a short-lived session of the existing method.
- editor-git: Git read and write, specifying the identity on commits, push handling and diff display.
- editor-workbench: connecting project saving, Git and this package, and managing their lifetimes.
- Editor: pinning the package and attaching it to the existing GUI port. There is no change to the Scratch GUI.

Desktop's pair authentication is kept in memory only and does not share the existing credential store for the single account. The web needs a configured BFF and Git proxy. The target is ordinary Git push with pair accounts, and credentials are not reused for the existing dedicated authorization for creating PRs or for publishing services. Personal worktrees, remote simultaneous editing and snapshots of the whole project are out of scope for the first version.

## Embedding (API for hosts)

The following can be imported from the package root. Load the styles with `@kubohiroya/turbowarp-plus-editor-pair-programming/styles.css`.

- `createPairProgrammingIntegration(options)`: receives the project folder's Git operations from the host and returns `{controller, restore, collaboration, dispose}`. It returns `undefined` where IndexedDB is unavailable. `options` are `vm`, `document`, `locale`, `accounts` (`AccountConnections`) and the host-supplied `getRepository`, `inspect`, `outgoing`, `hasCommit`, `showCommit`, `commitForHandoff`, `switchBranch` and `getSession`. The host calls `prepareCommit`, `committed`, `runPush` and `showCommitWork` of `collaboration` from its commit and push handling. `dispose()` cleans up the recorded breaks, locks and authentication connections.
- `mountPairProgrammingControls(element, vm, locale, {openFolder})`: draws the 👥 button, the driver name and the "Resume" display after a break into `element`. The returned function detaches it.
- `mountPairAccountControls(element, vm, locale)`: draws the avatar at the upper right and the account menu. `openPairAccounts(vm, locale)` opens "Accounts" directly.
- `createPairConnectionSettings(base, getController, accounts, openAccounts)`: connects the host's Git connection settings to the one account list shared by pair programming and the avatar menu.
- `registerPairController(vm, controller)` / `pairControllerFor(vm)`: register and look up the controller for a project (VM).

## Identity matching

For operations against GitHub, the immutable user ID confirmed by the authentication host is matched against the participant's `githubUserId`. A new participant ID is `github-user:<user ID>`, and the login name is used for display and for the snapshot in the commit record. A rename under the same ID is accepted, and replacing it with a different ID is rejected even under the same login name. The profile image is also loaded from the URL by user ID.

Old timelines are loaded without being deleted. For a participant without an ID, no other person's image or authentication is linked automatically from the login name, and the initial is shown. When the person confirms the connected GitHub account and ID against a saved participant with "Verify saved participants", it is recorded in a `link-account` event. The participant ID, name, past commits and role records are kept. A verified participant cannot be reassigned to a different GitHub ID.

Aggregation over multiple sessions groups the same person by confirmed ID. An unconfirmed old participant is never counted as the same person by login name alone. When an old host does not return the user ID, no sending connection for pair work is issued and re-authentication on a supporting host is suggested.

When Desktop's pair connection adds write or review permission, the account and repository ID confirmed by the main process and the operation are passed to a native confirmation screen. No write connection is issued from a host without a confirmation feature, from a refusal, or from an approval that arrives late after signing out. Confirmation with the real native screen and real accounts is done separately before distribution.

## Sign-out

From "GitHub account" you can confirm and run a sign-out of one participant or of everyone. It can be done while sending, and it immediately forbids new operations and reuse of the connection. On Desktop, the upstream request in question is aborted and other participants' connections are kept. A push that GitHub has already accepted cannot be undone, so after signing out during a send, check the result before retrying.

If the signed-out participant is the representative, the representative is cleared and `clear-representative` is recorded in the timeline. If an in-progress Git operation conflicts with saving the record, it is saved after that operation ends. Even if saving fails, the connection is not revived; saving can be retried with the representative still forbidden to use. Projects, existing joint commits and the history of participants and roles are not deleted.

The display distinguishes stopping use in the editor, revoking the proxy session and revoking the GitHub token. A successful disconnect on a legacy host is not treated as proof that the GitHub token was revoked. When the GitHub side is unconfirmed, a link to the official app authorization page that names the account is shown. The person checks the account and the app on GitHub and revokes the authorization. This also affects this app's connections for the same account on other devices. Ending the browser's GitHub sign-in state is a separate operation.

Results are stored, when available, in `localStorage` under `tw-plus-pair-signouts-v1`, up to 100 entries. Only the connection identifier, public login name, time, method and confirmation status are stored. Login tickets, Bearers, GitHub tokens, emails and image data are not stored. The credentials needed to retry a revocation are kept in memory only, and the retry is possible on the same screen. If an unconfirmed record remains after a restart, the GitHub-side authorization check is suggested without reconnecting automatically. It is also stated explicitly when the state cannot be saved on the device.

## Verification

Run `npm ci` and `npm test` with Node.js 26. `npm run test:browser` starts Playwright Chromium headless and verifies role switching, joint commit confirmation, taking over the representative, and IndexedDB saving and reloading. No real push to GitHub is made. Feature tests live in this package, and the tests for Git, authentication and IPC live in the packages that own them.

Manual checks with real GitHub multi-account authentication and permissions are done separately. An Editor candidate that pins a local tarball is not published as an official distribution. The restriction that the existing distribution check rejects local tarballs is kept.

## Rollback

Revert the Editor attachment and the dependency pin to the state before introduction. Projects, created Git history and the IndexedDB timeline are not deleted. Events that an older version cannot read are kept too. If switching the branch fails after a commit that could already be made, that commit stays in the history and the roles are kept so you can confirm again.
