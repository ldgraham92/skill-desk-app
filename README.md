# Skill-Desk

Manage local skills for Codex, Claude Code, OpenCode and Cursor on Windows, macOS and Linux. You can browse, organize, import Markdown, and back up skills without an AI account.

## Get started

Check the [Releases page](https://github.com/ldgraham92/skill-desk-app/releases) for verified installers from this repository. If none is available, follow the [build guide](docs/BUILD-YOUR-OWN.md). Windows uses a setup executable, macOS uses an architecture-specific disk image, and Linux supports AppImage and Debian packages. Windows publisher signing and macOS notarization remain deferred.

Already using 0.4.0 from the former repository? Your files and settings keep their locations. The old update feed may stop working. Install the next verified release from this repository manually. Historical tags preserve the migrated source history. The separate website is outside the app checkout.

1. Open **Manage skills → Installed**. Select personal libraries or add a local Git repository. Search by a phrase from the instructions, a note or a tag.
2. For an empty library, choose **Add skills → Import from GitHub or Markdown**. Paste this example and choose the agent that should see it.

   ```markdown
   ---
   name: handoff-note
   description: Summarize completed work and remaining decisions at the end of a session.
   ---
   List the changes, checks run, unresolved decisions and next action. Flag uncertainties.
   ```

3. Review the files and destination. Install only after checking the instructions. Return to **All skills** to copy a starter prompt. To reverse the install, open **Installation history** or use the row menu to archive the copy.

GitHub imports require Git. The app resolves tree and file links, including branch names with slashes. When a repository has invalid entries or more than 30 skills, search the list and preview up to 30 valid entries at once. You can also browse bundled collections, [import packages](docs/SKILL-PACKAGES.md) or [transfer them directly between devices](docs/NEARBY-SHARING.md).

## Decide what leaves your machine

Installed descriptions come from skill metadata or previously cached guidance. **Settings & AI** lets you request descriptions in bulk or opt into descriptions for newly discovered skills. The selected CLI receives eligible skill documents. These requests and AI authoring use your agent's allowance. You can pause or cancel a batch.

**For you** can sample Codex or Claude Code history. Read and edit every selected excerpt before asking for recommendations. Masking may miss secrets. **Local usage** counts explicit requests locally without sending excerpts to a model. See [agent support](docs/AGENTS-AND-MODELS.md).

## Look after your library

- Use the Installed row menu for notes, tags, quality checks and origins. Select multiple rows to favorite, export or review an archive. **Context estimate** shows the largest descriptions and shared terms for the chosen agent. Choose **Edit description** to open a draft. Compare and confirm the replacement to archive the previous copy.
- **Check for skill updates** checks tracked GitHub copies only on request. Review individual changes before replacing. If copies differ, **Sync copies** lets you choose the source, inspect agent-specific differences and archive each replaced copy.
- **Maintenance** contains backup, storage and recovery. Verify a backup before restoring, choose a new registered destination when necessary, and explicitly approve replacements. Treat exported files as private. See the [maintenance guide](docs/LIBRARY-MAINTENANCE.md).
- Save applied draft edits before leaving. If a job or unsaved preview remains, closing or updating offers a choice. The tray can hide the app. Installed skills work after the app quits.

## Development

This branch builds on the [0.4.0 changes](CHANGELOG.md), including editable drafts, GitHub comparisons and workspace backups. Some features described here require a build from this branch.

With Python, Node and the [platform prerequisites](DESKTOP.md) installed, create a virtual environment with `python -m venv .venv`. Activate it in your shell, then run the following commands.

```sh
python -m pip install -r requirements-build.txt
npm ci
npm run check
python -m unittest discover -s tests
npm run build
python scripts/smoke_sidecar.py
```

See [local sync](LIVE-SYNC.md), [test fixtures](docs/LOCAL-TESTING.md), [architecture](docs/ARCHITECTURE.md), [contributing](CONTRIBUTING.md), [security reporting](SECURITY.md), [updates](docs/UPDATES.md) and the [release process](docs/RELEASING.md).

## License and attribution

Skill-Desk is [MIT licensed](LICENSE). See the [PStack notice](PSTACK-LICENSE.txt) and [cryptography notices](licenses/cryptography/LICENSE). Imported and bundled third-party skills retain their own licenses.
