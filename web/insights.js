// Read-only tools for installed copies. Only local UI preferences are written.
'use strict';
(() => {
  const projectName = (id) =>
    id ? projectData.find((p) => p.id === id)?.name || 'Unknown project' : 'Personal';
  const agentNames = (row) => row.harnesses.map(harnessLabel).join(', ');
  const pathLine = (path) => `<code class="insight-path">${esc(path)}</code>`;
  const fingerprint = (row) => row.fingerprint.slice(0, 12);
  const inScope = (row, project) => !row.project || row.project === project;
  const heading = (title, count) => `<h3>${esc(title)} <span>${count}</span></h3>`;

  // Bind listeners to this instance of the dialog. A slow response must never
  // replace the next dialog, restore a dismissed one or change another project.
  function panel(title, html) {
    showDialog(
      dialogHeader(title) +
        `<section class="insights">${html}<p id="form-message" role="alert"></p></section>`,
    );
    return modal.querySelector('.insights');
  }
  const current = (box) => box.isConnected && modal.open;
  function report(box, error) {
    if (!current(box)) return;
    const field = box.querySelector('#form-message');
    field.className = 'form-error';
    field.textContent = error.message;
  }
  function onAction(box, element, action, eventName = 'click') {
    element.addEventListener(eventName, async (event) => {
      if (element.disabled) return;
      box.querySelector('#form-message').textContent = '';
      element.disabled = true;
      try {
        await action(event);
      } catch (error) {
        report(box, error);
      } finally {
        element.disabled = false;
      }
    });
  }

  // Use the catalog's compatibility list, which includes custom roots and aliases.
  // The catalog currently lists direct children, not a live agent session.
  const rules = {
    codex: 'Codex checks up to six levels, including folders inside a skill.',
    claude:
      'Claude Code checks direct children of each skills folder. A nested project may have a separate skills folder.',
    cursor:
      'Cursor checks up to ten levels, including folders inside a skill. It skips hidden folders, node_modules, __pycache__, dist and build.',
    opencode:
      'OpenCode V2 checks up to six levels. It stops at the first SKILL.md on a path and skips hidden folders and node_modules.',
  };
  async function visibility() {
    const agent = projectSelection
      ? projectAgent
      : harnessFilter === 'all'
        ? 'codex'
        : harnessFilter;
    const box = panel(
      'Agent visibility',
      `<div class="insight-pair"><label>Workspace<select id="visibility-scope"><option value="">Personal</option>${projectData.map((p) => `<option value="${esc(p.id)}" ${p.id === projectSelection ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label>Agent<select id="visibility-agent">${agentOptions(agent)}</select></label></div>
      <p id="visibility-rule"></p>
      <input type="search" id="visibility-search" aria-label="Filter copies by name or folder" placeholder="Find a skill or folder">
      <div id="visibility-results" aria-live="polite">Reading registered folders…</div>`,
    );
    const scope = box.querySelector('#visibility-scope'),
      picker = box.querySelector('#visibility-agent'),
      search = box.querySelector('#visibility-search');
    try {
      const catalog = await api('/api/skills');
      if (!current(box)) return;
      const locations = new Map(manageData.installed.map((row) => [row.id, row.location]));
      const folder = (row) => locations.get(row.id) || row.library;
      function paint() {
        const project = scope.value,
          agent = picker.value;
        const unavailable = project && !projectData.find((p) => p.id === project)?.available;
        const rows = catalog.skills.filter((row) => inScope(row, project));
        const matches = (row) =>
          row.harnesses.includes(agent) && !row.error && !(row.project && unavailable);
        const eligible = rows.filter(matches);
        const query = search.value.trim().toLowerCase();
        const visible = (row) =>
          !query ||
          [row.name, folder(row), projectName(row.project)].some((value) =>
            value.toLowerCase().includes(query),
          );
        const shown = eligible.filter(visible);
        const count = new Map();
        for (const row of eligible) count.set(row.name, (count.get(row.name) || 0) + 1);
        const skipped = rows.filter((row) => !matches(row) && visible(row));
        const describe = (row, reason) =>
          `<li><strong>${esc(row.name)}</strong> · ${esc(projectName(row.project))}${pathLine(folder(row))}<p>${esc(reason)}</p></li>`;
        const conflicts = shown.filter((row) => count.get(row.name) > 1);
        shown.sort((a, b) => count.get(b.name) - count.get(a.name));
        const unverified = catalog.libraries.filter((lib) => !lib.exists).map((lib) => lib.path);
        box.querySelector('#visibility-rule').textContent = rules[agent];
        box.querySelector('#visibility-results').innerHTML = `
          ${unavailable ? '<p class="insight-warn">Project unavailable. Only personal copies can be checked.</p>' : ''}
          <p>Showing direct children of registered folders${project ? ' and personal libraries' : ''}. Compatibility comes from folder rules. Nested skills, third-party settings, precedence and actual agent choice cannot be verified here.</p>
          ${conflicts.length ? `<p class="insight-warn">${conflicts.length} copies with name conflicts. Check which folder your agent uses.</p>` : ''}
          ${heading('Likely visible', shown.length)}<ul>${shown.map((row) => describe(row, `${count.get(row.name) > 1 ? 'Name conflict · ' : ''}${row.invocationLabel} · Folder supports ${agentNames(row)}`)).join('')}</ul>
          <details><summary>Skipped copies · ${skipped.length}</summary><ul>${skipped.map((row) => describe(row, row.error || (row.project && unavailable ? 'Project unavailable' : 'Folder supports ' + agentNames(row)))).join('')}</ul></details>
          <details><summary>Unavailable folders and scan notes · All libraries · ${unverified.length + catalog.errors.length}</summary><ul>${[...unverified, ...catalog.errors].map((note) => `<li>${esc(note)}</li>`).join('')}</ul></details>`;
      }
      picker.onchange = scope.onchange = search.oninput = paint;
      paint();
    } catch (error) {
      box.querySelector('#visibility-results').textContent = '';
      report(box, error);
    }
  }

  // Acknowledgement belongs to two exact folders and two exact file states.
  const differenceKey = 'insights.differences';
  let pairs = [];
  const notify = () => window.dispatchEvent(new Event('skilldesk-insights'));
  const loadPairs = async () => {
    const value = await deskStore.get(differenceKey);
    if (
      value !== null &&
      (!Array.isArray(value) ||
        value.some(
          (pair) =>
            !Array.isArray(pair) ||
            pair.length !== 2 ||
            pair.some((entry) => !entry?.location || !entry.fingerprint),
        ))
    )
      throw Error('Saved differences could not be read.');
    pairs = value || [];
  };
  window.addEventListener('DOMContentLoaded', () => {
    loadPairs()
      .then(() => {
        if (pairs.length) notify();
      })
      .catch((e) => toast(e.message));
    if (manageData.installed.length) observe(manageData.installed);
  });
  const peers = (row) =>
    manageData.installed.filter(
      (other) =>
        other.name === row.name &&
        other.location !== row.location &&
        other.fingerprint !== row.fingerprint,
    );
  const includesPair = (pair, a, b) =>
    pair.some((x) => x.location === a.location) && pair.some((x) => x.location === b.location);
  const reviewed = (a, b) =>
    pairs.some(
      (pair) =>
        includesPair(pair, a, b) &&
        [a, b].every((row) =>
          pair.some((x) => x.location === row.location && x.fingerprint === row.fingerprint),
        ),
    );
  const intentional = (row) => {
    if (!pairs.length) return false;
    const others = peers(row);
    return !!others.length && others.every((other) => reviewed(row, other));
  };
  async function difference(row, otherId) {
    const others = peers(row);
    if (!others.length)
      return panel(
        'Intentional differences',
        '<p>No differing copies with this name were found.</p>',
      );
    const describe = (row) =>
      `<strong>${esc(projectName(row.project))} · ${esc(agentNames(row))}</strong>${pathLine(row.location)}<p>Fingerprint ${esc(fingerprint(row))}</p>`;
    const box = panel(
      'Intentional differences',
      `
      <p>Keep these variants of <strong>${esc(row.name)}</strong>. This marks only this pair. Changes to either copy will need another review. Neither folder will be modified.</p>
      ${describe(row)}
      <label ${others.length === 1 ? 'class="visually-hidden"' : ''}>Other copy<select ${others.length === 1 ? 'disabled' : ''} id="difference-peer">${others.map((r) => `<option value="${esc(r.id)}" ${r.id === otherId ? 'selected' : ''}>${esc(r.location)}</option>`).join('')}</select></label>
      <div id="difference-status" aria-live="polite">Checking fingerprints…</div>
      <div class="insight-actions"><button disabled class="button primary" id="mark-difference">Mark as intentional</button><button class="button" data-compare-copies="${esc(row.id)}">Compare copies</button></div>`,
    );
    try {
      await loadPairs();
    } catch (error) {
      report(box, error);
      return;
    }
    if (!current(box)) return;
    const picker = box.querySelector('#difference-peer'),
      button = box.querySelector('#mark-difference');
    const peer = () => others.find((other) => other.id === picker.value);
    function paint() {
      const other = peer(),
        marked = reviewed(row, other);
      const state = marked
        ? 'Intentional difference'
        : pairs.some((p) => includesPair(p, row, other))
          ? 'Files changed since your last review'
          : 'Not yet reviewed';
      box.querySelector('#difference-status').innerHTML =
        describe(other) + `<p class="insight-warn">${state}</p>`;
      button.textContent = marked ? 'Remove mark' : 'Mark as intentional';
      button.disabled = false;
    }
    picker.onchange = paint;
    paint();
    onAction(box, button, async () => {
      const other = peer(),
        remove = reviewed(row, other);
      picker.disabled = true;
      try {
        const fresh = await api('/api/manage');
        if (!current(box)) return;
        if (
          ![row, other].every((r) =>
            fresh.installed.some(
              (x) =>
                x.location === r.location && x.fingerprint === r.fingerprint && x.name === r.name,
            ),
          )
        )
          throw Error('A copy changed. Close this window and review the new files.');
        const next = pairs.filter((pair) => !includesPair(pair, row, other));
        if (!remove)
          next.push([row, other].map(({ location, fingerprint }) => ({ location, fingerprint })));
        await deskStore.set(differenceKey, next);
        pairs = next;
        notify();
        paint();
      } finally {
        picker.disabled = others.length === 1;
      }
    });
  }

  // Never export absolute paths, notes, instructions, arbitrary origin strings
  // or request history. GitHub paths must be relative to a recorded repository.
  const kinds = [
    'User Created',
    'Repo Installed',
    'Markdown Imported',
    'Harness Copy',
    'Package Imported',
    'Existing',
  ];
  const validName = (name) =>
    typeof name === 'string' && name.length <= 63 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
  function validOrigin(origin) {
    return (
      typeof origin?.repo === 'string' &&
      /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(origin.repo) &&
      typeof origin.commit === 'string' &&
      /^[a-z0-9._-]{1,128}$/i.test(origin.commit) &&
      typeof origin.path === 'string' &&
      origin.path.length <= 700 &&
      !/[\\:\x00-\x1f]/.test(origin.path) &&
      !origin.path.startsWith('/') &&
      !origin.path.split('/').includes('..')
    );
  }
  function kitEntry(row) {
    const copy = {
      name: row.name,
      agents: [...row.harnesses].sort(),
      kind: kinds.includes(row.kind) ? row.kind : 'Existing',
      fingerprint: row.fingerprint,
    };
    if (validOrigin(row.upstream)) {
      const { repo, commit, path } = row.upstream;
      copy.origin = { repo, commit, path };
    }
    return copy;
  }
  const maxKit = 2000000;
  function readKit(value) {
    if (
      value?.format !== 'skill-desk-kit' ||
      value.version !== 1 ||
      !Array.isArray(value.copies) ||
      value.copies.length > 2000
    )
      throw Error('Choose a version 1 Skill-Desk kit with up to 2,000 copies.');
    for (const copy of value.copies) {
      if (
        !validName(copy?.name) ||
        !Array.isArray(copy.agents) ||
        !copy.agents.length ||
        copy.agents.some(
          (agent) => typeof agent !== 'string' || !Object.hasOwn(agentLabels, agent),
        ) ||
        new Set(copy.agents).size !== copy.agents.length ||
        !kinds.includes(copy.kind) ||
        typeof copy.fingerprint !== 'string' ||
        !/^[a-f0-9]{64}$/.test(copy.fingerprint) ||
        (copy.origin !== undefined && !validOrigin(copy.origin))
      )
        throw Error('Invalid kit entry. Check its skill name, agents, source and fingerprint.');
    }
    return value.copies;
  }
  const originText = (copy) =>
    copy.origin ? `${copy.origin.repo} · ${copy.origin.path} @ ${copy.origin.commit}` : copy.kind;
  function kitComparison(expected, current) {
    const remaining = [...current];
    const compare = (a, b) =>
      a.name === b.name &&
      a.agents.length === b.agents.length &&
      a.agents.every((agent) => b.agents.includes(agent));
    function take(predicate) {
      const i = remaining.findIndex(predicate);
      return i === -1 ? null : remaining.splice(i, 1)[0];
    }
    // Consume exact copies first. An unmatched expectation must never claim
    // the same local installation as another item in the manifest.
    const results = expected.map((copy) => ({
      copy,
      found: take(
        (row) =>
          compare(copy, row) &&
          copy.fingerprint === row.fingerprint &&
          originText(copy) === originText(row),
      ),
    }));
    for (const result of results) {
      const { copy } = result;
      if (result.found) result.status = 'Matches';
      else {
        result.found = take((row) => compare(copy, row));
        result.status = result.found ? 'Different' : 'Missing';
      }
    }
    results.sort((a, b) => Number(a.status === 'Matches') - Number(b.status === 'Matches'));
    return results;
  }
  function kit() {
    const project = projectSelection;
    const rows = manageData.installed.filter((r) => (r.project || '') === project);
    const copies = rows.filter((r) => !r.error && validName(r.name)).map(kitEntry);
    const payload = JSON.stringify({ format: 'skill-desk-kit', version: 1, copies }, null, 2);
    const available = !project || projectData.some((p) => p.id === project && p.available);
    const allowed =
      available && copies.length && copies.length <= 2000 && new Blob([payload]).size <= maxKit;
    const describe = (copy) =>
      `<strong>${esc(copy.name)}</strong> · ${esc(copy.agents.map(harnessLabel).join(', '))}${pathLine(originText(copy))}<p>Fingerprint ${esc(fingerprint(copy))}</p>`;
    const box = panel(
      'Project kit',
      `
      <p><strong>${esc(projectName(project))}</strong> · ${copies.length} eligible copies${rows.length === copies.length ? '' : ` · ${rows.length - copies.length} skipped for invalid metadata`}</p>
      <p>Share expected names, agent compatibility, file fingerprints and recorded GitHub revisions. Review repository names before sharing. No skill files or local paths are included.</p>
      ${!available ? '<p class="insight-warn">Reconnect this project before reviewing a kit.</p>' : !allowed && copies.length ? '<p class="insight-warn">This scope exceeds 2,000 copies or 2 MB.</p>' : ''}
      <details><summary>Review manifest</summary><pre class="skill-preview">${esc(payload)}</pre></details>
      <div class="insight-actions"><button class="button" id="kit-download" ${allowed ? '' : 'disabled'}>Download kit</button></div>
      <h3>Compare a kit</h3><p>Check this workspace without downloading skills or installing anything. Different folder separators or links can affect fingerprints.</p>
      <label>Kit file · JSON · Up to 2 MB<input id="kit-file" type="file" accept=".json,application/json" ${available ? '' : 'disabled'}></label>
      <div id="kit-preview" aria-live="polite"></div>`,
    );
    box.querySelector('#kit-download').onclick = () =>
      maintTextDownload('skill-desk-kit.json', payload);
    const input = box.querySelector('#kit-file'),
      preview = box.querySelector('#kit-preview');
    onAction(
      box,
      input,
      async () => {
        const file = input.files[0];
        preview.replaceChildren();
        input.value = '';
        if (!file) return;
        if (file.size > maxKit) throw Error('Choose a kit of up to 2 MB.');
        let kit;
        try {
          kit = JSON.parse(await file.text());
        } catch {
          throw Error('Choose a readable JSON kit.');
        }
        const expected = readKit(kit);
        const fresh = await api('/api/manage');
        if (!current(box)) return;
        const result = kitComparison(
          expected,
          fresh.installed.filter((r) => (r.project || '') === project && !r.error).map(kitEntry),
        );
        const count = (state) => result.filter((item) => item.status === state).length;
        preview.innerHTML = `<h3>${count('Missing')} missing · ${count('Different')} different · ${count('Matches')} match</h3><ul>${result.map(({ copy, status, found }) => `<li><span class="${status === 'Matches' ? 'insight-ok' : 'insight-warn'}">${status}</span> · ${describe(copy)}${status === 'Different' ? `<p>Here · ${esc(originText(found))} · ${esc(fingerprint(found))}</p>` : ''}</li>`).join('')}</ul>`;
      },
      'change',
    );
  }

  // Retain only a per-folder checkpoint and explicit review decisions. A new
  // file fingerprint or a subsequent update check reopens the relevant entry.
  const inboxKey = 'insights.inbox',
    updatesKey = 'insights.updates';
  const snapshot = (rows) =>
    rows.map(({ name, location, fingerprint }) => ({ name, location, fingerprint }));
  let firstObservation,
    savingUpdates = Promise.resolve();
  function observe(rows) {
    if (!firstObservation) {
      firstObservation = (async () => {
        if ((await deskStore.get(inboxKey)) === null)
          await deskStore.set(inboxKey, { seen: snapshot(rows), dismissed: [] });
      })().catch((error) => {
        firstObservation = null;
        toast('Could not initialize the change inbox. ' + error.message);
      });
    }
    return firstObservation;
  }
  function recordUpdates(rows) {
    const checked = Date.now();
    const checks = rows.map(({ folder, status, name }) => ({
      location: folder,
      status,
      name,
      checked,
    }));
    savingUpdates = savingUpdates
      .then(() => deskStore.set(updatesKey, checks))
      .catch((error) => toast('Could not save update results. ' + error.message));
    return savingUpdates;
  }
  const byLocation = (rows) => new Map(rows.map((row) => [row.location, row]));
  function findings(rows, state, health, checks) {
    const current = byLocation(rows),
      previous = byLocation(state.seen);
    const dismissed = new Set(state.dismissed);
    const stillPresent = new Set();
    const entries = [];
    for (const row of rows) {
      const old = previous.get(row.location);
      if (!old || old.fingerprint !== row.fingerprint)
        entries.push({
          group: 'Local changes',
          row,
          copy: row,
          message: old
            ? `Files changed · ${fingerprint(old)} → ${fingerprint(row)}`
            : 'New installation',
        });
    }
    for (const old of previous.values())
      if (!current.has(old.location))
        entries.push({
          group: 'Local changes',
          row: old,
          message: 'No longer in the library. The folder may be disconnected.',
        });
    for (const issue of health.issues) {
      if (
        issue.code &&
        !['invalid', 'reference'].includes(issue.code) &&
        issue.severity !== 'blocking'
      )
        continue;
      const copy = current.get(issue.location);
      const key = JSON.stringify([issue.location, copy?.fingerprint, issue.file, issue.message]);
      if (dismissed.has(key)) stillPresent.add(key);
      else
        entries.push({
          group: 'Files needing attention',
          row: issue,
          copy,
          key,
          message: issue.message,
        });
    }
    for (const check of checks) {
      const copy = current.get(check.location);
      const key = JSON.stringify([check.location, check.checked, check.status]);
      if (dismissed.has(key)) stillPresent.add(key);
      else if (copy)
        entries.push({
          group: 'Update checks',
          row: check,
          copy,
          key,
          message: `${check.status} · ${new Date(check.checked).toLocaleString()}`,
        });
    }
    // Expire old decisions when a fingerprint or a check changes. Never drop
    // previous records if this scan had to stop early.
    if (!health.partial) state.dismissed = [...stillPresent];
    return entries;
  }
  const groups = ['Files needing attention', 'Update checks', 'Local changes'];
  async function inbox() {
    const box = panel(
      'Change inbox',
      `<p>All libraries · Compare local files with their last reviewed state and see the latest manual update results. Checks run locally. Dismissing an item leaves your files alone.</p>
      <div class="insight-pair">
        <select id="inbox-filter" aria-label="Show findings"><option value="">All findings</option>${groups.map((group) => `<option>${group}</option>`).join('')}</select>
        <input type="search" id="inbox-search" aria-label="Filter findings by name, path or message" placeholder="Filter findings">
      </div><p id="inbox-status" role="status">Checking files and references…</p><div id="inbox-list"></div>`,
    );
    const list = box.querySelector('#inbox-list'),
      status = box.querySelector('#inbox-status'),
      filter = box.querySelector('#inbox-filter'),
      search = box.querySelector('#inbox-search');
    try {
      const { installed } = await api('/api/manage');
      await Promise.all([observe(installed), savingUpdates]);
      if (!current(box)) return;
      let [state, checks] = await deskStore.read([inboxKey, updatesKey]);
      if (
        !Array.isArray(state?.seen) ||
        !Array.isArray(state.dismissed) ||
        (checks !== null && !Array.isArray(checks))
      )
        throw Error('The inbox could not be read. Reopen it to retry.');
      let health;
      try {
        health = await maintApi('insight-health');
      } catch (error) {
        health = { issues: [], partial: true };
        report(box, error);
      }
      if (!current(box)) return;
      const items = findings(installed, state, health, checks || []);
      function paint() {
        const query = search.value.trim().toLowerCase();
        const visible = items.filter(
          ({ row, group, message }) =>
            (!filter.value || filter.value === group) &&
            (!query ||
              [row.name, row.location, message].some((value) =>
                value.toLowerCase().includes(query),
              )),
        );
        status.textContent =
          (items.length
            ? `${visible.length === items.length ? '' : visible.length + ' of '}${items.length} to review`
            : 'Nothing waiting for review.') +
          (health.partial ? ' Some files could not be checked.' : '');
        list.innerHTML = groups
          .map((group) => {
            const section = visible.filter((entry) => entry.group === group);
            if (!section.length) return '';
            return (
              heading(group, section.length) +
              '<ul>' +
              section
                .map((entry) => {
                  const { row, message, copy } = entry;
                  return `<li><div class="insight-line"><strong>${esc(row.name)}</strong><button class="text-link" data-dismiss-insight="${items.indexOf(entry)}" aria-label="Dismiss ${esc(row.name)} · ${esc(group)}">Dismiss</button></div>
              ${pathLine(row.location)}<p>${esc(message)}</p>${copy ? (group === 'Update checks' ? `<button class="text-link" data-origin-review="${esc(copy.id)}">Review updates</button>` : `<button class="text-link" data-maint-quality="${esc(copy.id)}">Check quality</button>`) : ''}</li>`;
                })
                .join('') +
              '</ul>'
            );
          })
          .join('');
      }
      filter.onchange = search.oninput = paint;
      paint();
      list.onclick = async (event) => {
        const button = event.target.closest('[data-dismiss-insight]');
        if (!button || button.disabled) return;
        const controls = [...list.querySelectorAll('[data-dismiss-insight]')];
        const position = controls.indexOf(button),
          index = Number(button.dataset.dismissInsight);
        const { key, row, copy } = items[index];
        filter.disabled = search.disabled = true;
        controls.forEach((b) => (b.disabled = true));
        try {
          const next = { ...state };
          if (key) next.dismissed = [...state.dismissed, key];
          else {
            next.seen = state.seen.filter((old) => old.location !== row.location);
            if (copy) next.seen.push(...snapshot([copy]));
          }
          await deskStore.set(inboxKey, next);
          state = next;
          items.splice(index, 1);
          if (!current(box)) return;
          paint();
          const remaining = list.querySelectorAll('[data-dismiss-insight]');
          (
            remaining[position] ||
            remaining[position - 1] ||
            modal.querySelector('#close-dialog')
          )?.focus();
        } catch (error) {
          report(box, error);
          controls.forEach((b) => (b.disabled = false));
        } finally {
          filter.disabled = search.disabled = false;
        }
      };
    } catch (error) {
      status.textContent = '';
      report(box, error);
    }
  }

  // Compare wording, never claims about model behavior. Avoid persisting
  // requests until the user explicitly saves their examples.
  const stopWords = new Set(
    'the and for with that this from your are can could would please you use into how some when should have help about'.split(
      ' ',
    ),
  );
  function words(text) {
    return new Set(
      (
        text
          .normalize('NFKC')
          .toLowerCase()
          .match(/[\p{L}\p{N}]+/gu) || []
      ).filter((word) => !stopWords.has(word) && word.length > 1),
    );
  }
  function evaluateExamples(row, examples) {
    const candidates = manageData.installed.filter(
      (candidate) =>
        candidate.id === row.id ||
        (!candidate.error &&
          inScope(candidate, row.project || projectSelection) &&
          candidate.harnesses.some((agent) => row.harnesses.includes(agent))),
    );
    const terms = candidates.map((item) => ({
      item,
      set: words(item.name + ' ' + item.description),
    }));
    return examples
      .map(({ text, wanted }) => {
        const request = [...words(text)];
        const scored = terms.map(({ item, set }) => ({
          item,
          overlap: request.filter((word) => set.has(word)),
        }));
        const chosen = scored.find((candidate) => candidate.item.id === row.id);
        if (!chosen) throw Error('The skill changed. Reopen the test.');
        const others = scored
          .filter((candidate) => candidate !== chosen && candidate.overlap.length)
          .sort((a, b) => b.overlap.length - a.overlap.length)
          .slice(0, 2);
        const score = chosen.overlap.length,
          best = others[0]?.overlap.length || 0;
        const needsReview = !request.length || (wanted ? score <= best : score > 0);
        return `<li><span class="${needsReview ? 'insight-warn' : 'insight-ok'}">${needsReview ? 'Review' : 'As expected'}</span> · ${wanted ? 'Should match' : 'Should not match'}
        <p><strong>${esc(text)}</strong></p><p>${score} of ${request.length} terms overlap${score ? ' · ' + esc(chosen.overlap.join(', ')) : ''}</p>
        ${others.map(({ item, overlap }) => `<p>Also in ${esc(item.name)} · ${esc(agentNames(item))} · ${esc(overlap.join(', '))}</p>`).join('')}</li>`;
      })
      .join('');
  }
  async function test(row) {
    const key = 'insights.examples.' + row.id;
    const box = panel(
      'Test description',
      `<p><strong>${esc(row.name)}</strong> · ${esc(row.description)}</p>
      <p>This local heuristic counts words shared with the skill name and description. It flags ties, stronger competitors and unexpected overlaps. Agent choices can differ. No model is called.</p>
      <p>Enter up to 25 requests, one per line. Examples stay on this device only when you save them.</p>
      <div class="insight-pair"><label>Should match<textarea disabled id="test-positive" rows="4" maxlength="4000" placeholder="Review a pull request"></textarea></label>
      <label>Should not match<textarea disabled id="test-negative" rows="4" maxlength="4000" placeholder="Write release notes"></textarea></label></div>
      <div class="insight-actions"><button disabled id="test-run" class="button primary">Check wording</button><button disabled id="test-save" class="button">Save examples</button></div>
      <p id="test-message" role="status"></p><ul id="test-results"></ul>`,
    );
    const yes = box.querySelector('#test-positive'),
      no = box.querySelector('#test-negative');
    const run = box.querySelector('#test-run'),
      save = box.querySelector('#test-save'),
      message = box.querySelector('#test-message'),
      results = box.querySelector('#test-results');
    try {
      const values = await deskStore.get(key);
      if (!current(box)) return;
      yes.value = values?.yes || '';
      no.value = values?.no || '';
      yes.disabled = no.disabled = run.disabled = save.disabled = false;
      function parse() {
        const examples = [yes, no].flatMap((field) =>
          field.value
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .map((text) => ({ text, wanted: field === yes })),
        );
        if (examples.length > 25) throw Error('Use up to 25 requests in total.');
        return examples;
      }
      function update() {
        results.replaceChildren();
        message.textContent = '';
        save.textContent =
          yes.value.trim() || no.value.trim() ? 'Save examples' : 'Clear saved examples';
      }
      update();
      yes.oninput = no.oninput = update;
      onAction(box, run, () => {
        const examples = parse();
        if (!examples.length) throw Error('Enter at least one request to check.');
        results.innerHTML = evaluateExamples(row, examples);
        message.textContent = `Checked ${examples.length} request${examples.length === 1 ? '' : 's'}`;
      });
      onAction(box, save, async () => {
        const examples = parse();
        const values = { yes: yes.value, no: no.value };
        if (examples.length) await deskStore.set(key, values);
        else await deskStore.remove(key);
        if (yes.value === values.yes && no.value === values.no)
          message.textContent = examples.length
            ? 'Examples saved on this device.'
            : 'Saved examples cleared.';
      });
    } catch (error) {
      report(box, error);
    }
  }

  document.addEventListener('click', (event) => {
    const action = event.target.closest('button[data-insight]');
    if (!action) return;
    const { insight, id, other } = action.dataset;
    if (insight === 'visibility') return visibility();
    if (insight === 'kit') return kit();
    if (insight === 'inbox') return inbox();
    const row = manageData.installed.find((item) => item.id === id);
    if (!row) return toast('This copy is no longer available.');
    if (insight === 'difference') return difference(row, other);
    if (insight === 'test') return test(row);
  });
  window.SkillInsights = { intentional, observe, recordUpdates };
})();
