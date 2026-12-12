# UkraTimer Pages runbook

**Before the first merge, switch Pages away from branch publication.** Today a push to `main` publishes the repository root, even if CI fails. The new beta needs a build. Keep the existing domain, HTTPS, Cloudflare and DNS settings throughout.

## Verify from a clean Git checkout

Use Node 24.15+ within the 24 series, npm and Git. Stop competing servers on ports 4173 and 5173. From the repository root run

```sh
node --test tests/*.test.mjs
cd timer-beta
npm ci
npx playwright install chromium
npm run verify
cd ..
node scripts/site.mjs
node --test scripts/site.test.mjs
node timer-beta/scripts/site-smoke.mjs
```

On Linux use `npx playwright install --with-deps chromium` for system libraries. The gate builds `timer-beta/dist/` and tests it. For staging alone after a beta change, run `npm run build` inside `timer-beta` first. Staging consumes the last build and cannot tell whether you have since edited a Svelte source. Always run the full sequence for release.

Compare hashes only for byte-identical inputs. Git line-ending conversion in SVGs can change Vite filenames and the whole beta ID. Use the clean runner's build ID for live checks. If staging reports unexpected files in `dist/`, rebuild and check for local sync tools creating duplicates.

The stage command removes and recreates only `_site/`. Keep no hand-written files there. The smoke test serves that directory on an ephemeral loopback port with directory indexes and no SPA fallback. It uses a fresh Chromium profile, opens production first, checks the sibling pages and redirect, then opens beta with the shared PLL session and switches to worker-generated 3×3. It checks both controllers, shared upload access and an offline reload with first use of the lazy ZBLL dialog. External HTTPS is blocked. Regular PLL is local. Test the default regular scramble providers (cubing.net and unpkg), Drive and battles separately when appropriate.

## Publication boundary

- [scripts/public-files.txt](scripts/public-files.txt) lists every regular file, including `CNAME`, the root HTML, manifest and worker, CSS, JS and MJS modules, fonts, icons, screenshots, `home/index.html`, the `timer/index.html` redirect and both legal pages. All are compared byte for byte with the checkout.
- Only the contents of `timer-beta/dist/` go under `_site/timer-beta/`. The shell, manifest, icons, worker, hashed Vite assets and classic worker group are checked against the generated precache, template and source copies where applicable. Relative worker chunks keep their vendor headers. There is no public `dist/` level.
- No repository-wide copy or Jekyll processing occurs. Incidental repository paths, development files, docs, tests, backends, credentials and even tracked Finder metadata stay out. There are no Pages-generated Markdown routes in the intended site. Keep directory indexes and explicit legal filenames. Uploaded files cannot set HTTP headers.
- To add a regular route or asset, track the file in Git, list its exact case-sensitive path and update any references and offline list. Add important routes to the required entries and smoke test. For a new beta asset, import it through Vite or extend the offline plugin and the allowed output shapes together. [Validation](scripts/site.mjs) follows the site's literal references and known worker patterns. Add specific checks for new dynamic paths. Run the full sequence. Never commit generated output.

## What runs on GitHub

