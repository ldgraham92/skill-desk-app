# How local sync works

The desktop app starts a bundled Python service on the loopback interface. Keep it running to see changes to files in the library. There is no remote sync account. Closing the service leaves installed files where the agents discover them.

## Where to look

On Windows, `~` means the user profile. On macOS and Linux it means the home folder. Configured agent directories take precedence.

| Library | Personal directory | Directory in a registered Git project |
| --- | --- | --- |
| Shared | `~/.agents/skills` | `.agents/skills` for Codex |
| Codex | `~/.codex/skills` | `.agents/skills` |
| Claude Code | `~/.claude/skills` | `.claude/skills` |
| OpenCode | `~/.config/opencode/skills` | `.opencode/skills` |
| Cursor | `~/.cursor/skills` | `.cursor/skills` |

Skill-Desk respects `CODEX_HOME`, `CLAUDE_CONFIG_DIR` and `XDG_CONFIG_HOME`. Use **Manage skills → Add project** for a repository. Project skills can be committed and shared by your team. Skill-Desk never commits them for you.

Create a folder with a UTF-8 `SKILL.md` directly below a library. Save your changes in an editor. The service watches files, linked skill targets and the parents of missing libraries, then notifies the page. Invalid instructions appear with a reason. A UTF-8 byte order mark is accepted. If a library disappears, reconnect the drive or use **Maintenance** to reconnect a project.

## What a refresh changes

A refresh reads local metadata and cached descriptions. Oversized, unreadable or external supporting documents are excluded from description requests. Changes to excluded local documents still affect the cache. The app shows exclusions in the skill details. Review the files before enabling any AI descriptions.

Links to the same real folder appear once. Independent copies stay separate. Agent compatibility rules can make multiple copies visible to one agent. Check their locations before choosing **Sync copies**. Review the file differences including policy files, then select the copies to replace. No edit propagates automatically.

**Remove and archive** works in registered personal and project libraries. Archiving a linked skill moves the link. Use **Removed skills** to restore a copy when its original location is free. Use **Maintenance → Storage and cleanup** to review verified recovery copies at least 30 days old. Cleanup leaves archives, baselines and interrupted work in place.

## If the connection stops

The app attempts one automatic restart, then offers **Restart** and **Copy diagnostic report**. An interrupted agent request requires a fresh user action. Temporary previews may be lost in a crash. Reopen explicitly saved previews through **Add skills → Saved drafts**. Review interrupted file operations in **Maintenance** before retrying writes.

## Source checkout

After installing the [development dependencies](docs/BUILD-YOUR-OWN.md), run `python scripts/skill_desk.py --no-author` and open the printed loopback URL. Use `--root PATH` for a single library, or `--library codex`, `claude`, `opencode` or `cursor`. Set `SKILL_DESK_HOME` to separate application state. An isolated test also needs a temporary home and agent directories. The [browser fixture](docs/LOCAL-TESTING.md) sets those up with synthetic agents.
