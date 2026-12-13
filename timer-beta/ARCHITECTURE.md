# Beta architecture

The beta is a static application at `/timer-beta/`. Its entry is still `index.html` and `js/app.js`. Vite serves TypeScript, Svelte 5 and the existing browser modules together. This keeps hardware, timing, statistics, database recovery and vendor algorithms on the same implementations as the regular application where they were previously shared by design.

## Dependencies and lifetimes

| Owner | Responsibility |
| --- | --- |
| `src/domain` | Puzzle types and inference, trainer identities, selection validation, solve read models, settings scopes. No browser, component or application dependencies. |
| `src/features/trainers` | Saved selection factory, catalogue loading and generator selection, stats reads, dialog lifecycle, Svelte views and diagram rendering. |
| `src/infrastructure` | csTimer masks, metadata fingerprints and validation of replies to the classic worker. |
| `src/app/updates.ts` | Beta service worker registration and build comparison. |
| `js/app.js` | Existing startup, history, timer UI, solve details, settings, session and battle coordination. Wires the trainer ports in `initTrainerCasesModal`. |
| `js/scramble.js` | Worker pools, scramble history, queue persistence, retry and foreground request revisions. |
| `js/session.js`, `js/db.js`, `js/storage*.js` | Session mutation, pending writes, IndexedDB chunk storage, recovery, imports and exports. |

Strict TypeScript applies to migrated files and Playwright. Existing JS is allowed and unchecked. TypeScript extensions are explicit so Node 24 can also import the pure modules in the legacy tests. ESLint restricts static imports into the domain and feature dependencies on orchestration or storage singletons. Use Playwright to exercise the JS composition boundary in the built app.

A feature owns one lifecycle per instance. Pass functions for the operations it needs, expose intent through its public API and keep state local. Avoid shared mutable exports. Framework-independent code can use existing algorithms directly. Keep DOM and Svelte out of timing and persistence.

## Trainer reference implementation

1. `domain/trainers.ts` owns trainer configuration. `domain/scrambles.ts` derives menu metadata, puzzle relationships and input validation. OLL uses internal type `ll`. Menu order, backup codes and csTimer filter order are independent.
2. `features/trainers/selection.ts` reads and validates saved IDs through injected functions. Its owner is the scramble module. Save precedes publishing the new selection. The owner invalidates foreground requests, empties the affected queue and schedules a refill. Background fills compare selection revisions after awaits. Restored queues filter stale cases before first display. An explicit retry can still replay a deselected case.
3. `catalogue.ts` loads existing OLL/PLL generators and worker catalogue objects lazily. IDs for synchronous queue validation come from small definitions and generated csTimer rows. The raw rows load eagerly. Run `node scripts/generate-cstimer-trainer-cases.mjs` only when intentionally refreshing the vendored data. Test all cases and mappings. Case draws are uniform. AUF and algorithm variation remain in the original engines.
4. `dialog.ts` loads the renderer and catalogue together. A superseding open or disposal invalidates older completions. A timer and overlay guard runs again before mounting. Each open creates one draft. Family and scope preferences live for the page lifetime. Family actions change only visible entries. A failed local write leaves the draft open. If the session switch fails after selection persistence, the dialog reports the partial success and allows retry.
5. `Dialog.svelte` owns navigation, draft, confirmation and keyboard handling. `Cases.svelte` owns the grid. Direct entry into Stats skips building the case grid. `preview.ts` defers distant ZBLL SVGs, keeps all controls keyboard accessible and releases observers on unmount. `diagram.ts` caches geometry, setup simulation and paths. These components reuse the global CSS and theme variables.
6. `Stats.svelte` and `statistics.ts` read either one session or the filtered all-session snapshot after pending writes. Scope changes and teardown invalidate results by abort signal. Already issued IndexedDB reads may finish. Family filtering reuses the loaded groups. DNF counts toward attempts only. Selecting a time resolves the original solve by session and ID before handing it to the shared modal. Return restores scope and case, then scrolls the card into view before focusing it. The shell and trainer share one Back interception marker.
7. The view resolves its inactive styles before opening. During exit, `.active` keeps the timer input guard in force while `.is-closing` restores the inactive CSS and `inert` disables the controls. Pending reads are cancelled immediately. The controller releases the view after the overlay and box animations settle, or immediately on replacement. Only the current close may restore focus. With animations disabled there is no timed wait.
8. Compact layouts give the tabs the full row. A visible family filter creates the second column. Check the relationship to the active panel whenever changing the DOM or modal CSS.

| Trainer | Type | Backup code | Cases | Default |
| --- | --- | --- | --- | --- |
| OLL | ll | 0 | 57 | 57 |
| PLL | pll | 1 | 21 | 21 |
| CMLL | cmll | 2 | 42 | 42 |
| ZBLL | zbll | 3 | 493 | 472 |

ZBLL opens on All families, including its 21 unselected PLL cases. For a new trainer, define the registry entry, catalogue loader and generation strategy, place the subset in menu order, and update any required classic worker configuration. Append a unique backup code. Test generation, IDs, filter mapping, menus, queues and native and csTimer recovery.