[Verify and publish site](.github/workflows/pages.yml) installs from the beta lockfile with an npm download cache. It uses pinned official actions. Verification has read access to contents, no persisted checkout credentials and no Pages setup. The Pages actions [package](https://github.com/actions/upload-pages-artifact) and [deploy](https://github.com/actions/deploy-pages) the same checked directory without rebuilding. Only the deploy job has Pages write and OIDC token issuance, plus contents read for the branch check. It runs no project code.

| Event | Result |
| --- | --- |
| Push to `codex/beta-refactor` | Verify and stage only, including before the Pages switch |
| PR opened, synchronized or reopened against `main` | Verify and stage the proposed merge only |
| Push to `main` or **Run workflow** on `main` | Verify, upload `github-pages`, then deploy from that run to the `github-pages` environment |
| Manual dispatch on another ref | Verification only |

New verification supersedes older verification on the same ref. A development push with an open PR can test both head and prospective merge. Deployments serialize and do not cancel one another in progress. Inside the lock the GitHub CLI checks the current `main` SHA using the job token. Old reruns fail closed. A new push during publication may still follow an in-flight release. After the switch, failed checks never invoke deployment.

In **Actions → Verify and publish site**, open the run for the expected SHA and expand the first failing step. Reproduce locally. For packaging check the staged inventory and `github-pages` artifact (default retention one day). For deployment check the current SHA, environment approvals, allowed branches, Pages source, token permissions and Pages deployment log. If the SHA is stale, inspect the newest run. For transient failures use **Run workflow → main** to reverify the current tip once the workflow is on the default branch. A failed deployment warrants checking the actual live site. GitHub [limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) the published site to 1 GB and deployment to ten minutes. The [Pages artifact](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) must contain no symbolic or hard links.

## First deployment by the owner

1. Review and commit the infrastructure on `codex/beta-refactor`. Push only that branch with `git push -u origin codex/beta-refactor`. Leave `main` untouched. Open a PR into `main`. Confirm the push and PR checks pass on GitHub, staging logs show both apps, and deployment is skipped.
2. Freeze other merges. Confirm the last good live Pages deployment and `git ls-remote origin refs/heads/main` both match `6cd40d4bf297905a4f29676874c89834c211de54`. If different, reassess the recovery commit first. Preserve the exact pre-Vite tree as an untouched recovery ref with `git push origin 6cd40d4bf297905a4f29676874c89834c211de54:refs/heads/recovery/pre-vite`. Check it with `git ls-remote origin refs/heads/recovery/pre-vite`. This is a pointer to existing history. No generated files or workflow are needed there.
3. Record Pages source, domain, HTTPS and environment restrictions. Prepare a disposable profile with the old beta installed, a synthetic solve and a second tab. Keep a separate clean profile. Confirm Actions is enabled and the `github-pages` environment allows `main`. Prefer restricting it to `main` for normal operation. Resolve any pending branch publication before switching.
4. **Before merging**, choose **Settings → Pages → Build and deployment → Source → GitHub Actions**. Do not add a suggested template. Confirm `ukratimer.com` and Enforce HTTPS remain set. The existing [custom domain](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) is configured in Pages. Actions ignores the copied `CNAME`. Stop if settings are wrong.
5. Merge the green PR into `main`. Watch that SHA's verification, artifact upload, environment approval if configured, and deployment URL. Check the Pages deployment record. Keep the recovery ref until the release is accepted.
6. On **https://ukratimer.com** verify the certificate, HTTP-to-HTTPS redirect, `/`, `/timer-beta/`, `/home/`, `/timer/` redirect to root, `/privacy.html` and `/terms.html`. Check the network panel for correct JS/MJS and worker MIME types, icons, manifest, fonts and no missing chunks. Compare the HTML `ukra-build` with the beta worker cache suffix. Test default regular scrambles, beta scrambles and trainers.
7. In the old profile, go online and check the update notice, disabled reload during timing, saved solve and selection after accepting when idle, and the other tab's lazy trainer. Check both worker scopes and cache families in DevTools. Allow the beta controller to migrate to the unversioned script online. Reload offline and open a previously unopened trainer. Recheck after caches have had time to refresh. Record the good SHA.

## Recovery

- **Checks failed and the last site still works.** Keep it serving. Fix the issue through a verified PR or dispatch current `main` for a transient failure. If the switch failed before merging, branch publication from the unchanged, verified pre-Vite `main` remains possible.
- **First release is broken or missing.** Freeze merges, disable the custom workflow in Actions and ensure no deployments are still running or queued. Confirm the saved recovery ref still matches step 2. In **Settings → Pages**, select [Deploy from a branch](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), `recovery/pre-vite`, `/ (root)`, Save. If environment protection blocks that branch, temporarily allow only the verified recovery branch for this publication. Watch the branch Pages build and repeat the live checks against the old app. This temporarily restores the prior branch publication surface, including incidental repository files. **Never point branch publication at a Vite-era main.** A blanket revert to `6cd40d4` would also remove the deployment workflow.
- **Resume after emergency recovery.** Restore normal environment protections, re-enable verification and test the fix on a PR without merging. Switch Pages back to Actions before merging the fix or dispatching a corrected `main`. Check domain, HTTPS and both profiles again.
- **Later releases.** Revert the bad PR through a new PR against current `main`, keeping the workflow and build intact. Review the diff against the last good SHA, verify, merge and watch the new deployment. Use a forward fix if storage compatibility has changed. An old Actions rerun cannot roll back a newer tip. Never reset shared history, clear site data or force reload during a solve.

## Installed clients and replacement risk

The regular `/sw.js?v=…` controls `/` with network-first navigation. It may serve the first beta visit before the more specific `/timer-beta/` registration claims it. The pre-Vite beta also used versioned worker URLs and network-first navigation. The new beta can identify a worker at the old URL by message and migrate online. It precaches the entire build, checks its shell ID at install and serves the installed shell. Update handling waits for safe timer and save states. Each worker cleans only its own regular or beta cache prefixes and conservatively retains old assets with multiple windows. Both share `UkraTimerDB`, `cubetimer_` keys and `ukratimer-user-assets-v1`. Replacing the site cannot undo writes to those stores.

Pages replaces the artifact. Old hashes and pre-Vite files may disappear while older HTML or tabs still refer to them. The observed `Cache-Control: max-age=600` is no guarantee of synchronized expiry. Uncontrolled tabs, evicted caches, interrupted installs and rapid rollback can see failed requests or lazy imports. A local rapid rollback produced transient hashed asset 404s before the tab switched controllers. A settled upgrade and rollback retained a synthetic solve offline. There is no guarantee of atomic updates or uninterrupted service. Allow caches to refresh, finish solves and saves, bring tabs online and accept updates when idle. If needed, close other idle tabs and reopen online. Preserve user data. Investigate repeated real failures before adding asset retention.
