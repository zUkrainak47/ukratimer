# UkraTimer migration handoff

## Phase 2B current work

The accepted starting point is `b6b7036`. Session integration and startup stabilization through Phase 2A.2b.1 were independently accepted, merged and deployed through PR #6. See the [Phase 2B plan](PHASE_2B.md) for the assessment, sequencing decisions and acceptance criteria. This section tracks current progress.

Release A groups the three independently accepted checkpoints on `codex/application-composition`. Acceptance here records the local decision. Check GitHub Actions and the live build for deployment status. Later release groups remain provisional.

| Release | Checkpoint | Ownership transfer from the shell | Regression focus |
| --- | --- | --- | --- |
| A | 2B.1 accepted locally at `fb49a0f` | Shared coordination to `src/app/menus.ts`, native adapters to `src/infrastructure/customSelect.ts`, puzzle presentation and selection to `src/features/scramble` | `puzzleSelection.test.ts`, `menus.spec.ts`, `session.spec.ts`, `interactions.spec.ts` |
| A | 2B.2a accepted locally at `8783097` | Foreground acquisition, interruption, recovery, generation Retry and solve-detail retry to `src/features/scramble` | `foreground.test.ts`, `interactions.spec.ts`, `menus.spec.ts`, `scramble-request-race.test.mjs`, `solve-retry.test.mjs` |
| A | 2B.2b accepted locally | Timer transitions and running snapshot to `src/app/timerInteractions.ts`, input guards, menu inertness and dialog suspension to `src/app/timerGuards.ts` | `timerInteractions.test.ts`, `timerGuards.test.ts`, interaction, session and menu browser suites |
| B | 2B.3 | History markers and shared overlay coordination | Back and stacked overlays in application, session and trainer suites |
| B | 2B.4 | Dialog lifetime, focus return and trainer integration | Trainer and solve-detail navigation, retry and tooltip tests |
| C | 2B.5 | Application keyboard routing and shortcut dismissal | Session, interaction and trainer keyboard tests |
| C | 2B.6 | Entry, startup, remaining construction, subscriptions and document teardown | Startup, application and update suites, full combined-site gate |

**2B.1 is accepted locally on `codex/application-composition`.** Independent assessment passed 31 targeted Chromium tests and separate comparisons with `b6b7036` using delayed IndexedDB completion and worker requests. Manual checks passed on desktop and in a simulated mobile layout. Physical iPhone Safari and installed Home Screen testing remain outstanding.