## Data and failure handling

Keep IndexedDB `UkraTimerDB` version 2 and `cubetimer_` keys compatible with regular and installed beta clients. Preserve canonical chunks, storage revisions, queued writes and recovery copies. Existing storage modules own transactions. Do not hydrate unrelated sessions for a feature. Check session identity and operation ownership after persistence. Use the existing export hooks, solve queue and settings queue.

Untrusted data enters through JSON, local storage, IndexedDB and worker events. Validate the fields consumed by each migrated feature. Keep original records for edits. Unknown metadata can survive storage without becoming a selectable case. OLL numbers in older solves normalize to strings. Native selection imports filter unknown IDs. csTimer masks exclude unsupported slots and share one selection per trainer. A valid active mask wins. Inactive masks must agree before replacing the fallback. Ignore legacy placeholder masks. Signed solve metadata follows unique fingerprints after reordering. Ambiguous matches are left unassigned.

### Session operations (Phase 2A.1)

- The active ID, settings context, displayed selection and solve destination describe the committed session. A pending selection owns a unique request, even on a return to the same ID. Only Alt navigation counts from the requested target. A newer valid selection, reselecting the displayed session or the start of timing, inspection or manual entry cancels pending selection. Stale reads and errors cannot publish. Activation waits for solve writes and hydrates just the target, retaining failed edits, deletions and unsaved solves. A successful retry invalidates older reads. A missing target or a failed active-ID write leaves the previous selection in place.
- Only one create, delete or recovery can change the list at once. Conflicting list operations fail busy. Selection can supersede auto-selection of a new session. During deletion and recovery the affected records are reserved and the application prevents new solves and competing switches. Creation and recovery already have the complete new solve list. Publish it only after the write succeeds.
- Rename and puzzle writes run in order per session. Update only the intended metadata fields against the current stored record. The settings queue still owns immediate scoped settings, reconciliation and retry. A cancelled puzzle retry compensates its own write before the next change.
- Pin the source solve count and revision when deletion starts, before preparing a replacement. The count includes optimistic edits. Advance the expected revision only for consecutive local writes already pending. Keep these expectations even when a retry leaves the active solve list marked as diverged or the source is unloaded. An already diverged inactive detail cache with no pending writes uses a single initial snapshot of stored IDs and revision.
- Hydrate the replacement and check both sessions' presence, solve counts and revisions in the delete transaction. A mismatch rejects with `SESSION_CHANGED`. Regular-client edits that preserve both count and revision remain undetectable. When deleting the last session, create the empty default in the same IndexedDB transaction as removing the old metadata and solves. Only after commit remove the old session, install the replacement and notify consumers. Emit one `sessionChanged` for a committed selection and one `sessionDeleted` with the removed solve IDs per deletion. A failed write emits no success event. A view exception after commit raises `sessionRefreshFailed`.
- Activation, rename, puzzle changes and deletion return booleans. False means no change (including missing, cancelled or superseded). Missing stored sessions also raise `sessionMissing`. Creation returns the durable session even when another selection won. Recovery returns a count. Storage exceptions reject current operations. IndexedDB and localStorage cannot commit atomically. After a durable list change or startup, keep the valid active session on preference failure, expose Retry save and block update reload until saved. Do not retry an already committed deletion. Exports and update checks wait for session work as well as existing persistence queues.

## Static build and updates

Run `npm ci`, `npx playwright install chromium`, then `npm run verify` in this directory. Use `npm run preview` for the built site. Development runs on a separate port, omits the build marker and retires a stale beta registration when it checks for updates. Keep preview and dev origins separate.

Vite hashes modules, dynamic imports, CSS, icons and fonts. The early worker and later pools use the same URL. `scripts/offline.mjs` copies the classic worker and vendored scripts byte-for-byte to a directory hashed as a unit. Relative `importScripts` remains valid. The manifest keeps its URL, scope and relative icons. The plugin hashes output and the worker template, embeds the ID in HTML and emits a complete precache list in `dist/sw.js`.

[Pages staging and rollout](../DEPLOYMENT.md) assemble the complete site from an explicit regular-file list and the contents of `dist/` at `/timer-beta/`. CI serves that artifact over loopback HTTP before packaging it. No runtime server is required. GitHub Pages replaces the full site without retaining old hashes or providing control over cache headers. Verify HTTPS, module MIME types, trailing-slash indexes and installed clients at rollout. Never merge build-dependent sources into a branch still published directly.

Installation checks the precached shell ID before activation. Navigation uses the installed shell until an update activates. An offline beta tab reuses its existing registration so a legacy script URL can migrate on the next online load. A waiting worker reports its embedded ID even when registered at a legacy URL. Same-build activation is silent. Other builds use the existing update notice. Reload checks timer state and both persistence queues before and after activation. Old beta caches are retained for multiple windows. Never purge unrelated regular, legacy or user-upload caches.
