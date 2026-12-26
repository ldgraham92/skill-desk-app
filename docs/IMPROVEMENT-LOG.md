# Improvement log

All scenarios use temporary home directories, fake agents and synthetic content. Browser checks run against a live loopback service. Nothing in the fixtures comes from a user's library.

## 1. A shared skill points to a document outside its folder

I opened Installed after adding a skill with a linked entry point. The sidebar warned about the link, yet the list displayed the outside description. The browser test captured `PRIVATE_MARKER`. A stale instruction URL returned 200 after a valid file became a link. A second link in the optional writing guide put the same marker in a fake create request.

The list, search, name check, instruction viewer and optional creation guidance now resolve documents inside the real skill directory. The viewer rechecks on every read. A broken optional guide is omitted. I kept linked skill directories working and ruled out automatic deletion or rewriting of links.

The HTTP regression now checks a 404, absence of the marker and retention of legitimate guidance. The 390 px browser run showed the repaired description in the list and details after I replaced only the link. The outside file stayed byte-identical. Catalog, import and HTTP checks passed. During review I included cyclic directory links in the error handling.
