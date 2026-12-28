# Library maintenance

Use **Library** to select a skill, **Manage copies** to select folders for batch actions and **Backup & recovery** for storage, backup and recovery.

## Choose artwork

Select a skill and click the illustration beside its title. Search the gallery, select an illustration and choose **Save artwork**. To undo a custom choice, select **Automatic** and save again.

Automatic matching uses words in the skill name. For example, `code-review` gets the review icon in the list and a matching drawing in the detail pane. An unknown name gets a generic illustration. Matching runs locally and needs no model or network. The list stays still. The detail illustration respects the system’s reduced motion preference.

**Choose image** accepts PNG, JPEG, WebP and SVG files up to 5 MB and 24 megapixels. Skill-Desk previews a static PNG with a longest side of at most 384 pixels. Saving changes the artwork for every copy with that name on this computer. The original image and skill files stay untouched.

## Check what an agent can see

Open **Reports → Agent visibility**. Pick a project and agent to see compatible copies, conflicting names and skipped folders. The list uses the currently registered top-level skills. The discovery notes explain how deeper folders may differ. Only a running agent can determine its actual session selection.

For a skill with divergent copies, choose **Compare copies**. To keep a deliberate variation, choose **Review intentional differences** from skill actions and check the pair before marking it. Editing either file tree invalidates that acknowledgement. Neither folder is changed.

## Keep track of a workspace

- **Change inbox** compares the current library with your local baseline and includes broken references and the latest user-requested update results. Dismiss a finding after review. A further edit or check can bring it back.
- **Library tools → Project kits** saves a portable JSON manifest with expected skill names, agent compatibility, fingerprints and known repository revisions. Inspect repository names before sharing. Open a kit in another workspace to compare what is missing or different. Imports and replacements remain separate reviewed operations.
- **Test description** in the skill actions menu compares sample requests with the wording of nearby descriptions. It estimates overlap locally. It cannot predict model choices. Save examples explicitly to reuse them.

Artwork, prompt templates, inbox state, review marks and saved examples stay in the local Skill-Desk state directory under `desk-preferences`. They are separate from skill packages and workspace backups.

## Claude skills

Under **Personal → Claude Code**, look for the **Claude synced** label. Skill-Desk reads local files at `~/.claude/skills/synced/<group>/<skill>/SKILL.md` and respects `CLAUDE_CONFIG_DIR`. On Windows, the default folder is `%USERPROFILE%\.claude\skills\synced`. An empty folder means there are no local skills to show there. This scan does not sign in to Claude or fetch account data.

Claude manages these files. You can read them, save a bookmark, or choose **Duplicate as new skill** to edit a separate named copy. Edits to a duplicate stay independent. The normal app follows local sync changes. The personal preview refreshes its read-only copies on launch.

If you have an exported file, **Add skill → Import Claude exports…** accepts up to 30 ZIP, .skill or Markdown files at a time. Choose a complete archive to include supporting files. Review the selected skills and destination before installing. This makes separate editable copies.

For a skill installed this way, open **… → Origin and updates → Choose newer export**. Choose a full export of the same skill. Review file changes and resolve any conflicts, then prepare the draft and compare before replacing. A Markdown file alone cannot update an export with supporting files. The previous copy is archived on replacement.

## Updates and provenance

**Library tools → Check for skill updates** checks tracked GitHub imports on request. Claude exports need a newer file from you. Saving a bookmark only marks an existing skill for quick access.

Search for a skill and choose **Origin and updates**. GitHub imports record the repository, exact commit, folder, and an untouched comparison baseline. Checks download a selected revision without executing repository content. Skill-Desk compares the baseline, installed files, and upstream files. It preserves local-only edits, merges non-overlapping text edits, and asks you to resolve other conflicts file by file. Binary conflicts support choosing either copy. Custom text resolutions have a 200 KB limit.

The merged result is another draft. Compare it with the destination and explicitly replace the installed copy. Both the installed tree and incoming draft are checked again before replacement. The previous copy stays archived. **Archived revisions** opens a rollback preview through the same comparison workflow.

Pins use full immutable commit IDs. Branches and tags can be checked, then their resolved commit can be pinned. **Pin installed revision** pins the recorded import. Clearing the pin field removes the pin. An older import can establish its baseline by fetching its recorded original commit; a missing commit or ambiguous skill folder requires a new precise import.

## Draft files

