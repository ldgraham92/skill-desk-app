'use strict';
// One grouped library. Every action below receives the ID of a real installed
// copy, including when several folders declare exactly the same skill name.
const symbols = {
  inbox: 'M3 13l3-9h12l3 9v7H3zM3 13h5l2 3h4l2-3h5',
  library: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  saved: 'M5 4q0-1 1-1h12q1 0 1 1v17l-7-4-7 4z',
  discover: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16.5 7.5l-3 6-6 3 3-6z',
  star: 'M12 2Q11 11 2 12Q11 13 12 22Q13 13 22 12Q13 11 12 2Z',
  batch: 'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 18l2 2 5-5',
  edit: 'M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4',
  clock: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v6l4 2',
  report: 'M4 20V9M12 20V3M20 20v-7',
  tools: 'M3 6h18v14H3zM9 6V3h6v3M3 12h18M10 12v2h4v-2',
  backup: 'M3 3h18v5H3zM5 8v13h14V8M10 12h4',
  settings:
    'M9 4l1-2h4l1 2 3 2 2-.2 2 4-2 2v2l1 2-2 3-3-.3-2 3H10l-2-3-3 .3-2-3 1-3v-2l-2-2 2-4 3 1zM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  menu: 'M3 6h18M3 12h18M3 18h18',
  filter:
    'M2 7h5m4 0h11M2 17h11m4 0h5M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  folder: 'M2 5q0-1 1-1h6l3 3h9q1 0 1 1v11q0 1-1 1H3q-1 0-1-1z',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  codex: 'M8 3h8l5 8-5 9H8l-5-9zM8 10l3 2-3 2m5 0h3',
  claude: 'M12 2v20M2 12h20M7 3l10 18M3 7l18 10M3 17L21 7M7 21L17 3',
  cursor: 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  opencode: 'M8 6l-6 6 6 6m8-12 6 6-6 6',
  back: 'M20 12H4l7-7m-7 7 7 7',
  more: 'M4 12h.1m7.9 0h.1m7.9 0h.1',
};
function symbol(name) {
  return `<svg class="desk-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${symbols[name] || symbols.library}"/></svg>`;
}
document
  .querySelectorAll('[data-symbol]')
  .forEach((el) => el.insertAdjacentHTML('afterbegin', symbol(el.dataset.symbol)));
let panel = 'Overview',
  useAgent = '',
  filePath = '',
  lastSelected = '',
  scrollList = 0;
