# Local development checks

Run automated checks before testing with a signed-in agent:

```sh
.venv/bin/python -m unittest discover -s tests
npm run check
.venv/bin/python scripts/sync_ui_assets.py --check
```

The unit suite uses disposable libraries and fake provider responses. It checks history parsing, cancellation, replacement rollback, package integrity, nearby transfer recovery, project paths, and diagnostic privacy. It makes no inference requests.

## Portable desktop preview

Include `[preview]` in a draft pull request title when opening it or pushing a new commit.
After the regular installer checks, Desktop installers builds separate
`preview-windows`, `preview-macos` and `preview-linux` artifacts. Extract both the
Actions download and the ZIP inside. Open Skill-Desk Preview on macOS or launch
`Skill-Desk-Preview` beside `skilldesk-preview-service` on Windows or Linux. Linux needs
WebKitGTK 4.1 and an AppIndicator library. Platform policies may block unsigned apps.

The preview uses a separate application ID and keeps sample skills and settings
under `~/.skill-desk-preview`. The first launch creates 11 skills including two
different copies of code-review. Changes persist across launches. The preview
disables agent CLIs and app updates and blocks connecting projects, relocating
libraries and restoring backups. User-requested network operations such as
GitHub imports remain available. Use only sample data for testing.
The ordinary `installer-*` artifacts use the normal application ID and data.

## Personal desktop preview

For a personal test build, include `[personal-preview]` in the draft pull request
title. Desktop installers produces `personal-windows`, `personal-macos-arm64`
and `personal-macos-x64` ZIPs. These are separate from the sample preview and
the ordinary installers. Extract the outer Actions ZIP and its inner archive.
Open **Skill-Desk Personal Preview.app** on a Mac or **Skill-Desk-Personal.exe**
on Windows. Keep **skilldesk-personal-service.exe** beside the Windows executable.
The packaged files contain code and bundled assets only. Your own skills enter
the preview on your machine when you first open it.

These are development builds without a verified publisher. Mac previews use an
ad hoc signature for bundle integrity. No Developer ID or notarization is used.
Packaging checks the helper and the full app with strict code verification
before and after ZIP extraction. The personal preview also opens through
Launch Services with disposable data and tests transfers from the bundled helper.
These tests cannot reproduce the trust policy on a Mac receiving a download.
If macOS reports a damaged copy, stop and check the archive version and digest.
Keep system protections enabled. For a local build from reviewed source, follow
the [build prerequisites](BUILD-YOUR-OWN.md) and use the preview command below.

The preview makes a one-time local working copy in
`~/.skill-desk-personal-preview`. It reads the ordinary personal skill folders,
including agent-specific locations, and uses the local project's registration
list to copy only project skill libraries. A configured `SKILL_DESK_ROOT`
replaces default personal discovery, just as it does in the regular app. Real
project paths, preferences, recovery records, login state and conversation
history are never loaded as preview state. The preview disables agent calls,
app updates, project connections, relocation and backup restore. Review your
files before any explicit network transfer. See [Nearby sharing](NEARBY-SHARING.md).

