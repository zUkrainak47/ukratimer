# Phase 2B — Typed application composition and retirement of the legacy shell

**Goal** — An engineer changing one interaction should be able to find its owner, understand what invalidates pending work and verify the change without tracing unrelated features through `js/app.js`.

## Start here

1. Read [current progress](REFACTOR_ROADMAP.md#phase-2b-current-work) for the latest candidate, accepted checkpoint, release grouping and test index. Check Git separately, including untracked files. A local implementation report does not establish independent acceptance or deployment.
2. Use [ARCHITECTURE.md](ARCHITECTURE.md) for implemented contracts and [AGENTS.md](AGENTS.md) for working boundaries and the full gate. Verify implementation details against the relevant code.
3. Read the relevant slice below. The [baseline](#baseline-responsibility-map) is a snapshot of `b6b7036`, the accepted and deployed PR #6 through Phase 2A.2b.1. All historical line numbers and scope estimates refer to that snapshot.

**Established contracts** include accepted behavior, storage compatibility and timing safety. **Agreed direction** is to extract shared coordination into typed owners before broader presentation migrations. **Provisional decisions** include the sequence, module names, session sizes and publication groups. Revise these when implementation evidence changes the trade-offs. Record the reason alongside the affected slice.

For a new advisor handoff, supply the current task, Git and release state, independent and manual acceptance still outstanding, and any decisions since these documents were updated. Avoid repeating accepted reviews without concrete evidence of a remaining problem.

## Why this sequence

The earlier trainer and session migrations established useful ownership boundaries. The remaining shell still decides how unrelated features react to the same timer, session, keyboard and browser events. Changes are hard to review when a command can be accepted by one listener, intercepted by another and completed much later by a third feature.

- **Menus first.** Several consumers already share an observable DOM contract and the session feature exposes a small menu interface. This is a bounded way to retire controllers, listeners and presentation together.
- **Timing transitions before navigation.** Hardware can interrupt an existing dialog. History needs to know whether timing owns a marker, and delayed commands must expire even if the entire interruption has ended.
- **History before dialog return and focus.** Solve details, trainers and session statistics hand off one marker in different ways. Establish who consumes Back before changing what reopens or receives focus.
- **Shortcuts after their consumers.** Keyboard actions can then target named operations on menus, navigation and features. Moving listeners earlier can silently change priority.
- **Entry last.** Moving the original bootstrap first would expose nearly every legacy singleton and preserve its large settings and solve callbacks. Build the actual owners first, then connect them at the entry point.

## Target ownership

```text
index.html
  └─ src/app/main.ts                    proposed document entry
       ├─ startup, readiness and final disposal
       ├─ shared interaction, menus, history and keyboard routing
       ├─ feature construction and cross-feature subscriptions
       │    └─ sessions, trainers, updates and scramble controls
       └─ narrow operations supplied by remaining JavaScript owners
            └─ timer, hardware, storage, settings, graph, battle and legacy views
```

Features declare the operations they consume. Application composition supplies those operations. Keep domain definitions pure, browser adapters in infrastructure and presentation near its feature. Svelte stays outside timer ticks and latency-sensitive input. The existing document entry can construct migrated owners until 2B.6.

| Decision | Reason and boundary |
| --- | --- |
| Keep one authority for each kind of state | Read live timer state. Keep session commands in the typed Sessions instance and commits in the manager. Keep one update monitor. Preserve DOM menu openness. A second store would need reconciliation on every interruption. |
| Use explicit calls and existing subscriptions | The legacy emitter already returns unsubscribe functions. A global bus or shared application context would obscure who can mutate state and who must release listeners. |
| Separate command eligibility, timing, visibility and hit testing | A visible control may need to absorb a press while its command is blocked. Read-only actions and reload refusal have their own rules. |
| Keep distinct request ownership | A menu dismissal can invalidate presentation while a valid puzzle write still needs its scramble. A timer interruption can invalidate both. One global revision cannot express all outcomes. |
| Preserve native listener phases and feature-specific navigation | Escape, Back and temporary overlay replacement have different consequences. A universal priority dispatcher or modal stack would impose semantics the current application does not share. |
| Retire adapters with their consumers | Name the remaining operation and its retirement phase. Keep a legacy statistics refresh or puzzle write callable while the feature still lives in JS. Avoid a typed controller that forwards the whole application. |

Each migrated owner installs its listeners at the required point, releases its own subscriptions and invalidates pending UI work on final disposal. Use returned unsubscribe functions or a local AbortController where helpful. Preserve instances on cached `pagehide`. Already issued durable writes stay with their existing queues.

**Later work** includes settings and theme editing, timer presentation and geometry, broader session management, statistics, solves, Search, graphs, backup workflows and battles. Leave persistence consolidation, schema changes and production convergence for Phase 3. Preserve shared production storage, worker pools, algorithms, hardware protocols, authentication, offline installation and deployment infrastructure throughout.

## Implementation slices

### 2B.1 — Shared menus and puzzle selector

**High effort. One bounded session.** Use the [dropdown contract](ARCHITECTURE.md#dropdowns-and-puzzle-selection-phase-2b1) and the roadmap for the local implementation record. The following describes the intended transfer and review criteria.

- Retire the shell's custom-select registry, toggle, close, overflow, registration and shared dismissal handlers. One owner coordinates competing menus. Keep `.open`, `aria-expanded`, panel overflow and the permanent desktop and mobile session roots authoritative across transitions. Supply the existing `SessionMenus` operations.
- Keep Stats and Search synchronized through their native select values and bubbling change behavior. Session selection continues through typed commands. The floating solve-move list lives under the modal overlay, outside its trigger wrapper. Preserve inside-pointer detection and modal-owned floating positioning.
- Give puzzle and subset rendering, selected counts, trainer launch, positioning, hover, focus, coarse-pointer selection and viewport listeners a feature owner. Reuse domain puzzle and trainer metadata. Existing DOM controllers are suitable where they preserve the interaction. Avoid a simultaneous redesign.
- Inject puzzle change and reload operations. Leave session puzzle persistence, compensation, scramble generation, manual editing, timer transitions and trainer drafts with their existing owners. Preserve separate preview, battle and trainer Stats consequences.
- Check delayed completion after dismissal, newer selection, reopening the same root, timing and disposal. Losing permission to reopen a menu must not suppress a still-required draw. Preserve the guard's pre-mount root capture and the timer's priority over menu Escape.

**Evidence** — Check menu, session, interaction and trainer browser suites. Preserve all six historical focus cases from `tests/scramble-menu-focus.test.mjs` at the baseline. Open with Square-1, Clock or FTO selected, scroll upward and press 3×3 or 2×2. Focus must leave the pressed option under the pointer and the first click must select and reload once. Also check custom filter focus, Search reset, floating dismissal, touch scrolling, fading hit targets and final teardown.

### 2B.2a — Foreground scramble ownership and recovery

**Extra High effort. Separate checkpoint.** Startup, puzzle changes, trainers, solves, history navigation and battles all consume foreground acquisition. Establish its [public contract](ARCHITECTURE.md#foreground-scrambles-phase-2b2a) first so the next interaction coordinator only needs to signal interruption and release.

- Retire the shell's foreground revision, pending request, loading, publication, recovery and Retry decisions. Keep generator history and queue replenishment in `js/scramble.js`, puzzle persistence with the manager and room acquisition and uploads with battle integration.
- Separate generation Retry from replaying a historical solve. Protect replay across persistence with the originating modal, interaction capture, session, battle and foreground checks. Dismissing a puzzle menu still allows a committed change to draw. Final teardown retires presentation while allowing durable work to finish.
- Preserve uninterrupted typing without letting delayed Next reclaim focus from Escape, Rename or Search. Preserve the accepted limitation that starting before initial acquisition can record empty text.

**Evidence** — Exercise [request ownership](src/features/scramble/foreground.test.ts), [generator races](tests/scramble-request-race.test.mjs), [retry and compensation](tests/solve-retry.test.mjs) and [puzzle metadata](tests/solve-puzzle-metadata.test.mjs). Use [controlled workers](e2e/interactions.spec.ts) and [delayed puzzle persistence](e2e/menus.spec.ts) for stale replies, failure, repeated interruption, focus, history, completed solves and page lifetime.

### 2B.2b — Timer interaction coordination and input protection

**Extra High effort. Separate checkpoint.** The [timer coordinator and guards](ARCHITECTURE.md#timer-interaction-coordination-phase-2b2b) now use [the existing policy](src/app/interactions.ts) and the engine's previous/current notification. The shell retains feature-specific work in two synchronous steps around the visibility change. The coordinator subscribes at the existing wiring point and consumes the snapshot on the separate stopped event. See the roadmap for assessment status.

| Transition or operation | Required consequence |
| --- | --- |
| Idle/stopped → reserved input | Cancel pending session selection, expire captured interaction work and puzzle intent, invalidate pending trainer opening, blur inappropriate focus and interrupt foreground publication once. Preserve mounted trainer drafts. |
| Hardware interruption | Suspend only active dialogs that were eligible for suspension. Restore only those the interruption suspended. Preserve their marker and contents. |
| Holding → ready → inspection or running | Preserve transition-specific visibility and menu inertness without repeatedly invalidating requests. Keep inspection cancel, timer surfaces moved by camera layout, read-only scrolling, copy, graph controls and guarded reload feedback working. |
| Running entry | Snapshot scramble text, type, trainer case and manual flag synchronously before battle notifications. Typed solves retain their own manual-entry path. |
| Cancellation, including inspection returning to stopped | Signal `release('cancelled')` once. The foreground owner checks puzzle and battle eligibility, recovers required draws and discards optional Next. |
| Running → stopped | The state change precedes the stopped event. Signal `release('completed')` and leave advancement to solve commitment. Release the timer's marker synchronously before awaiting generation or upload, respecting suspended dialogs. |

**Evidence** — Use the [policy](src/app/interactions.test.ts), [transition](src/app/timerInteractions.test.ts) and [guard](src/app/timerGuards.test.ts) tests. Retain the foreground checks above, [hit testing and Space fades](e2e/interactions.spec.ts), [touch and trigger dismissal of scrolled puzzle lists](e2e/menus.spec.ts) and [delayed sessions and hardware](e2e/session.spec.ts). Check ordering across inspection, cancellation, hardware notifications, a second solve and a slow upload. Replace source extraction when its implementation moves.

### 2B.3 — Browser history and overlay coordination

**Extra High effort. One focused session.** Give interception marker creation, adoption, dismissal, stale cleanup and the `popstate` listener a single typed owner. Retire `activeHistoryInterception`, related helpers and `handlePopState` in the shell, plus independent marker writes in `js/modal.js` and `js/distribution.js`. Keep unrelated authentication and battle URL edits compatible with history state.

Keep dismissal priority explicit. At the baseline, Back checks confirm, prompt, Changelog, generator, battle create, battle graph, battle overlay, shortcuts, daily streak, session statistics, trainer, settings, preview, distribution, shared detail, temporary manual entry and finally timer actions. Some overlays participate without creating a marker. Ordinary prompt cleanup may leave a marker. Characterize before changing either behavior.

**Evidence** — Use real previous pages, history state and repeated Back in [application](e2e/application.spec.ts), [session](e2e/session.spec.ts), [trainer](e2e/trainer.spec.ts) and [interaction](e2e/interactions.spec.ts) flows. Cover stale markers with unrelated state, explicit close versus Back, stacked confirms, settings swaps, chart-image fallback, secondary details, trainer and session-statistics return, temporary versus persistent typing and hardware suspension. Back during running stops once without DNF. During preparation it cancels the relevant state.

### 2B.4 — Dialog lifetime, focus and trainer integration

**High effort after history acceptance.** Move shared confirmation and prompt lifetime, primary and secondary return handling, deferred focus ownership and `initTrainerCasesModal` wiring. Leave solve formatting, sharing, edits and feature-specific navigation local. Preserve backdrop press/release checks, ghost-click suppression, inert animated exits and reduced motion.

- Rename accepts OK, ordinary Enter, Escape, × and a valid backdrop. Cancel and browser Back discard. Ordinary desktop dismissal can leave body focus.
- Register a trainer return callback only after solve detail accepts the request. Recheck interaction ownership across hydration and discard confirmation. Preserve the trainer's navigation revision, draft, scope, family, case, scroll, focus and marker adoption. Session statistics has a separate return path.
- Rapid Back before the first solve-detail focus frame could leave focus on the body at the accepted baseline. Reproduce this bounded issue before correcting it. Check scheduled primary, secondary, prompt and confirmation focus against the current instance, visibility, eligibility and replacement. Avoid blanket focus restoration.

**Evidence** — Extend [trainer](e2e/trainer.spec.ts) and [session](e2e/session.spec.ts) coverage for same-frame close, replacement and hardware interruption. Preserve [retry and tooltip assertions](tests/retry-modal-and-tooltip.test.mjs), normal-paced Back, discard cancellation, partial saves and return to the correct visible card. Inspect the active element after pending frames settle.

### 2B.5 — Application keyboard routing

**Extra High effort. One focused session.** Retire `initKeyboardShortcuts`, Alt mappings, application shortcut identification, panel eligibility and related help coordination. Move tooltip behavior only if it remains independently assessable. Keep timing keydown, keyup, pointer timing, repeat suppression and blur resets in `js/timer.js`. Keep input editing, trainer tabs, Changelog cycling, settings undo and feature-specific navigation with their consumers.

Before moving registrations, characterize the native sequence. Window capture protects hardware-suspended dialogs. Document capture handles persistent typing Escape and temporary prompts. Target handlers can prevent defaults. Preview and shared modal bubble handlers precede the timer at startup. Timer listeners precede generic menu Escape and late global shortcuts. Lazy dialogs can register later. Distinguish default prevention, stopping propagation and stopping later listeners on the same target.

**Evidence** — Pair typed routing tests with built-browser cases in interaction, session, trainer and [update](e2e/update.spec.ts) suites. Prioritize combinations missing from individual command tests.

- Holding Escape preserves the menu. Running Escape, Delete and Backspace belong to timer DNF. An ordinary stop must not also invoke a shortcut.
- Exercise Space and two-handed left/right Ctrl or Meta, Alt and Shift, repeat, blur, release after an overlay opens and inactive mobile panels. Check hardware inspection separately.
- Retain the first typed inspection digit, manual Enter and Escape, input/textarea/select exceptions, Ctrl/Cmd search and selection, Alt supersession, Tab and Shift+Tab, Shift statistics, solve actions and graph arrows/Enter. Check Timer, Stats and Trend eligibility. Preserve focused dropdown behavior and Changelog cycling.

### 2B.6 — Typed entry, application wiring and document lifetime

**High effort once earlier interfaces exist.** Move actual entry ownership, construction, readiness, cross-feature event subscriptions and final teardown out of `js/app.js`. Preserve the existing synchronous ordering where one listener depends on another. Keep feature-specific settings and solve consequences near their consumers. Retire legacy construction as each owner moves. Avoid relocating the entire change callback into `main.ts`.

Preserve the following ordering from the [startup contract](ARCHITECTURE.md#startup-presentation-phase-2a2b1).

1. HTML establishes mobile Timer, reserved session dimensions, pending time, inert surfaces, early OLED colors, module failure guidance and opportunistic worker prewarming.
2. Account for module evaluation. Settings and sessions register export hooks, scramble initialization may consume cached work, battle installs its own disconnect and resume handling, and graph has a media listener. Keep one document build identity and update monitor.
3. Schedule deferred registration, start manager hydration and overlap safe preview, trainer, puzzle menu and worker preparation. Storage failure leaves guidance available and ordinary input inactive.
4. After the manager establishes the committed session and settings context, initialize background imagery, reconcile puzzle type and use cached or asynchronous initial acquisition. Initial generation need not finish before input wiring.
5. Establish interaction roots before session mounting. Initialize modal and session integration, recovery and tooltips. Release inertness immediately before synchronous timer wiring. Keep start guards for reload, replacement and battle eligibility.
6. Connect graph, battle, hardware, solve, session and settings consequences once. Preserve lazy settings except for OAuth return, then reconcile mobile navigation and shortcuts at their normal point. Keep one viewport owner. Leave layout measurement and fitting for later work.
7. Preserve deferred hydration, lazy imports and [update safety](ARCHITECTURE.md#build-visibility-and-manual-checks-phase-2a1c). Keep both persistence checks around activation. On final pagehide release views before their features, cancel deferred work and prevent late mounting. Respect battle's existing lifecycle and cached pages.

**Evidence** — Use [startup](e2e/startup.spec.ts), application, session and update suites. Cover delayed module and storage, rotation, touch crossing readiness, failures, cached and final pagehide, initialization interrupted by teardown, offline startup and a real upgrade. Replace the eager-background source assertion in [performance and stats](tests/performance-and-stats.test.mjs) with observable behavior when moving bootstrap. Preserve [worker update tests](tests/service-worker-update.test.mjs) when changing their extracted integration.

## Baseline responsibility map

Frozen at `b6b7036`. Use `git show b6b7036:timer-beta/js/app.js` to look up these ranges. Locate current responsibilities by name. Updating historical ranges after every extraction would lose the comparison point.

| Lines | Size | Main work at baseline |
| --- | ---: | --- |
| 1–527 | 527 | Imports, lazy modules, hardware setup, state and theme derivation |
| 528–811 | 284 | Session construction, recovery, update UI, page disposal |
| 812–1614 | 803 | Shared state, auto-export, backup and operation progress |
| 1615–1968 | 354 | Shortcut definitions, overlay IDs, caches and layout state |
| 1969–2120 | 152 | Interception markers and Back routing |
| 2121–3441 | 1,321 | Inspection speech, battle UI, generator, Changelog and graph overlays |
| 3442–4035 | 594 | Hardware settings, camera background and timer placement |
| 4036–4838 | 803 | Manual entry, quick actions, mobile layout and solve commitment |
| 4839–5644 | 806 | Responsive layout, scramble fitting and mobile panels |
| 5645–6385 | 741 | Scramble preview and preview dialog |
| 6386–6827 | 442 | Trainer wiring, bootstrap, subscriptions and mobile initialization |
| 6828–7306 | 479 | Graph controls, timer gestures, collapsible panels and Zen mode |
| 7307–7848 | 542 | Puzzle and subset menus, custom selects and synchronization |
| 7849–8544 | 696 | Scramble requests, retry, editing, navigation and menu input |
| 8545–9416 | 872 | Tooltips, statistics configuration, settings and shortcut overlays |
| 9417–9754 | 338 | Global keyboard routing |
| 9755–10108 | 354 | Hardware connection and packet handling |
| 10109–10483 | 375 | Timer events, alerts, interaction protection and solve effects |
| 10484–13881 | 3,398 | Statistics, filtering, timer information, session statistics and solves table |
| 13882–14527 | 646 | Battle, generator, Changelog bindings and session-change effects |
| 14528–15078 | 551 | Stats filtering, Search and bulk operations |
| 15079–18308 | 3,230 | Background images and settings |
| 18309–18338 | 30 | Shortcut overlay and application entry |

The TypeScript parser found 639 top-level function declarations, 117 mutable top-level bindings, 22 static imports with 142 bindings, 237 listener registration sites (53 directly on window or document), 19 keydown sites and 46 `.on()` call sites. These are source locations. Actual runtime registrations depend on loops, lazy initialization and active dialogs.

References within top-level functions, including nested callbacks, reached settings in 58 functions, sessionManager in 48, mobileViewportQuery in 46 and battleManager in 37. The statistics/table and background/settings blocks alone account for 6,628 lines. Phase 2B should remove the cross-feature decisions that make those later migrations hard. It cannot reasonably retire all their rendering and behavior.

## Measuring retirement

At each accepted checkpoint record three things in the [roadmap](REFACTOR_ROADMAP.md#phase-2b-current-work).

1. Change in `js/app.js` newline count.
2. Change in total handwritten legacy runtime JavaScript, using the same exclusions for both sides. Include new untracked runtime files when assessing a working copy. Report any scope changes explicitly.
3. **Ownership transferred** — previous and new owner, deleted state, handlers and coordination, remaining adapter, why it is needed and the phase that retires it. Identify which public API or browser test protects the behavior.

| Historical checkpoint | Shell | Legacy runtime JS |
| --- | ---: | ---: |
| `6cd40d4` original | 19,108 | 43,218 |
| `0ee65da` Phase 1 | 18,110 | 41,399 |
| `f722b84` before session integration | 18,302 | 41,860 |
| `b6b7036` Phase 2B baseline | 18,338 | 41,938 |

Run from `timer-beta/` for a committed revision. The filters implement the roadmap's exclusions. Review the inventory if future runtime code moves outside these paths.

```sh
rev=b6b7036
git show "${rev}:timer-beta/js/app.js" | wc -l
git ls-tree -r --name-only "$rev" -- js src sw.js |
  grep -E '\.m?js$' |
  grep -Ev '(^|/)(tests?|__tests__|scripts|dist)/|\.(test|spec|config)\.m?js$|^js/scramblers/cstimer-.*\.js$|(^|/)(cstimer-trainer-cases|oll-cases|pll-cases|crypto-aes128|cube-display|subset-scramblers)\.js$' |
  while IFS= read -r file
  do
    git show "${rev}:timer-beta/$file"
  done | wc -l
```

The original estimate was roughly 1,600–2,900 shell lines retired across the phase, leaving about 15,500–16,800. The rough contributions in the original slice order (combining 2B.2a and 2B.2b) were 450–650, 250–450, 120–220, 100–250, 400–700 and 300–600. They overlap and exclude additional retirement in other files. Use these figures to investigate drift, never as quotas. A shell still near 18,000 with the same decision points warrants reassessment. Mechanical file splits, forwarding wrappers and duplicate listeners fail the ownership test regardless of size.

## Verification and release

Use a fresh implementation session for each substantial slice and continue bounded corrections in the same session. Characterize the risky paths before extraction within that session. Preserve equivalent assertions when replacing VM or source-text tests. Leave implementation changes uncommitted for assessment unless directed otherwise.

For independent assessment, inspect the actual diff and untracked files, then select checks that challenge the riskiest assumptions. Prefer separate temporary builds, disposable profiles and synthetic data. Never exercise imports, destructive storage, cache damage or fault injection on real user data. Report confirmed blockers with reproduction and expected behavior separately from open risks and accepted limitations. Reassess the correction and affected boundaries without restarting unrelated reviews.

Use built Chromium for input, history, focus, layout, hardware simulation, offline and upgrade checks. Where relevant, sample 1440×900, 390×844, 393×852, 568×320 and 844×390, default and OLED. For responsive decisions include 1100×750 and 1101×750 fine pointer and 1200×820 coarse pointer. Observe focus, hit targets, scroll, marker state and intermediate motion where they matter. Physical iPhone Safari, installed Home Screen behavior, real hardware and live services require separate evidence.

**Full implementation gate** — Use supported Node 24.15+ within the 24 series. Follow [setup and verification](AGENTS.md#setup-and-verification). From the repository root run

```sh
node --test tests/*.test.mjs
(cd timer-beta && npm run verify)
git diff --check
```

**Release gate** — After the full gate on the intended revision, run the [combined-site checks](../DEPLOYMENT.md#verify-from-a-clean-git-checkout) from the root with the fresh beta build.

```sh
node scripts/site.mjs
node --test scripts/site.test.mjs
node timer-beta/scripts/site-smoke.mjs
```

Targeted tests supplement these gates. The baseline recorded 29 regular Node tests, 191 beta Node tests, 65 Vitest cases and 111 Playwright runs. Counts can change as coverage moves. Use clean Git inputs for exact release hashes because SVG line endings can affect build IDs.

The provisional release groups pair menus with timing, history with dialog lifetime, and keyboard with startup. Assess and manually accept each checkpoint separately before an authorized local commit. Separate releases if changes become difficult to isolate, especially around startup. Use fresh `codex/` branches from the accepted main for each group. Confirm actual Git state and obtain authorization for Git and publication operations. The [Pages workflow](../.github/workflows/pages.yml) verifies PRs against main and deploys a verified main build. The initial Pages migration is complete.