const drawer = matchMedia('(max-width: 940px)');
const narrow = matchMedia('(max-width: 740px)');
const isLibrary = () => ['all', 'saved'].includes(view);
function clearFilters() {
  query = $('#search').value = '';
  category = '';
  filters = {};
  librarySource = 'all';
  harnessFilter = 'all';
  checkedSkills.clear();
  try {
    localStorage.removeItem('skill-desk-harness');
  } catch {}
}
function filtered() {
  const ids = new Map(installedRows().map((row) => [row.id, row.name]));
  return skills.filter(
    (s) =>
      ids.get(s.id) === s.name &&
      (!category || s.category === category) &&
      (view !== 'saved' || saved.includes(s.id)),
  );
}
function select(id) {
  const row = skills.find((s) => s.id === id);
  if (!row) return;
  if (!scopeMatches(row)) {
    toast('Choose this skill’s project first.');
    return;
  }
  selected = id;
  try {
    history.replaceState(null, '', '#' + encodeURIComponent(id));
  } catch {}
  scrollList = $('.skill-list')?.scrollTop || 0;
  document.body.classList.add('reading');
  render();
  const target = narrow.matches ? $('#back-list') : $('.skill-row[aria-pressed=true]');
  target?.focus({ preventScroll: true });
  if (!narrow.matches) target?.scrollIntoView({ block: 'nearest' });
}
function stableBox(id, html) {
  const el = $(id);
  if (el.deskMarkup !== html) {
    el.innerHTML = html;
    el.deskMarkup = html;
  }
}
function deskHeader() {
  const scope = manageData.installed.filter(scopeMatches);
  const allNames = new Set(scope.map((s) => s.name)).size;
  const project = selectedProject();
  stableBox(
    '#desk-scope',
    `<div class="scope-line">${symbol('folder')}<select aria-label="Working in" id="project-scope"><option value="">Personal</option>${projectData.map((p) => `<option value="${esc(p.id)}" ${p.id === projectSelection ? 'selected' : ''}>${esc(p.name)}${p.available ? '' : ' · Unavailable'}</option>`).join('')}</select>
 <details class="action-menu"><summary aria-label="Project options">•••</summary><div class="action-popover"><button id="onboard-project">Add project</button><button id="manage-projects">Manage projects</button>${project && ['codex', 'claude'].includes(projectAgent) ? '<button id="edit-project-notes">Project notes</button>' : ''}</div></details></div>${project ? `<select aria-label="Project agent" id="project-agent">${agentOptions(projectAgent)}</select>` : ''}`,
  );
  $('#project-scope').value = projectSelection;
  if ($('#project-agent')) $('#project-agent').value = projectAgent;
  const showAgents = !project && (isLibrary() || manageTab === 'installed');
  stableBox(
    '#desk-agents',
    showAgents
      ? `<div class="nav desk-group"><strong>Agents</strong>${Object.entries(agentLabels)
          .map(
            ([id, name]) =>
              `<button data-agent-filter="${id}" aria-pressed="${harnessFilter === id}">${symbol(id)}${name}</button>`,
          )
          .join('')}</div>`
      : '',
  );
  const collections = [...new Set(scope.flatMap((s) => s.collections || []))].sort();
  stableBox(
    '#desk-collections',
    `<div class="nav desk-group"><strong>Collections<button data-maint-page="collections" aria-label="Manage collections">＋</button></strong>${collections.map((name) => `<button data-collection-filter="${esc(name)}" aria-pressed="${name === filters.collection}">${symbol('folder')}<span>${esc(name)}</span></button>`).join('')}</div>`,
  );
  $('#total').textContent = allNames;
  $('#show-removed').textContent =
    'Archived skills' + (manageData.archived.length ? ' · ' + manageData.archived.length : '');
  const sources = [...new Set(scope.map(sourceLabel))].sort();
  stableBox(
    '#desk-advanced',
    `<label>Source<select id="library-source"><option value="all">All sources</option>${sources.map((name) => `<option ${librarySource === name ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></label>${installedFilter('tag', 'Tag', scope)}${installedFilter('collection', 'Collection', scope)}`,
  );
  const expanded = view === 'manage' && manageTab === 'installed';
  $('main').classList.toggle('split', isLibrary());
  $('#desk-title').textContent = isLibrary()
    ? view === 'saved'
      ? 'Saved'
      : 'Library'
    : view === 'manage'
      ? expanded
        ? 'Manage copies'
        : manageTab === 'discover'
          ? 'Discover'
          : 'For you'
      : view === 'overview'
        ? 'Overview'
        : 'Quick reference';
  $('#search').placeholder = 'Search skills';
  $('#desk-filters').hidden = !(expanded || isLibrary());
  $('#desk-summary').textContent = '';
  document
    .querySelectorAll('.sidebar [data-view],.sidebar [data-manage-tab],[data-category]')
    .forEach((el) => {
      const active = el.dataset.category
        ? el.dataset.category === category
        : el.dataset.manageTab
          ? view === 'manage' && el.dataset.manageTab === manageTab
          : el.dataset.view === view;
      el.classList.toggle('active', active);
      if (active) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
}
function bookmark(s, top = false) {
  const id = s.id;
  const active = saved.includes(id);
  return `<button class="mark icon-control" ${top ? 'id="save"' : `data-bookmark="${esc(id)}"`} aria-pressed="${active}" title="${active ? 'Remove from Saved' : 'Save skill'}" aria-label="${active ? 'Remove from Saved' : 'Save'} ${esc(skillName(s))}">${symbol('saved')}</button>`;
}
function pathLabel(path) {
  if (path.length <= 48) return path;
  const parts = path.split(/[\\/]/);
  return parts.slice(0, 2).join('/') + '/…/' + parts.slice(-3).join('/');
}
function copyTitle(s) {
  if (s.readOnly) return 'Claude synced · Read-only';
  if (s.source === 'Claude export') return 'Claude export';
  const roots = {
    '.claude': 'Claude Code',
    '.codex': 'Codex',
    '.cursor': 'Cursor',
    opencode: 'OpenCode',
  };
  const home = s.location?.split(/[\\/]/).at(-3);
  if (s.project) {
    const project = projectData.find((p) => p.id === s.project);
    const agent = home === '.agents' ? 'Codex' : home === '.opencode' ? 'OpenCode' : roots[home];
    return [project?.name || 'Project', agent].filter(Boolean).join(' · ');
  }
  if (Object.hasOwn(roots, home)) return roots[home];
  return s.defaultLibrary === false || s.id.startsWith('library-')
    ? (s.harnesses || []).map(harnessLabel).join(' · ')
    : 'Personal library';
}
function copyStatus(row) {
  if (row.error) return 'Needs attention';
  if (row.diverged)
    return window.SkillInsights?.intentional(row) ? 'Intentional difference' : 'Copies differ';
  return '';
}
function detail(s, rows) {
  const row = rows.find((r) => r.id === s.id);
  const id = esc(s.id);
  const title = esc(displaySkillName(s.name));
  const agents = projectSelection
    ? [projectAgent]
    : harnessFilter === 'all'
      ? [...new Set(rows.flatMap((r) => r.harnesses || []))]
      : [harnessFilter];
  const agent = useAgent;
  const state = copyStatus(row);
  const template = window.QuickSkills?.prompt(s, agent);
  const cmd = template ?? skillPrompt(s, agent).trim();
  const copyLabel = personalSnapshot ? 'Copy within preview' : 'Copy to agents';
  const more = `<details class="action-menu"><summary id="skill-actions" aria-label="Skill actions" class="icon-control">${symbol('more')}</summary><div class="action-popover">
 <button data-art-edit="${esc(s.name)}">Change artwork</button>
 <button id="prompt-template" data-id="${id}" data-agent="${agent}">Prompt template…</button>
 <button data-maint-notes="${id}">Notes and tags</button>
 ${row.readOnly ? '' : `<button data-maint-provenance="${id}">Origin and updates</button>`}
 <button data-insight="test" data-id="${id}">Test description</button>
 ${row.diverged ? `<button data-insight="difference" data-id="${id}">Review intentional differences</button>` : ''}
 <button data-maint-quality="${id}">Check quality</button>
 <button data-duplicate-skill="${id}">Duplicate as new skill</button>
 <button data-multi-copy="${id}">${copyLabel}</button>
 ${row.diverged ? `<button data-sync="${id}">Sync copies…</button>` : ''}
 <button id="export-package">Export package…</button>
 ${row.readOnly ? '' : `<button class="archive-action" data-remove="${id}">Archive skill…</button>`}</div></details>`;
  const overview = `
 ${row.readOnly ? `<p class="manage-note">Claude synced · Read-only. ${personalSnapshot ? 'Reopen this preview to pick up changes synced to this computer.' : 'Changes appear when Claude updates the local files.'} Choose Duplicate as new skill for an editable copy.</p>` : ''}
 ${
   s.error
     ? `<p class="form-error">${esc(s.error)}</p>`
     : `<label class="use-agent">${personalSnapshot ? 'Prompt for' : 'Use with'} ${symbol(agent)}<select id="use-agent">${agents.map((h) => `<option value="${h}" ${agent === h ? 'selected' : ''}>${esc(harnessLabel(h))}</option>`).join('')}</select></label>
 <div class="command"><pre id="exact-command">${esc(cmd)}</pre><button class="button primary" data-copy="${id}" data-agent="${agent}">${symbol('copy')} ${template?.includes('{{') ? 'Fill in prompt' : 'Copy prompt'}</button></div>`
 }
 <section class="desk-block"><div class="block-title"><h2>${personalSnapshot ? 'Preview copies' : 'Installed copies'}</h2>${state ? `<span class="signal">ⓘ &nbsp;${state}</span>` : ''}</div>
 ${rows
   .map(
     (r) => `<div class="copy-line">
 <button class="location" data-location="${esc(r.id)}" aria-pressed="${s.id === r.id}" title="${esc(r.location)}">${symbol('folder')}<span>${esc(copyTitle(r))}${updateLabel(r)}<code>${esc(pathLabel(r.location))}</code></span></button>
 <button class="icon-control" data-path="${esc(r.location)}" title="Copy full path" aria-label="Copy full path for ${esc(copyTitle(r))}">${symbol('copy')}</button>
 </div>`,
   )
   .join('')}
 ${rows.length > 1 ? `<button class="desk-link" id="compare-selected" data-compare-copies="${id}">Compare copies →</button>` : `<button class="desk-link" data-multi-copy="${id}">${copyLabel} →</button>`}
 </section>
 <section class="desk-block instructions"><h2>Instructions</h2><p id="intro">${esc(s.invocationLabel)}</p>${list(s.notice)}<button class="desk-link" data-panel="Files">Open SKILL.md →</button></section>
 ${
   s.authored
     ? `<section class="desk-block"><h2>When to use</h2>${list(s.when)}<h2>What it does</h2>${list(s.steps)}<p>${esc(s.output)}</p><h2>Limits to keep in mind</h2>${list(s.limits)}<p>${esc(s.adaptation)}</p>${(
         s.related || []
       )
         .filter((key) => skills.some((x) => x.id === key && scopeMatches(x)))
         .map((key) => `<button class="desk-link" data-skill="${esc(key)}">${esc(key)}</button>`)
         .join('')}</section>`
     : ''
 }`;
  return `<article class="detail">
 <div class="desk-bar"><button id="back-list" class="icon-control" aria-label="Back to skills">${symbol('back')}</button><span>${view === 'saved' ? 'Saved' : 'Library'} <i>/</i> <b>${title}</b></span>
 ${bookmark(s, true)}${!row.readOnly && !row.linked && !s.error ? `<button class="icon-control edit-button" data-context-edit="${id}">${symbol('edit')} Edit</button>` : ''}${more}</div>
 <div class="desk-hero"><div><h1>${title}</h1><p>${esc(s.summary)}</p></div>${gallery.trigger(s)}</div>
 <nav class="panel-tabs" aria-label="Skill sections">${['Overview', 'Files', 'History'].map((name) => `<button data-panel="${name}" aria-pressed="${panel === name}">${name}</button>`).join('')}</nav>
 ${panel === 'Overview' ? overview : '<div id="panel-body" aria-live="polite">Loading…</div>'}
 </article>`;
}
async function readPanel(s) {
  const overview = panel === 'Overview';
  const el = overview ? $('#intro') : $('#panel-body');
  if (!el || (s.error && overview)) return;
  try {
    if (panel === 'History') {
      const row = manageData.installed.find((r) => r.id === s.id);
      const entries = (await loadHistory()).filter(
        (r) =>
          r.name === s.name &&
          row.location ===
            r.root.replace(/[\\/]$/, '') + (r.root.includes('\\') ? '\\' : '/') + s.name,
      );
      el.innerHTML =
        entries
          .map(
            (r) =>
              `<section class="desk-block"><h3>${esc(r.status)} · ${esc(harnessLabel(r.agent))}</h3><p>${esc(new Date(r.installed_at * 1000).toLocaleString())}</p><code>${esc(r.source)}</code></section>`,
          )
          .join('') || '<p>No installations recorded for this copy yet.</p>';
      return;
    }
    const path = overview ? null : filePath || null;
    const data = await maintApi('installed-files', { id: s.id, path });
    if (!el.isConnected || (!overview && path !== (filePath || null))) return;
    if (overview) {
      const line = data.text
        .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\s*/, '')
        .split(/\r?\n/)
        .find((t) => t.trim() && !t.startsWith('#'));
      if (line) el.textContent = line.slice(0, 220) + (line.length > 220 ? '…' : '');
    } else {
      const focused = document.activeElement.id === 'desk-file';
      // Without an explicit value, HTML collapses whitespace in a filename.
      // If an open file is removed, don't label its empty preview as SKILL.md.
      const choices = data.files.map(
        (name) =>
          `<option value="${esc(name)}" ${name === data.path ? 'selected' : ''}>${esc(name)}</option>`,
      );
      if (!data.files.includes(data.path))
        choices.unshift('<option value="" selected disabled>File unavailable</option>');
      el.innerHTML = `<label>Installed file<select id="desk-file" ${data.files.length ? '' : 'disabled'}>${choices.join('')}</select></label>${data.message ? `<p>${esc(data.message)}</p>` : ''}<pre class="file-text">${esc(data.text)}</pre>`;
      if (focused) $('#desk-file').focus({ preventScroll: true });
    }
  } catch (err) {
    if (!overview && el.isConnected) el.textContent = err.message;
  }
}
function exampleAgent() {
  return selectedProject() ? projectAgent : 'codex';
}
function exampleCommand() {
  return skillInvocation({ name: 'code-review' }, exampleAgent());
}
function gettingStarted() {
  const project = selectedProject();
  if (project?.available === false)
    return '<div class="offline-note"><h2>Reconnect your project</h2><p>Choose the new repository path to keep this project’s notes and settings. Your personal library is still available.</p></div>';
  if (manageData.installed.some(scopeMatches) || !lastManage || !lastCatalog) return '';
  if (personalSnapshot)
    return `<section class="welcome">
    <div class="desk-bar"><span>Personal preview</span></div>
    <div class="desk-hero"><div><h1>Try a local import</h1>
    <p>Paste Markdown or choose a SKILL.md file. Review the instructions and destination before adding it to this preview.</p></div>${SkillArt.svg('files', false, true)}</div>
    <div class="desk-block"><h2>Changes stay here</h2><p>Try editing instructions, changing artwork or archiving a skill. Your original folders stay untouched.</p></div></section>`;
  const agent = exampleAgent();
  return `<section class="welcome">
   <div class="desk-bar"><span>Local example</span></div>
   <div class="desk-hero"><div><h1>Code review</h1>
   <p>Check a pull request for bugs, risky changes and missing tests.</p></div>${SkillArt.svg('review', false, true)}</div>
   <div class="desk-block"><h2>Example prompt for ${esc(harnessLabel(agent))}</h2>
   <pre class="file-text">${esc(exampleCommand())} Review the current changes.</pre>
   <p>Once installed, a skill gives your agent instructions it can reuse. Open its files or compare installed copies here.</p></div>
   <div class="desk-block"><h2>Try a skill</h2><p>Browse bundled collections and review the destination before installing. This example stays off disk.</p>
   <button class="desk-link" data-manage-tab="discover">Discover skills →</button></div></section>`;
}
function emptyLibrary() {
  const offline = selectedProject()?.available === false;
  const empty = !manageData.installed.some(scopeMatches);
  const filteredOut = !empty && !offline;
  if (!lastManage || !lastCatalog)
    return '<p role="status" class="desk-empty">Reading your library…</p>';
  if (personalSnapshot && empty && !offline)
    return `<div class="desk-empty library-empty">${SkillArt.svg('other')}<h2>No skills in this workspace</h2>
      <p>${projectData.length ? 'Switch workspaces or import a skill into this preview.' : 'Import a skill to explore your local copy.'}</p>
      <button class="button" id="first-import">Import skill</button></div>`;
  return `<div class="desk-empty library-empty">${SkillArt.svg('other')}<h2>${offline ? 'Project unavailable' : empty ? 'Your library starts here' : view === 'saved' && !saved.length ? 'No saved skills' : 'No matching skills'}</h2>
 <p>${offline ? 'Reconnect this project to see its skills.' : empty ? 'Import your first skill or preview an example on this computer.' : 'Clear the filters or search for another name.'}</p>
 ${offline ? '<button class="button" id="reconnect-project" data-maint-page="projects">Reconnect project</button>' : filteredOut ? '<button class="button" id="all-skills">Show all skills</button>' : '<button class="button" id="first-import">Import skill</button><button class="desk-link" id="example-skill">Preview example</button>'}</div>`;
}
function render() {
  const previous = $('.skill-list');
  if (previous && previous.clientHeight) scrollList = previous.scrollTop;
  deskHeader();
  if (view === 'manage') return renderManageWorkspace();
  if (!isLibrary()) {
    $('#content').innerHTML = view === 'overview' ? overview() : reference();
    return;
  }
  const matches = filtered();
  const groups = new Map();
  for (const s of matches) if (!groups.has(s.name) || s.id === selected) groups.set(s.name, s);
  const sorted = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (!matches.some((s) => s.id === selected) && matches.length) selected = sorted[0].id;
  const s = matches.find((x) => x.id === selected);
  const byId = new Map(manageData.installed.map((row) => [row.id, row]));
  const rows = s
    ? manageData.installed.filter(
        (r) => r.name === s.name && scopeMatches(r) && skills.some((x) => x.id === r.id),
      )
    : [];
  if (selected !== lastSelected) {
    panel = 'Overview';
    filePath = '';
    lastSelected = selected;
    useAgent = '';
  }
  if (!s?.harnesses?.includes(useAgent))
    useAgent = projectSelection
      ? projectAgent
      : harnessFilter !== 'all'
        ? harnessFilter
        : s?.harnesses?.[0];
  const active = [
    category,
    librarySource === 'all' ? '' : librarySource,
    harnessFilter === 'all' || projectSelection ? '' : harnessLabel(harnessFilter),
    ...Object.values(filters).filter((v) => v && v !== 'all'),
  ].filter(Boolean);
  $('#desk-summary').innerHTML =
    `<span>${groups.size} ${groups.size === 1 ? 'skill' : 'skills'} · ${matches.length} ${matches.length === 1 ? 'copy' : 'copies'}</span>${active.length ? `<button id="clear-active" title="Clear filters">${esc(active.join(' · '))} ×</button>` : ''}`;
  $('#content').innerHTML = `<section class="skill-list" aria-label="Skills">${
    sorted
      .map((x) => {
        const row = byId.get(x.id),
          state = copyStatus(row);
        return `<div class="desk-row ${x.id === selected ? 'chosen' : ''}"><button class="skill-row" data-skill="${esc(x.id)}" aria-pressed="${x.id === selected}">${gallery.image(x.name, true)}<span class="row-copy"><span class="row-name">${esc(displaySkillName(x.name))}</span><span class="row-summary">${esc(x.summary)}</span></span>${state && state !== 'Intentional difference' ? `<span class="state-dot" title="${state}" aria-label="${state}"></span>` : ''}</button>${bookmark(x)}</div>`;
      })
      .join('') || emptyLibrary()
  }</section>${s ? detail(s, rows) : `<div class="detail blank">${gettingStarted()}</div>`}`;
  $('.skill-list').scrollTop = scrollList;
  if (s) readPanel(s);
  else document.body.classList.remove('reading');
}
function showNav(open) {
  document.body.classList.toggle('show-nav', open);
  $('#open-nav').setAttribute('aria-expanded', String(open));
  $('main').inert = open;
  $('#nav-shade').hidden = !open;
  if (open) $('#close-nav').focus();
  else if (drawer.matches) $('#open-nav').focus();
}
drawer.addEventListener('change', () => showNav(false));
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'open-nav') return showNav(true);
  if (b.id === 'close-nav' || b.id === 'nav-shade') return showNav(false);
  if (
    drawer.matches &&
    b.closest('.sidebar') &&
    (b.dataset.view ||
      b.dataset.manageTab ||
      b.dataset.agentFilter ||
      b.dataset.collectionFilter !== undefined)
  )
    showNav(false);
  if (b.dataset.agentFilter) {
    harnessFilter = harnessFilter === b.dataset.agentFilter ? 'all' : b.dataset.agentFilter;
    try {
      localStorage.setItem('skill-desk-harness', harnessFilter);
    } catch {}
    useAgent = '';
    render();
  }
  if (b.dataset.collectionFilter) {
    filters.collection =
      filters.collection === b.dataset.collectionFilter ? '' : b.dataset.collectionFilter;
    view = 'all';
    manageTab = 'installed';
    render();
  }
  if (b.id === 'example-skill')
    showDialog(
      dialogHeader('Code review · Example') +
        `<div class="example">${SkillArt.svg('review')}</div><p>Review a pull request for bugs, risky changes and missing tests.</p><p>Example prompt for ${esc(harnessLabel(exampleAgent()))}</p><pre class="skill-preview">${esc(exampleCommand())} Review the current changes.</pre><p>This preview is local. No skill has been installed.</p>`,
    );
  if (b.id === 'first-import') $('#import-skill').click();
  if (b.id === 'all-skills' || b.id === 'clear-active') {
    if (b.id === 'all-skills') view = 'all';
    clearFilters();
    render();
  }
  if (b.dataset.panel) {
    panel = b.dataset.panel;
    filePath = '';
    render();
    $('.panel-tabs [aria-pressed=true]')?.focus({ preventScroll: true });
  }
  if (b.dataset.location) {
    const target = skills.find((s) => s.id === b.dataset.location);
    if (!target) return;
    if (!filtered().includes(target)) {
      toast('Clear filters to select this copy.');
      return;
    }
    select(target.id);
  }
  if (b.dataset.path) {
    try {
      await navigator.clipboard.writeText(b.dataset.path);
      toast('Full path copied');
    } catch {
      showDialog(
        dialogHeader('Copy full path') + `<pre class="skill-preview">${esc(b.dataset.path)}</pre>`,
      );
    }
  }
  if (b.id === 'back-list') backToList();
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'use-agent') {
    const agent = e.target.value;
    const current = skills.find((s) => s.id === selected);
    const candidates = filtered().filter(
      (s) => s.name === current.name && s.harnesses.includes(agent),
    );
    const copy =
      candidates.find(
        (s) => copyTitle(manageData.installed.find((r) => r.id === s.id)) === harnessLabel(agent),
      ) ||
      candidates.find((s) => s === current) ||
      candidates[0];
    if (!copy || !filtered().includes(copy)) {
      toast('Clear filters to use this agent.');
      e.target.value = useAgent;
      return;
    }
    selected = lastSelected = copy.id;
    try {
      history.replaceState(null, '', '#' + encodeURIComponent(copy.id));
    } catch {}
    useAgent = agent;
    render();
    $('#use-agent')?.focus({ preventScroll: true });
  }
  if (e.target.id === 'desk-file') {
    filePath = e.target.value;
    readPanel(skills.find((s) => s.id === selected));
  }
});
function backToList() {
  document.body.classList.remove('reading');
  if ($('.skill-list')) $('.skill-list').scrollTop = scrollList;
  $('.skill-row[aria-pressed=true]')?.focus({ preventScroll: true });
}
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') {
    const menu = $('details.action-menu[open]');
    if (menu) {
      menu.open = false;
      menu.querySelector('summary').focus();
    } else if (document.body.classList.contains('show-nav')) showNav(false);
    else if (document.body.classList.contains('reading') || e.target.closest('.detail'))
      backToList();
  }
  if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  if (e.target.id !== 'search' && !e.target.matches('.skill-row')) return;
  const items = [...document.querySelectorAll('.skill-row')];
  if (!items.length) return;
  e.preventDefault();
  const i = items.indexOf(e.target);
  items[Math.min(items.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
});
window.addEventListener('skilldesk-templates', () => {
  if (isLibrary()) refreshView(render);
});
window.addEventListener('skilldesk-insights', () => {
  if (isLibrary()) refreshView(render);
});