The [dropdown contract](ARCHITECTURE.md#dropdowns-and-puzzle-selection-phase-2b1) replaces the controller registry, native bindings, dismissal listeners, puzzle rendering, geometry and deferred menu handling in `js/app.js`. Six VM focus tests moved to built Chromium with real pointer and scroll assertions. Delayed IndexedDB delivery exposed stale reopening after dismissal or session selection and an obsolete subset after reopening the same root. The menu revision guards presentation while valid puzzle changes still load a scramble.

**2B.2a is accepted locally at `8783097` on `codex/application-composition`.** Independent assessment and manual acceptance are complete. An isolated build passed 22 targeted Node tests, 17 foreground Vitest cases and 60 Chromium tests, including a separate rerun after a trace storage conflict. Five additional browser checks verified history navigation and solve replay under late worker replies, and persistence or compensation after delayed IndexedDB completion. A comparison with `fb49a0f` confirmed the typing focus fix with real worker replies.

The [foreground contract](ARCHITECTURE.md#foreground-scrambles-phase-2b2a) transfers the request revision, pending purpose, delayed loading, stale completion checks, interruption record and recovery from `js/app.js` to `foreground.ts`. One acquisition path serves draws and explicit Next. `foregroundView.ts` owns the temporary message and Retry listener. `solveRetry.ts` checks foreground and modal ownership through real queued session puzzle persistence. The engine retains its separate history revision, worker pools and queues.

The archived `fb49a0f` build reclaimed the hidden input after Escape, Rename, Search, supersession and failed Next. Typing `12` after the transfer put the digits in the timer instead of Rename or Search. Enter already retains focus, so the candidate removes deferred refocusing. All seven controlled typing scenarios passed in built Chromium, including ordinary entry and inspection. The controlled worker suite also checks cached and final pagehide and repeated mobile cancellation during a puzzle draw. Final teardown suppresses late generation while a delayed durable puzzle change survives reload. Ordinary menu dismissal and replacement still allow the required draw.

**2B.2a verification.** Node 24.15.0 passed 29 regular tests and the default `npm run verify` gate with zero TypeScript/Svelte diagnostics, ESLint, Prettier, 186 beta Node tests, 88 Vitest cases, the static build and 135 Playwright tests. The seven solve-retry VM cases now call the typed API with the real manager and history, plus one metadata case. Added 17 Vitest cases and nine built browser tests. Earlier parallel runs had intermittent update and FTO timeouts. A mobile test also crossed the hold threshold between driver calls. It now sends the press and release in one browser task and checks both states. The corrected suite passed with one and three workers.

An existing preview remained on IPv6 port 4173. Verification used a separate copy with matching sources, dependencies, Git inventory and IPv4 loopback. The combined site passed validation of 169 files, four site tests and offline smoke. Chromium emulation and synthetic hardware and battle checks leave physical Safari, installed iPhone, hardware and live battle acceptance outstanding.

**2B.2b is accepted locally, including the short landscape dismissal correction.** Independent assessment covered 30 typed tests, 78 browser regressions, repeated hardware events, delayed startup and simulated battle uploads. Manual testing identified the puzzle list jump and confirmed the correction. Independent follow-up passed 14 targeted browser tests and verified stable scroll position and no downward jump at all four sizes below. The [interaction contract](ARCHITECTURE.md#timer-interaction-coordination-phase-2b2b) retires `initInteractionGuards`, `takeTimerInput`, the menu and suspended-dialog collections, running snapshot and transition classification from `js/app.js`. The typed owners control the four capture listeners and three timer subscriptions. The engine still owns timing, the policy owns live eligibility and foreground owns recovery.

The shell still supplies session and puzzle operations, displayed scramble reads, presentation, hardware packet handling, solve commitment and battle integration. Keep history and ordinary Rename marker cleanup for 2B.3, dialog focus and trainer handoff for 2B.4, shortcut routing for 2B.5 and document composition for 2B.6. Starting before the first scramble can still record empty text.

New tests cover transition order and duplicate states, manual Previous and trainer metadata, cancellation during a puzzle write, dynamic control protection, camera placement, intermediate menu fades, typing inspection, early multiphase DNF and final disposal. On `8783097` and the candidate, repeated synthetic Stackmat and Bluetooth preparation and stop packets recorded nothing before the real run. Each real run recorded one solve and preserved Rename contents and history. Tab prevented focus movement while reaching the engine as a stop key.

**2B.2b puzzle dismissal correction.** In mobile Chromium, a timer touch or trigger tap expanded the scrolled list during dismissal. The bottom edge dropped 53 px at 568×320 and 667×375, 47 px at 844×390 and 0 px at 390×844. Scroll offset fell by the same amounts. Keeping the measured maximum height through the fade eliminated both shifts at all four sizes and preserved the 4 px upward transform. Two [built regressions](e2e/menus.spec.ts) check mid-fade geometry and hit testing, touch preparation through ready and reopening with the subset after rotating from 568×320 to 390×844.

**2B.2b verification.** Node 24.15.0 passed 29 regular tests and the full `npm run verify` gate with zero TypeScript/Svelte diagnostics, ESLint, Prettier, 186 beta Node tests, 99 Vitest cases, the static build and 152 Playwright tests with three workers. Added 11 typed and 17 browser cases. No extraction tests needed replacement. Both new dismissal cases caught the 243 to 296 px expansion on the uncorrected build. All 60 built menu and interaction tests passed on the correction, including the Space fades. The existing Vite chunk-size warning remains. An isolated copy matched tracked and untracked inputs and used IPv4 loopback alongside the existing IPv6 preview. Combined-site validation passed for 169 files, four tests and offline smoke.

Separate Chromium checks covered all eight planned viewport/input combinations across default and OLED. Both builds suppressed ghost clicks, allowed graph hover, expired a delayed trainer open and retained the known marker after ordinary Rename cancellation. Final pagehide during startup prevented late input wiring. A temporary battle fixture changed the visible scramble on running entry. Commitment kept the original PLL context, requested history release before upload and left a later Settings marker intact on completion. Physical Safari, installed Home Screen behavior, real hardware and live battle remain unverified.

| Newline counts | Accepted `b6b7036` | Accepted local `fb49a0f` | 2B.1 change | Accepted local `8783097` | 2B.2a change | Accepted local 2B.2b | 2B.2b change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `js/app.js` | 18,338 | 17,697 | −641 | 17,545 | −152 | 17,462 | −83 |
| Handwritten runtime JavaScript | 41,938 | 41,297 | −641 | 41,145 | −152 | 41,062 | −83 |

See the [historical baseline and reproducible commands](PHASE_2B.md#measuring-retirement). Count newlines as in `wc -l` in beta runtime `.js` and `.mjs` under `js/` and `src/`, plus `sw.js`. Use tracked Git blobs for historical counts and working files including untracked additions for a candidate. Exclude tests, configuration, tooling, build output, `js/scramblers/cstimer-*.js`, `cstimer-trainer-cases.js`, `oll-cases.js`, `pll-cases.js`, `crypto-aes128.js`, `cube-display.js` and `subset-scramblers.js`. Include the handwritten worker, stats, storage and hardware adapters.

## Phase 1 delivered

Baseline was clean at `6cd40d4`. Work is confined to the beta. The regular site, battle server and authentication worker remain unchanged.

- Node 24, npm lockfile, Vite static build, strict TypeScript and Svelte 5, ESLint, Prettier, Vitest and Playwright. [AGENTS.md](AGENTS.md) has the commands. [ARCHITECTURE.md](ARCHITECTURE.md) covers ownership, storage, updates and publishing.
- Replaced synchronized asset query strings with output hashes, a classic worker directory hash and a generated precache and build ID. Changed beta navigation to use the installed shell. Updates retain the active solve and persistence checks. Development and preview use different ports.
- Migrated OLL, PLL, CMLL and ZBLL dialogs, saved selections, statistics, diagram rendering and csTimer trainer metadata. Removed the old app-level trainer renderer, mutable draft globals, repeated setters and HTML. The trainer feature provides the first example for other migrations.
- Moved puzzle inference and settings scope definitions into the domain. The session manager no longer imports the scramble engine for its list of supported types.
- Kept the existing local algorithms, cube simulation, csTimer vendor data and worker pool, chunk storage, stats calculations, hardware protocols and backend integrations.

### Verification record

All 195 original Node tests passed together before changes. Both reported worker trainer tests failed individually and now pass independently. Run each with `node --test --test-name-pattern="solves, stats" tests/worker-trainer-flow.test.mjs` and `node --test --test-name-pattern="restoring a selection" tests/worker-trainer-flow.test.mjs` from here.

The post-migration suites passed with 29 regular Node tests, 157 beta Node tests, 26 Vitest cases and 25 Playwright runs. Nine beta Node tests that sliced trainer functions out of the old source were replaced. The replacements cover the three family actions, draft state, deferred previews, compact and accessible labels, stats after delayed reads, and both allowed and forbidden delayed opens. The browser suite verifies cached fonts after actual installation. The existing exhaustive SVG geometry and generated case tests still run.

Playwright runs the trainer flows in development and production. Production also covers timer persistence, retry, sessions, backup file download and import, touch and history at 390×844, 568×320, 667×375 and 844×390, offline reload and a two-build, two-tab update during timing. The update test builds a distinguishable earlier release with Vite and serves both versions from a temporary loopback static server. A separate local experiment upgraded an archived `6cd40d4` installation during a CMLL solve and verified the result and selection after offline reload. Two builds to separate directories compared byte-for-byte equal locally.

Review fixes included browser Back from shared solve details, keyboard shortcut isolation, retaining the case grid on tab changes, cancelling obsolete case restoration, numeric OLL metadata and reporting when puzzle persistence fails after the selection has saved. The latter test deliberately produces a quota error. Some Node recovery tests also log expected errors.

### Local performance sample

Five alternating fresh Chromium contexts per version on the same loopback static server, 1440×900, service workers blocked, external HTTPS requests blocked. Timings use Playwright observation of the first visible non-loading scramble after page load and a click on ZBLL configuration until the first input is visible. The size is the sum of decoded same-origin resource timing entries in the page at startup. It excludes the document, worker-internal traffic and offline installation. Rounded medians are illustrative.

| Measurement | Archived baseline | Phase 1 build |
| --- | ---: | ---: |
| Page startup resources | 2.04 MB | 1.06 MB |
| First scramble observed | 203 ms | 174 ms |
| First ZBLL grid observed | 121 ms | 128 ms |

The production entry remains about 633 kB minified, 174 kB gzip. Vite warns above 500 kB. The lazy Svelte trainer chunk is about 71 kB minified, 27 kB gzip. This sample does not establish a timing precision or memory guarantee. Measure on physical devices before drawing release conclusions.

## Phase 1.1 stabilization

Compared the archived `6cd40d4` beta and production builds on isolated loopback origins with synthetic data. Restored trainer opening and closing motion, full-width compact tabs outside ZBLL, and offline monitoring during migration from a versioned worker URL. Focus returns after the exit so shortcuts and timer starts remain blocked through the transition.

The local gate passed with 158 beta Node tests, 26 Vitest cases and 36 Chromium runs. The separate regular suite passed 29 tests. Browser checks pause real transitions, inspect intermediate opacity and transform, compare controls to panel bounds and check the installed cache against the built files. These assertions avoid dependence on platform font rasterization. Keep visual comparisons for release review.

All four trainers were sampled in Chromium at 15 viewport sizes with default, OLED and custom light settings. Firefox smoke checks covered desktop and short landscape. The archived and migrated apps both needed a reload to reflect a live system reduced-motion change in the tested Chromium setup. Check this separately from trainer parity.

## Phase 1.3A verification and Pages infrastructure

Phase 1 checkpoint `0ee65da` follows the pre-Vite release `6cd40d4`. Repository-level CI verifies both applications, stages the regular allowlist and built beta together, and checks the combined origin in Chromium. [The deployment runbook](../DEPLOYMENT.md) covers local commands, activation, rollback and cache risks. The Pages migration has since been accepted and deployed. Use the runbook for subsequent releases.

## Phase 2A.1 session operations

The [session contract](ARCHITECTURE.md#session-operations-phase-2a1) lives in the existing manager and database. Keep the two selectors and Alt shortcuts on the same operation path. Timing takes precedence over a pending selection. During replacement, wait to start a solve and reset any physical timer that started early. Retry save repairs a failed active preference after a durable write.

Run `node --test tests/session-operations.test.mjs` for deferred reads, write failures, overlap, retry, recovery and shared-storage checks. Run `npm run build` then `npx playwright test e2e/session.spec.ts --project=built` for real transaction aborts, both selectors, notices, typing, touch inspection and synthetic hardware events. Real device and battle acceptance remain separate.

The regular app can write without changing a storage revision. Count checks catch an intervening append. Equal-count legacy edits and settings in another tab can still require a reload. There is no cross-tab lock or atomic commit spanning IndexedDB and localStorage.

## Phase 2A.1b offline integrity

A one-response HTTP 200 HTML substitution for the classic worker reproduced the persistent scramble failure in a local Chromium upgrade. HTTP 503 left the old client working. The original development incident has no confirmed cause. The [offline contract](ARCHITECTURE.md#offline-asset-integrity-and-recovery-phase-2a1b) covers installation, runtime repair and browser lifecycle limits.

Run `npm run build` then `npx playwright test e2e/update.spec.ts --project=built`. The two-release server exercises rejected installs, cache write failure, a successful retry, retained tabs, offline solves and selection state, fresh 3×3 workers, deliberate cache damage and the Vite retirement script. For release acceptance also check a previously affected profile with synthetic data, idle update acceptance, a second older tab and offline startup. Verify deployed MIME types and exact bytes after any proxy transformations. Keep preview and development separate. A stale local registration needs an online update check and may need a manual reload once idle.

## Phase 2A.1c build visibility and manual checks

Merged and deployed with PR #5 at `f722b84`. [Settings → Interface → Changelog](ARCHITECTURE.md#build-visibility-and-manual-checks-phase-2a1c) shows the running build and checks the hosted release on demand. The typed monitor shares automatic detection and the guarded reload with the existing notice.

Run `node --test tests/service-worker-update.test.mjs` and `npx vitest run src/app/updates.test.ts src/features/updates` for lifecycle, validation, timeout, conflict and reload guards. Run `npm run build` then `npx playwright test e2e/update.spec.ts --project=built` for host requests under a controller, copying, offline and failed-install retries, dismissal, Retry save, older tabs, development and compact layouts. Use `npm run verify` and the [combined-site checks](../DEPLOYMENT.md#verify-from-a-clean-git-checkout) before release. Check real devices and deployment cache behavior separately.

## Phase 2A.2a typed session integration

Independently assessed and manually accepted as `f6b216b` on `codex/session-integration`. Merged and deployed with PR #6 at `b6b7036`. The [typed session boundary](ARCHITECTURE.md#typed-session-integration-phase-2a2a) originally drove both legacy menus, actions, Alt navigation and recovery. Search and save recovery subscribe separately. Literal name rendering fixes the reproduced loss of markup-like text and decoding of entities. Shared prompt exits, focus and Back behavior are unchanged.

Run `node --test tests/session-operations.test.mjs` for real manager notifications, delayed ownership, partial success, lazy reads and recovery. Use `npx vitest run src/features/sessions` for controlled guards, dialogs, feedback, subscriber isolation and disposal. Run `npm run build` then `npx playwright test e2e/session.spec.ts --project=built` for the two menus, option reuse, literal names across reload, bulk operations, delayed and failed writes, synthetic hardware and recovery across two tabs. The update suite covers reload blocking until Retry save succeeds. Use disposable profiles. Run `node --test tests/*.test.mjs` at the repository root and `npm run verify` here for the full gate.

The local Node 24.15.0 gate passed with 29 regular Node tests, 190 beta Node tests, 59 Vitest cases, 64 Playwright runs and zero strict check errors or warnings. Built Chromium comparisons at 1440×900, 390×844, 568×320 and 844×390 matched baseline dropdown geometry and timer exclusion. Keeping options across pending selections initially left focus inside a closed menu. Blurring the chosen option restored the baseline behavior. The browser test checks for hidden focus and retained options together. Desktop and portrait also received an OLED smoke check.

## Phase 2A.2a.1 active-solve safety

Independently assessed and manually accepted as `5247b12` on `codex/session-integration`. Merged and deployed with PR #6 at `b6b7036`. [The interaction contract](ARCHITECTURE.md#active-solve-interaction-safety-phase-2a2a1) covers the reproduced wrong-scramble saves, delayed foreground generation, dialog dismissal stops and hidden or unfaded menu hit targets.

Independent assessment found lost automatic advancement and a disabled Retry after cancelled preparation. The correction tracks interrupted draws independently of the loading label and passed independent reassessment. Controlled worker tests cover hold, ready and inspection cancellation, a second completed solve, stale replies, explicit Next and recovery failure followed by a successful Retry.

Delayed trainer solve navigation also survived a hardware start. The typed trainer now checks captured interaction ownership alongside its navigation revision across hydration and discard confirmation. The shared modal reports acceptance before the shell registers the return callback and the trainer leaves. Built Chromium tests delay real IndexedDB delivery during and beyond synthetic Stackmat and Bluetooth solves, then check persistence, Back, focus, fresh navigation and unrelated modal closure. Targeted reassessment and manual acceptance are complete.

The shell grew from 18,242 to 18,393 lines during stabilization (+151, including +2 for this correction). It temporarily coordinates timer input restrictions, dialog suspension, scramble recovery and the trainer's modal handoff. Phase 2B will move this integration into typed application composition. This checkpoint retires no feature implementation.

Run `npx vitest run src/app/interactions.test.ts`, then `npm run build` and `npx playwright test e2e/interactions.spec.ts e2e/session.spec.ts --project=built`. Chromium checks IndexedDB metadata, delayed worker delivery, focus, Back, modal and search restrictions, inspection, typing, splits, synthetic hardware and menu hit testing at 1440×900, 390×844, 568×320 and 844×390. Use disposable storage. Run `node --test tests/*.test.mjs` at the repository root and `npm run verify` here for the full gate. Real hardware and live battle testing remain release work.

## Phase 2A.2b session control presentation

Committed together with startup stabilization as `e4eb47c` over `5247b12` and deployed with PR #6. Independent review accepted the architecture and interaction behavior and identified a pre-mount sizing regression addressed below. [Session presentation](ARCHITECTURE.md#session-control-presentation-phase-2a2b) now owns both selectors and all three actions. The shell shrank from 18,393 to 18,335 lines (−58). Removed `getSessionSelects`, `chooseSession`, `initSessionControls`, both native selects, duplicate option rendering, rollback, change dispatch, action bindings, the legacy presentation subscription and both generic registrations including the `onChoose` extension. Search builds its own destination options. Save recovery remains independent.

At this checkpoint the menu ports, modal close callback, document lifecycle and interaction wiring remained in the shell for Phase 2B. Keep the manager and feature contracts intact. Rapid Back before the first solve-detail focus frame can still leave focus on the body, as at the accepted checkpoint.

Built Chromium comparisons against archived `5247b12` used disposable data, default and OLED at 1440×900, 390×844, 568×320 and 844×390. Trigger and list geometry, scroll retention, sampled opening and closing motion, hit targets, timer protection and restoration matched. Very long wrapped text can exceed the option highlight in both builds. Synchronous mounting brings the Svelte runtime into the initial entry (about 21 kB more gzip). The Vite size warning remains.

The local Node 24.15.0 gate passed with 29 regular Node tests, 191 beta Node tests, 65 Vitest cases, 108 Playwright runs and zero strict check errors or warnings. The session, interaction, application and update suites cover rendered IDs across reloads, option retention, shared dismissal, rename exits, active solves, touch scrolling and page teardown.

## Phase 2A.2b.1 startup stabilization

Targeted reassessment and manual acceptance completed. Deployed with PR #6 at `b6b7036` after verification of `e4eb47c`. Physical iPhone Safari and installed Home Screen startup remain unconfirmed. Empty hosts lost the size formerly supplied by static buttons, raising the desktop filter by 30 px and collapsing the mobile trigger. Separately, the deployed `f722b84` already showed Trend and Stats over Timer until storage and panel initialization finished. [Startup presentation](ARCHITECTURE.md#startup-presentation-phase-2a2b1) now reserves the dimensions and selects Timer declaratively. Releasing the initial input restrictions adds three lines to `js/app.js` (18,335 → 18,338, still 55 below `5247b12`). Move this handoff with application composition in Phase 2B.

The Node 24.15.0 gate passed with 29 regular Node tests, 191 beta Node tests, 65 Vitest cases, 111 Playwright runs and zero strict check errors or warnings. The three built [startup tests](e2e/startup.spec.ts) failed on the previous candidate. They hold module delivery or IndexedDB open completion, check host dimensions and panel visibility, resize during startup and verify navigation, timing and session identity through reload. Separate disposable Chromium checks covered offline startup and storage failure. Initialized geometry matched at 1440×900, 390×844, 393×852, 568×320 and 844×390, plus narrow fine-pointer and wide coarse-pointer windows.

At 393×852 on loopback with 4× Chromium CPU slowdown (five fresh contexts per build), the corrected Timer layout was present on the first measured frame. Median first contentful paint was 280 ms and the first frame with session and scramble was 444 ms. The previous candidate first showed the correct layout at about 458 ms and was usable at 464 ms. In separate instrumented reloads with 5,000 active solves, mounting took about 3 ms and stats preparation plus refresh about 20 ms (three-run medians). Rendering and storage waits overlap. No single cause for the reported device delay was established. Check physical Safari and installed launches, then profile first layout and input readiness on-device if delay persists.

## Remaining boundaries and risks

- `js/app.js` owns keyboard routing, much of history and focus, menu wiring, panel layout, theme application, settings, timer UI, hardware orchestration, session integration and shell effects, graphs and battles. Shared confirm and solve details remain in `js/modal.js`.
- Legacy JS is not generally type checked. The settings scope model covers the scope map. Solve and session read models cover the trainer's needs. Full settings, solve, session, worker and backup schemas remain incremental work. The legacy Node suite still uses VM extraction outside migrated areas.
- `js/scramble.js` owns the queue and worker integration. Classic worker configs must match the registry. Regenerating case data or changing vendored algorithms needs the exhaustive state tests. No timer ticks pass through Svelte.
- Raw csTimer rows load at startup for synchronous case validation. Large grids keep controls accessible while deferring SVGs. Stats cancellation prevents stale publication, but an IndexedDB cursor already running can finish. Selection storage and session metadata use separate stores and can succeed independently.
- Real devices, Safari/WebKit, full Firefox coverage, Bluetooth, Stackmat, live Drive and battle services, production hosting headers, low-storage eviction and very large real profiles still need release testing. The browser suite uses Chromium and isolated local data.
- Run the full site checks for releases. A staged replacement may strand long-lived clients without a complete cache. Check real upgrades and rollbacks before expanding the release model.

## Phase 2 objectives

### Application shell retirement priority

Each migration must reduce the responsibilities of `js/app.js`. Typed features own their behavior, state and lifecycle. The application composition layer connects them through explicit dependencies.

1. Prioritize Phase 2B before broader feature migrations. Use the provisional ownership map above to assess each slice independently. Move trainer port wiring out of the shell as these become available. Test stacked dialogs, typing mode, active inspection and mobile Back. Keep the timer engine authoritative and isolate high-frequency timing paths.
2. Move settings, timer presentation, session management and statistics panels to feature-owned Svelte views in small complete slices. Subscribe only to the changes each view needs. Keep the high-frequency display and timing engine isolated. Preserve selected-session and filtered-stat semantics, graph virtualization and deferred panels.
3. Remove each superseded renderer and its event handlers immediately. Replace the associated source-extraction tests with API and browser tests. Retire `js/app.js` when the last integration is moved.

At each completed migration checkpoint, record responsibilities transferred and their new owners, legacy state, functions and listeners removed, remaining temporary integration and its retirement phase, and the change in `js/app.js` size. Historical line counts were 19,108 before migration, 18,110 at Phase 1 and 18,242 at Phase 2A.2a. Use the trend as a diagnostic. Ownership transfer, maintainability and correctness take priority.

## Phase 3 objectives

Consolidate persistence and import/export validation without changing compatibility. Rehearse interrupted writes, blocked upgrades, orphan recovery, duplicate and reordered records, mixed regular and beta tabs, and cross-version restores. Modernize remaining adapters and modules with measured performance budgets. Exercise installed PWAs, real hardware, mobile browsers, large sessions and live integrations in a safe staging environment. Evaluate a shared regular and beta build with separate cache ownership.
