# Improvement log

All scenarios use temporary home directories, fake agents and synthetic content. Browser checks run against a live loopback service. Nothing in the fixtures comes from a user's library.

## 1. A shared skill points to a document outside its folder

I opened Installed after adding a skill with a linked entry point. The sidebar warned about the link, yet the list displayed the outside description. The browser test captured `PRIVATE_MARKER`. A stale instruction URL returned 200 after a valid file became a link. A second link in the optional writing guide put the same marker in a fake create request.

The list, search, name check, instruction viewer and optional creation guidance now resolve documents inside the real skill directory. The viewer rechecks on every read. A broken optional guide is omitted. I kept linked skill directories working and ruled out automatic deletion or rewriting of links.

The HTTP regression now checks a 404, absence of the marker and retention of legitimate guidance. The 390 px browser run showed the repaired description in the list and details after I replaced only the link. The outside file stayed byte-identical. Catalog, import and HTTP checks passed. During review I included cyclic directory links in the error handling.

## 2. Verify history scope before sharing a sample

I chose the last seven days and all projects in For you, refreshed the sample by keyboard, read the scope and discarded the sample. At 390 px, the first field ended at x=140 while the next began at x=97. The timeframe and project selection ran into their neighbors even though the page had no horizontal scrollbar. The existing project flow also captured this in history-mobile.png.

The controls now wrap using their usable width. The new browser check measures each pair of rectangles and verifies both selections. I reviewed the 390 px light and dark screenshots with about 200 entries. Each field has its own space, including the refresh action. I removed the conflicting smaller-screen rule and kept the labels and text size. Shortening the scope label could hide which projects are included.

## 3. Back up the first skill after a fresh start

I cleared fixture preferences, went through the five tour steps by keyboard, pasted Markdown, reviewed and installed into an empty library and reopened the app. What’s new appeared on the next launch. Its recovery card said to use Maintain library in Add skills. That menu entry no longer exists. The single item also showed as “1 skills” in All skills.

The card now names the current location and opens Maintenance directly. The list uses the singular for one match. The browser assertion caught the obsolete link before the change. Afterward I followed the link to Backup and restore, returned to Installed, searched for a phrase inside the first skill and opened it. The imported bytes matched and no agent request occurred. The scripted run took 1.84 seconds, excluding human reading time. A second run used a narrow window with about 200 entries. I kept the tour and release notice available and left the app version unchanged.

## 4. Return to the same copy by keyboard

I opened the last Installed copy in a roughly 200-entry library and pressed Escape. The browser test found focus on Settings & AI instead of the selected agent copy. Redrawing the list removed the original button. The first Linux browser CI run also caught the Maintenance assertion inspecting a detached button after the browser's default Escape handling.

Installed rows now give the existing focus restoration code an ID based on the catalog key. Actions inside a row can return to its name. After the dialog's close event, both the last-copy and Maintenance checks pass at 390 px. I kept the redraw so edits remain visible and kept the exact focus assertions, waiting for the actual event rather than adding a delay.

## 5. Repair an invalid Markdown import

With an empty library I pasted instructions missing a description and chose Claude Code. The error named the missing field. Edit inputs preserved the exact draft and destination. Nothing appeared on disk until I reviewed the corrected preview and installed. The installed bytes matched the corrected text and the shared library stayed empty. The loopback trace contained two imports, one install and one preview discard. No change was warranted. An automatic retry would have repeated invalid input.

At this checkpoint I reviewed the cumulative changes across the service, browser, packaging and documentation, including the competing focus handlers, duplicate navigation, storage retention and destination checks. The original archive, digest and approval rules remain in use. The check set included source and formatting checks, Python tests with package encoding warnings treated as errors, Chromium, frozen service and transfer smoke tests, and native Linux checks.

## 6. Review four diverged copies among 304 skills

I divided 300 skills across all four agent libraries and added a shared name in each. Installed showed 304 entries in 2.14 seconds including data creation. Search narrowed the list to four. I chose Codex as the source, reviewed removal of a Claude hint and a Cursor policy, and approved only the Cursor change. One replacement ran. Its archive contained the exact policy bytes. The Claude hint and two other libraries stayed intact. The browser reported no errors. No extra sync controls or automatic propagation were needed.

## 7. Move a version 1 backup to a different home

I exported two skills from a separate temporary home, then opened the archive in a fresh running app. Both checkboxes were disabled until mapping. The first choice, Cursor, already contained local edits. Replacement stayed unchecked. I changed the destination to Claude Code and restored only that item. The Unicode notes matched, Cursor retained its local edits, the second skill stayed uninstalled and the list showed the differing copies. No automatic mapping was needed.

## Stopping point

Cycles 5, 6 and 7 were three different situations in a row with no further reproducible issue worth a change. I stopped there. I found no need to propose accounts, hosting, telemetry, paid dependencies, a UI rewrite, a rename, a licensing change or a feature removal.