Claude's synced skills have a separate read-only cache. On every launch the
personal preview checks the local Claude library for
`synced/<group>/<skill>/SKILL.md`. This works with an existing preview profile.
Quit the preview completely and reopen it after Claude syncs a change.
**Snapshot summary → Claude synced** shows the count for the current launch.
If the folder is temporarily unreadable, the preview flags the last saved copy.
The editable snapshot and any changes you made to it are preserved.
An explicit `SKILL_DESK_ROOT` also disables this automatic discovery.
See [Claude skills and updates](LIBRARY-MAINTENANCE.md#claude-skills).

Use **Snapshot summary** to check coverage. Top-level linked skills are copied
as ordinary directories. Internal links, junctions, hard links, caches and
common credential file names are excluded. The copy limits are 500 skills,
10,000 files, 100 MB total, 30 MB per skill and 10 MB per file. A skipped
directory tree counts as one omission. Closing and reopening keeps your
preview edits. To make a fresh snapshot, quit the preview and rename only
its profile folder. Keep the previous folder if you want its edits.

With dependencies installed, `python scripts/pack_preview.py --personal` builds
this variant. `python scripts/smoke_personal.py` exercises an approved transfer
to two independent recipients on loopback using temporary homes. Both checks
create their own synthetic data and verify the originals stay unchanged.
The offline QR reader and generator use the pinned `qr` package from `npm ci`.

## Browser checks

Install the locked Playwright dependency and its Chromium browser to match Linux CI.
On a fresh Linux machine, use `npx playwright install --with-deps chromium` to include system libraries.

```sh
npm ci
npx playwright install chromium
PLAYWRIGHT_CHANNEL=chromium .venv/bin/python tests/run_ui_smoke.py /tmp/skilldesk-ui-evidence
```

If Playwright is outside Node's module search path, set `PLAYWRIGHT_MODULE` to its installed module directory. `PLAYWRIGHT_CHANNEL` defaults to `chrome`.

The runner starts a loopback server with temporary libraries, fake agent executables, and synthetic conversation history. It patches the fixture process's home-directory lookup and uses a narrow environment. It never opens a native Skill-Desk window. The page displays **TEST INSTANCE · Synthetic data · Temporary libraries**. The runner removes its server and libraries on success or failure. Screenshots, check results, and error evidence remain in the supplied directory outside the repository.

The browser suite exercises history coverage, edited recommendation evidence, capabilities, diagnostics, cancellation, failure recovery, installation, replacement, project scope, unsupported history agents, keyboard focus, themes, narrow layouts, duplicate copies, and large libraries. It uses fake agents, so it does not establish live account access or current CLI compatibility.

## Packaged helper and native app

```sh
.venv/bin/python scripts/build_sidecar.py
.venv/bin/python scripts/smoke_sidecar.py
npm run desktop:dev
```

Rust must be on PATH when building. The helper smoke test uses isolated state and a temporary skill library. It exercises the packaged executable without agent inference. Native debug builds display **LOCAL DEVELOPMENT BUILD**. The `SKILL_DESK_NO_AUTHOR=1` setting suppresses automatic description authoring during local inspection; manually requested agent jobs remain available.

`SKILL_DESK_TEST_MODE=1` is reserved for synthetic QA instances. Do not leave one open for normal use.

## Manual account validation

Use a disposable skill brief to test an installed and signed-in CLI. Check readiness first. Then create a preview, inspect its destination, cancel one run, and retry. Do not include private conversation history when validating a new integration.

Cursor remains covered by mocked adapters. OpenCode also has installed-CLI tests against a local fake model; those do not establish remote model access. Live account testing needs an available model through the installed CLI. History recommendations remain limited to Codex and Claude Code. Native Windows and Linux behavior needs testing on those operating systems; cross-platform path tests on macOS do not substitute for that.

These commands do not publish a release. Version changes, signing, updater deployment, and release publishing are separate work.

## Drafts and installed OpenCode checks

The browser suite also covers editing/validation/diffs, saved draft recovery, supporting files, agent revisions, multi-agent copies, identical/diverged copies, deeper scans, filters, model discovery, connection tests, and library health.

With OpenCode V2 installed, run each optional integration check:

```sh
.venv/bin/python tests/check_opencode_local.py normal
.venv/bin/python tests/check_opencode_local.py denied
.venv/bin/python tests/check_opencode_local.py inherited
.venv/bin/python tests/check_opencode_local.py slow
.venv/bin/python tests/history_benchmark.py
```

The OpenCode checks use a loopback fake model, temporary HOME/XDG directories, synthetic global rules/plugins/MCP, and no API keys. They verify response parsing, tool denial, inherited context, retention/export/delete, and cancellation cleanup. They do not modify the user's normal OpenCode configuration. The benchmark generates and removes its own history corpus, compares an independent full reader with bounded samples, and prints aggregate measurements.

## Maintenance and recovery

The maintenance unit tests cover three-way updates, immutable pins, old-import baselines, full-folder revisions, stale windows, backup tampering, filesystem recovery, project reconnection, relocation, and saved recommendation context. The browser suite now also exercises these workflows through real controls, including a narrow supporting-file editor.

```sh
.venv/bin/python -m unittest discover -s tests
.venv/bin/python tests/maintenance_benchmark.py
.venv/bin/python tests/maintenance_stress.py 300 /tmp/skilldesk-maintenance-stress.json
.venv/bin/python tests/packaged_shutdown_smoke.py
```

The soak test uses disposable synthetic skills. It checks temporary-file cleanup each cycle, samples RSS and child processes, and records intentionally retained recovery bytes separately. The packaged shutdown test shadows Codex with a synthetic sleeping executable in its own child-process PATH. It confirms that quitting during an active job kills its descendants, rejects another concurrent job, and records interruption without persisting the prompt or replaying it.

## Actual macOS and Linux WebKit interactions

Build the helper first, then create a local debug test bundle. The bundle has a separate identifier and does not produce updater artifacts. No distribution or publisher signing is performed.

```sh
python scripts/build_sidecar.py
npm run desktop:build -- --debug --bundles app --config '{"identifier":"ca.lgraham.skilldesk.localtest","productName":"Skill-Desk Test","bundle":{"createUpdaterArtifacts":false}}'
.venv/bin/python tests/run_native_smoke.py /tmp/skilldesk-native-evidence
```

`run_native_smoke.py` launches this actual app with temporary state and a temporary library. Its debug-only JavaScript hook exercises import, supporting-file edits, installation, maintenance search, and annotations inside WebKit. It records checks and JavaScript errors, then stops the app and removes the fixture. The hook requires both a debug Rust build and explicit test environment variables. Test mode suppresses automatic update checks. Release builds have no script injection hook.

This verifies actual WebKit interactions; it does not replace manual VoiceOver testing or native Windows/Linux acceptance checks.

On Linux, CI builds the same isolated debug app with `--bundles appimage` and runs
`xvfb-run -a python tests/run_native_smoke.py <evidence-directory>`. The runner
extracts the AppImage into a temporary directory so the bundled runtime is tested
without requiring FUSE. The optimized glib regression runs separately:

```sh
python scripts/check_glib_backport.py
cargo test --locked --release --manifest-path src-tauri/Cargo.toml --test glib_variant_iter
```

For 0.4.0, the owner accepted automated Linux validation in place of hands-on
Linux acceptance. Required automated failures still block publication.
