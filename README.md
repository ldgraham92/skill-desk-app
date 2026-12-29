# Skill-Desk

Manage local skills for Codex, Claude Code, OpenCode and Cursor on Windows, macOS and Linux. You can browse, organize, import Markdown, and back up skills without an AI account.

## Get started

Check the [Releases page](https://github.com/ldgraham92/skill-desk-app/releases) for verified installers from this repository. If none is available, follow the [build guide](docs/BUILD-YOUR-OWN.md). Windows uses a setup executable, macOS uses an architecture-specific disk image, and Linux supports AppImage and Debian packages. Windows publisher signing and macOS notarization remain deferred.

Already using 0.4.0 from the former repository? Your files and settings keep their locations. The old update feed may stop working. Install the next verified release from this repository manually. Historical tags preserve the migrated source history. The separate website is outside the app checkout.

### Browse and edit

Use the left and right arrows or swipe through your installed skills. Select a cover to read the instructions, inspect files or review archived revisions. The pencil opens the editor. Use **Library → All skills** for a list or **Ctrl K** (**Command K** on Mac) to search. **Library → Projects & agents** switches library scope.

Choose **New skill** or edit an existing skill. **Write** accepts Markdown. **Preview** shows headings, lists, emphasis and code, and **Split view** shows both panes in wider windows. Embedded HTML, links and remote images remain inert. Working text is saved to **Library → Drafts** in the local profile. Wait for the saved indicator before quitting. **Review changes** shows the proposed edits and the destination. Confirm a replacement to archive the previous version. An installed name stays fixed during an edit. Synced Claude skills use **Edit a copy** and require a separate name.

**Library → Detailed view** opens all management tools, collections, project reports and advanced import options. Choose **Cover view** in its sidebar to switch back. The app remembers this choice. Both layouts see the same libraries, bookmarks and custom illustrations.

In a **Personal Preview**, look for **Local copy** at the top. The preview uses its own snapshot, keeps earlier preview edits, refreshes read-only Claude files on launch and never sends changes back to the original skill folders.

### Import from Detailed view

1. Open **Library**. Select personal libraries or add a local Git repository. Search by a phrase from the instructions, a note or a tag.
2. For an empty library, choose **Add skill → Import GitHub or Markdown**. Paste this example and choose the agent that should see it.

   ```markdown
   ---
   name: handoff-note
   description: Summarize completed work and remaining decisions at the end of a session.
   ---
   List the changes, checks run, unresolved decisions and next action. Flag uncertainties.
   ```

3. Review the files and destination. Install only after checking the instructions. Return to **Library** and choose an agent to see the exact prompt. To reverse the install, open **History** or use the skill’s actions menu to archive that copy.

## Browse and compare

- Press `/` to search, use the arrow keys and Enter to select, and press Escape to return. In narrow windows, open navigation with the menu above the list.
- Each row represents a name. Select an installed folder before editing or exporting. **Compare copies** is read-only and opens the diff immediately for a pair. **Files** previews local text up to 200 KB. **History** lists recorded installs for that copy.
- Select the illustration to preview a gallery choice or a custom PNG, JPEG, WebP or SVG up to 5 MB. Artwork is matched by name and shared by copies of that name on this computer. Imports are scaled to a PNG for display. Choose **Automatic** and save to reset. No artwork is added to the skill or package.
- Choose **Manage copies** for individual folder checkboxes and batch reviews. Find archived copies in **Library tools**. The Library and this view share the same search and filters.

GitHub imports require Git. The app resolves tree and file links, including branch names with slashes. When a repository has invalid entries or more than 30 skills, search the list and preview up to 30 valid entries at once. You can also browse bundled collections, [import packages](docs/SKILL-PACKAGES.md) or [transfer them directly between devices](docs/NEARBY-SHARING.md).

## Quick actions

- Press **Ctrl+K** on Windows or Linux, **⌘K** on macOS, or open **Quick switcher** from the tray. Type a skill name and use the arrow keys to check the agent, folder and prompt before pressing Enter.
- Choose **Prompt template** in the skill actions menu. For example, save `{{skill}} Review {{branch}} for {{focus area}}.` The command follows the selected agent. Templates are local to this copy. The fields you fill in are used only for the copy operation.
- Drop a folder containing `SKILL.md`, a Markdown file or a Skill-Desk package. You can also paste a GitHub link outside a text field or use **Add skill → Drop or paste to import**. Check the proposed contents and destination. Dropping a file never installs it.

## Decide what leaves your machine

Installed descriptions come from skill metadata or previously cached guidance. **Settings** lets you request descriptions in bulk or opt into descriptions for newly discovered skills. The selected CLI receives eligible skill documents. These requests and AI authoring use your agent's allowance. You can pause or cancel a batch.

**For you** can sample Codex or Claude Code history. Read and edit every selected excerpt before asking for recommendations. Masking may miss secrets. **Local usage** counts explicit requests locally without sending excerpts to a model. See [agent support](docs/AGENTS-AND-MODELS.md).

## Look after your library

Open the **Change inbox** for edits and unresolved findings, **Reports → Agent visibility** to explain discovery, and **Library tools → Project kits** to compare a workspace against a portable list of expected skills. Skill actions also include local description tests and the option to acknowledge intentional differences between two copies. See the [maintenance guide](docs/LIBRARY-MAINTENANCE.md) for limits and storage details.

- Use the skill actions menu for notes, tags, quality checks and origins. Select multiple rows to save, export or review an archive. **Context estimate** shows the largest descriptions and shared terms for the chosen agent. Choose **Edit description** to open a draft. Compare and confirm the replacement to archive the previous copy.
- **Check for skill updates** checks tracked GitHub copies only on request. Review individual changes before replacing. If copies differ, **Sync copies** lets you choose the source, inspect agent-specific differences and archive each replaced copy.
- **Backup & recovery** contains backup, storage and recovery. Verify a backup before restoring, choose a new registered destination when necessary, and explicitly approve replacements. Treat exported files as private. See the [maintenance guide](docs/LIBRARY-MAINTENANCE.md).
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