Choose **Files and revisions** in a draft preview. You can add, edit, rename, or remove supporting text files, preview basic Markdown, replace text across editable files, and compare all resulting changes. A file operation creates an independent preview. The original remains available if validation fails. SKILL.md references must resolve within the draft; supporting Markdown references outside the folder are advisory findings.

Folder revisions include supporting files. Up to ten revisions are retained per draft and copied into explicitly saved drafts. Restoring a revision creates another preview. Saved templates use the same reviewed draft mechanism. Open a template from **Saved drafts**, then fork it for another agent. Draft packages export without installation.

Drafts are not silently persisted. Instruction text, file edits, and recommendation runs stay in memory unless you explicitly save or export them. Closing the app loses unsaved previews.

## Organization and checks

Maintenance search reads complete SKILL.md text, names, notes, and tags. Filters cover agent, project, origin, modification date, favorites, tags, and local collections. Searches can be saved and deleted. Notes and collection membership are stored separately from skill files and survive managed updates at the same destination.

Batch favorite and archive actions return individual results. Batch exports validate each selected skill and report rejected entries. Local collections show coverage across agents and prepare reviewed copies with conflict and compatibility findings.

Duplicate checks compare filenames and bytes. Similarity suggestions use names and overlapping description words; they do not prove equivalent behavior. Effective-context checks consider personal skills together with each selected project's skills.

Quality checks cover metadata, invocation-policy disagreements, local references, known agent fields, platform-specific paths and commands, encoding, generated files, large files, and portable filenames. Invalid skill metadata or entrypoint references block installation. Portability findings can block portable export. Other findings are advisory. Export a skill or collection report, then rerun checks after editing to see resolved findings.

The documented field checks were reviewed against [Claude Code](https://code.claude.com/docs/en/skills), [Codex](https://developers.openai.com/codex/skills), [Cursor](https://cursor.com/docs/skills), and [OpenCode V2](https://opencode.ai/v2/docs/skills). They are conservative guidance rather than runtime certification. OpenCode V2 uses `metadata.opencode/autoinvoke`; the explicit-only checkbox writes this field for verified V2 installations.

## Backup and recovery

Backups include only the selected skills, explicitly selected settings, and explicitly saved drafts. Skill backups retain upstream provenance and baselines. Workspace backups can contain private notes and local filesystem paths. Ordinary portable skill packages remain separate.

Restore verifies the manifest, checksums, path safety, file count, and expanded size before showing exact destinations. Select individual objects and explicitly permit replacing existing ones. Changed destinations or changed prepared files are rejected. Settings restoration requires an app restart before further mutations.

Filesystem transactions preserve before/after copies for installs, replacements, archives, restores, and settings restoration. **Recover interrupted work** shows incomplete operations. Recovery rechecks the reviewed destination and preserves displaced files, including newer edits. Linked-skill operations require manual link recovery from their preserved archive. Completed recovery copies are retained locally; they are not automatically deleted.

Job records contain action and status metadata, not prompts or reviewed history. After a restart, interrupted jobs are identified and old job links show a recovery message. Reopen explicitly saved drafts or re-enter unsaved authoring inputs. Agent requests are never automatically replayed.

Unreadable origin, project, or other managed state records remain intact. Affected writes fail with an explanation. Restore a verified backup or repair the preserved file; the app does not silently overwrite corrupt records.

## Reconnecting and relocating

Repository reconnection retains the project ID and its recommendation choices and notes. Path-bound origin records and skill annotations move to the new registered location. Unsaved draft destinations should be re-prepared; historical installation undo records keep their original location checks.

On macOS and other POSIX systems, managed personal-library relocation copies the library, preserves the original as a recovery copy, and leaves a directory link at the original path. This keeps agent discovery working. The reviewed link target is recorded so subsequent replacements can verify it. Project libraries remain in their repositories. Windows relocation is blocked until its directory-link workflow can be tested.

## History

History controls save exclusion paths for projects and history locations. Preview coverage explains timeframe, scope, duplicate, delegated-session, and exclusion counts. Excerpts remain editable before analysis, including manual redaction.

**Save reviewed sample locally** stores only the selected, edited excerpts after validating the active review. Saved samples can be reopened and deleted. They do not silently refresh themselves. Compare recommendation runs within the current app session to see changed suggestions and evidence fingerprints. Saved suggestions report whether installed descriptions or project notes changed and whether a same-name skill is now installed.

A metadata-only indexing experiment detected changed files without storing prompt text, but could not reconstruct excerpts without reading their contents. No persistent prompt-text index was introduced. The existing bounded standard/deep scanner remains the production reader.
