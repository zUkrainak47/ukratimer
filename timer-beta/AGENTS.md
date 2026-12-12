# UkraTimer beta

Work inside `timer-beta/` unless prompted otherwise. The root is the regular production application. The battle server and authentication worker are separate projects. Keep them intact.

## Setup and verification

Run these commands here with Node 24.15+ and npm. Keep the lockfile in sync.

```sh
npm ci
npx playwright install chromium
npm run dev
```

Open `/timer-beta/` on the printed origin. Stop the dev server before verification. Playwright owns ports 5173 and 4173. Use `npm run build` then `npm run preview` to check the static artifact. Serve the contents of `dist/` at `/timer-beta/`. Never publish the source directory as the beta artifact.

`npm run verify` runs strict checks, ESLint, Prettier, Node regressions, Vitest, production build and Playwright. Run `node --test tests/*.test.mjs` from the repository root separately for regular-app regressions. Use disposable profiles and local test data. Never exercise imports against real user storage.

## Ownership

- Start with [ARCHITECTURE.md](ARCHITECTURE.md) and [REFACTOR_ROADMAP.md](REFACTOR_ROADMAP.md). Use `src/features/trainers` as the first working example.
- Keep shared definitions and pure validation in `src/domain`. Put browser and format adapters in `src/infrastructure`. Compose in `src/app` or the small integration point in legacy `js/app.js`.
- Put new behavior in a feature folder with a typed API, local state and explicit dependencies. Keep Svelte at the view boundary. Dispose observers, subscriptions and pending work. Recheck ownership after awaits.
- Protect timing. Avoid reactive timer ticks, eager catalogue initialization and full-session scans on input paths. Preserve worker pooling, request revisions, preview caches and lazy sessions.
- Preserve `UkraTimerDB`, `cubetimer_` keys, shared background assets, stable IDs and backup formats. Coordinate writes with the existing queues and recovery paths. Never reload during a solve or while saves are unresolved.
- Leave vendored algorithms and attribution intact. Do not edit generated case rows or add asset version strings. Do not commit generated output.

## Feature checklist and definition of done

1. Identify affected inputs, sessions, persisted fields, exports, offline assets, shortcuts and other consumers.
2. Cover existing behavior first. Use public APIs or browser behavior for new tests. Exercise stale completions, cancellation, failure, retry and reload where relevant.
3. Check keyboard, touch, focus return, Back, themes and desktop, portrait and short landscape layouts.
4. Run the gate and relevant compatibility suites. Inspect the built result, review the diff, update the docs, and report any remaining limitations.
