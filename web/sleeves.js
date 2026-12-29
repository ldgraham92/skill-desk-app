'use strict';
// The covers and the detailed library use one live catalog. A row is an
// installed copy, never a skill name, so actions cannot drift between agents.
window.Sleeves = (() => {
  const root = $('#sl-app'),
    stage = $('#sl-page'),
    menu = $('#sl-menu'),
    picker = $('#sl-picker'),
    shell = $('.shell'),
    banner = $('.instance-banner');
  const icon = window.sleeveIcon,
    ed = window.SleeveEditor,
    mark = window.matchMedia('(prefers-reduced-motion: reduce)');
  const pref = 'sleeves.preferences',
    layouts = 'library.layout';
  let prefs = { covers: {} },
    navigation = [],
    current = '',
    clean,
    onBack,
    ready = false,
    switching = false,
    version = 0,
    changedTimer;
  const reduced = () => !!(mark.matches || prefs.reduced);
  const blocked = () => root.hidden || !menu.hidden || switching || !!$('dialog[open]');
  const label = (s) => displaySkillName(s.name);
  const isHome = () => !navigation.length,
    here = () => navigation.at(-1) || { view: 'home' };
  const get = (id) => skills.find((s) => s.id === id);
  function rows() {
    const byId = new Map(manageData.installed.map((s) => [s.id, s]));
    return skills
      .filter(scopeMatches)
      .map((s) => ({ ...byId.get(s.id), ...s, source: byId.get(s.id)?.source || s.source }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  function selectedEntry() {
    const entries = rows();
    return entries.find((x) => x.id === current) || entries[0];
  }
  const agent = (s) =>
    s.harnesses?.includes(prefs.agent) ? prefs.agent : s.harnesses?.[0] || 'codex';
  const locationName = (s) =>
    s.readOnly ? 'Claude synced' : (s.harnesses || []).map(harnessLabel).join(' · ') || 'Local';
  const tones = [
    '#eb502e',
    '#526aea',
    '#dd6325',
    '#199578',
    '#9356c7',
    '#c18526',
    '#178792',
    '#e46d34',
    '#96b4df',
  ];
  function index(s) {
    const pick = prefs.covers[s.id];
    if (Number.isInteger(pick) && tones[pick]) return pick;
    const auto = {
      video: 0,
      notes: 1,
      design: 7,
      access: 3,
      security: 5,
      web: 6,
      review: 4,
      git: 2,
      tests: 1,
      cloud: 6,
    };
    const id = SkillArt.choose(s.name || '');
    if (Object.hasOwn(auto, id) && !/-[0-9]+$/.test(s.name)) return auto[id];
    let hash = 0;
    for (const c of s.name || '') hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
    return hash % 9;
  }
  const tone = (s) => tones[index(s)];
  function cover(s, n) {
    const manual = Number.isInteger(n) && !!tones[n];
    const custom = manual || Number.isInteger(prefs.covers[s.id]) ? '' : gallery.custom(s.name);
    const i = manual ? n : index(s);
    return (
      '<span aria-hidden="true" class="sd-cover sl-art-' +
      i +
      (custom ? ' sl-custom' : '') +
      '">' +
      custom +
      '</span>'
    );
  }
  let writes = Promise.resolve();
  function changePrefs(change) {
    const apply = async () => {
      const next = change(prefs);
      await deskStore.set(pref, next);
      prefs = next;
      root.classList.toggle('sl-reduced', reduced());
    };
    const result = writes.then(apply);
    writes = result.catch((err) => toast(err.message));
    return result;
  }
  async function setCover(id, i) {
    await changePrefs((prev) => {
      const covers = { ...prev.covers };
      if (Number.isInteger(i) && tones[i]) covers[id] = i;
      else delete covers[id];
      return { ...prev, covers };
    });
  }
  const items = [
    ['home', 'Cover view', 'disc-3'],
    ['list', 'All skills', 'library'],
    ['saved', 'Saved', 'bookmark'],
    ['new', 'New skill', 'plus'],
    ['import', 'Import skills', 'upload'],
    ['drafts', 'Drafts', 'folder-pen'],
    ['discover', 'Discover', 'compass'],
    ['updates', 'Skill updates', 'refresh-cw'],
    ['share', 'Share', 'share'],
    ['projects', 'Projects & agents', 'layers'],
    ['settings', 'Settings', 'settings'],
    ['classic', 'Detailed view', 'panel-left'],
  ];
  const btn = (key, text, glyph = '', strong = false) =>
    '<button class="sd-btn' +
    (strong ? ' sd-strong' : '') +
    '" data-sl="' +
    key +
    '">' +
    (glyph ? icon(glyph) : '') +
    esc(text) +
    '</button>';
  const tool = (key, title, glyph) =>
    '<button class="sd-icon" data-sl="' +
    key +
    '" title="' +
    esc(title) +
    '" aria-label="' +
    esc(title) +
    '">' +
    icon(glyph, 21) +
    '</button>';
  const tabset = (names, active) =>
    '<div class="sd-tabs">' +
    names
      .map(
        (name) =>
          '<button data-sl-tab="' +
          esc(name) +
          '" aria-pressed="' +
          (name === active) +
          '">' +
          esc(name) +
          (name === active ? '<i></i>' : '') +
          '</button>',
      )
      .join('') +
    '</div>';
  menu.innerHTML = items
    .map(
      ([key, text, glyph]) =>
        '<button data-sl="' +
        key +
        '" id="sl-' +
        key +
        '-link">' +
        icon(glyph) +
        text +
        '</button>',
    )
    .join('');
  picker.insertAdjacentHTML('beforeend', icon('chevron-down'));
  $('#sl-back').insertAdjacentHTML('afterbegin', icon('arrow-left'));
  root.querySelector('[data-sl="search"]').innerHTML = icon('search', 26);
  function toggleMenu(open, focus = false) {
    menu.hidden = root.querySelector('.sd-clickout').hidden = !open;
    picker.setAttribute('aria-expanded', String(open));
    if (open) {
      for (const b of menu.querySelectorAll('button'))
        b.setAttribute('aria-current', b.dataset.sl === here().view ? 'page' : 'false');
      menu.querySelector('button').focus();
    } else if (focus) picker.focus();
  }
  picker.onclick = () => toggleMenu(menu.hidden);
  root.querySelector('.sd-clickout').onclick = () => toggleMenu(false, true);
  menu.onkeydown = (e) => {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (e.key === 'Tab') {
      toggleMenu(false, true);
      return;
    }
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const choices = [...menu.querySelectorAll('button')],
      i = choices.indexOf(document.activeElement);
    choices[
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? choices.length - 1
          : (i + choices.length + (e.key === 'ArrowDown' ? 1 : -1)) % choices.length
    ].focus();
  };
  function page(html, backHandler) {
    version++;
    clean?.();
    clean = null;
    onBack = backHandler;
    const front = isHome() && !backHandler;
    root.querySelector('.sd-return').hidden = front;
    stage.classList.toggle('sl-covers', front);
    stage.innerHTML = html;
    stage.scrollTop = 0;
    stage.focus({ preventScroll: true });
    if (!reduced())
      stage.animate(
        [
          { opacity: 0.25, transform: 'translateY(5px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 180, easing: 'ease-out' },
      );
    return version;
  }
  function layout(classic) {
    root.hidden = classic;
    shell.hidden = !classic;
    $('.skip').hidden = !classic;
    if (classic) {
      clean?.();
      clean = null;
      if (banner) $('.topbar').before(banner);
      $('.topbar').after(jobBanner);
      render();
      $('#sl-home').focus({ preventScroll: true });
    } else {
      if (banner) $('#sl-notices').append(banner);
      $('#sl-notices').append(jobBanner);
      document.body.classList.remove('show-nav', 'reading');
      navigation = [];
      draw();
    }
  }
  async function switchLayout(classic) {
    if (activeDraft || activeJob || pendingWorkspaceRequests) {
      toast('Finish the current review or job first.');
      return;
    }
    try {
      await deskStore.set(layouts, classic ? 'detailed' : 'covers');
    } catch (error) {
      toast(error.message);
    }
    // Hand off a selection only on an explicit layout switch. During startup a
    // late layout preference must not reset the view restored by recoverLibrary.
    if (!classic) current = selected;
    else if (current && get(current)) {
      selected = current;
      clearFilters();
      view = 'all';
    }
    layout(classic);
  }
  $('#sl-home').onclick = () => switchLayout(false);
  function notify(error) {
    toast(error.message || 'Could not load this view. Try again.');
  }
  async function navigate(target) {
    if (switching) return;
    switching = true;
    try {
      if (ed.active() && !(await ed.canLeave())) return;
      toggleMenu(false);
      await target();
    } catch (error) {
      notify(error);
    } finally {
      switching = false;
    }
  }
  function go(view, id) {
    return navigate(async () => {
      if (view === 'classic') return switchLayout(true);
      if (id) current = id;
      if (view === 'home') navigation = [];
      else if (here().view !== view || here().id !== id) navigation.push({ view, id });
      await draw();
    });
  }
  async function back() {
    navigation.pop();
    if (here().id) current = here().id;
    return draw();
  }
  function returnView() {
    if (onBack) return Promise.resolve(onBack()).catch(notify);
    if (!isHome()) navigate(back);
  }
  $('#sl-back').onclick = returnView;
  const edit = (s) =>
    s?.linked ? toast('Edit this linked skill in its original folder.') : go('editor', s?.id);
  const open = (s) => go('detail', s.id);
  const copyOne = (s) => copy(s.id, agent(s));
  async function draw() {
    const route = here();
    let entry = route.id ? rows().find((r) => r.id === route.id) : selectedEntry();
    if (route.id && !entry) {
      navigation = [];
      toast('This copy is no longer in the library.');
      return draw();
    }
    switch (route.view) {
      case 'editor':
      case 'new':
        return ed.open(route.view === 'new' ? null : entry);
      case 'drafts':
        return ed.drafts();
      case 'detail':
        return detail(entry, route);
      case 'search':
      case 'list':
      case 'saved':
        return listing(route);
      case 'updates':
        return updates();
      case 'share':
        return sharing(entry);
      case 'discover':
        return discover(route);
      case 'settings':
      case 'projects':
      case 'import':
        return options(route.view);
    }
    const entries = rows();
    const start = entry || entries[0];
    current = start?.id || '';
    page('');
    clean = window.SleeveCovers.mount(stage, {
      entries,
      selected: start,
      cover,
      icon,
      label,
      tone,
      select: (s) => {
        current = s.id;
      },
      open,
      edit,
      copy: copyOne,
      add: () => go('new'),
      blocked,
      reduced,
    });
  }
  function syncRows() {
    if (!ready || root.hidden || ed.active() || switching) return;
    if (here().view === 'detail' && here().tab === 'History') {
      draw().catch(notify);
    } else if (isHome() || ['list', 'search', 'saved', 'updates'].includes(here().view)) {
      if (here().view === 'search' || here().view === 'list' || here().view === 'saved') {
        if ($('#sl-results')) paintResults(here());
      } else if (isHome() && stage.querySelector(':focus')) {
        const name = document.activeElement.className;
        draw()
          .then(() => {
            if (typeof name === 'string' && name)
              stage.getElementsByClassName(name)[0]?.focus({ preventScroll: true });
          })
          .catch(notify);
      } else draw().catch(notify);
    }
  }
  function catalogChanged() {
    clearTimeout(changedTimer);
    changedTimer = setTimeout(syncRows, 120);
  }
  async function refresh(name, n, destination) {
    let match;
    for (let i = 0; i < 14; i++) {
      await Promise.all([syncCatalog(), loadManage(true)]);
      match = skills.find((s) => s.name === name && (!destination || s.library === destination));
      if (match) break;
      await new Promise((resolve) => setTimeout(resolve, 130));
    }
    if (match) {
      if (match.project !== undefined && (match.project || '') !== projectSelection)
        chooseScope(match.project || '');
      current = match.id;
      if (Number.isInteger(n)) await setCover(match.id, n).catch(notify);
      navigation = [{ view: 'detail', id: current }];
    } else navigation = [];
    await draw();
    if (!match) toast('Saved. The library is still refreshing.');
  }
  function bookmarkControl(s) {
    const active = saved.includes(s.id),
      title = active ? 'Remove from Saved' : 'Save bookmark';
    return (
      '<button class="sd-icon sl-bookmark" title="' +
      title +
      '" aria-pressed="' +
      active +
      '" aria-label="' +
      title +
      '" data-bookmark="' +
      esc(s.id) +
      '">' +
      icon('bookmark', 21) +
      '</button>'
    );
  }
  function deck(s) {
    return (
      '<div class="rr-deck sl-art-' +
      index(s) +
      '"><div class="rr-vinyl"><i></i></div><div class="rr-angle">' +
      cover(s).replace('sd-cover', 'sd-cover rr-sleeve') +
      '</div></div>'
    );
  }
  function detail(s, route) {
    const tab = route.tab || 'Instructions';
    const from = s.readOnly ? 'Claude synced' : copyTitle(s) || 'Local';
    const editTitle = s.readOnly || s.linked ? 'Edit a copy' : 'Edit skill';
    const token = page(
      '<section class="rr-detail"><div class="rr-left">' +
        deck(s) +
        '<div class="rr-functions">' +
        btn('copy', 'Copy prompt', 'copy', true) +
        tool('share', 'Share this skill', 'share') +
        tool('art', 'Change cover artwork', 'image') +
        '</div><code id="exact-invocation">' +
        esc(skillInvocation(s, agent(s))) +
        '</code></div>' +
        '<div class="rr-right"><div class="rr-title"><h1>' +
        esc(label(s)) +
        '</h1>' +
        bookmarkControl(s) +
        '</div>' +
        '<div class="rr-meta">' +
        icon(s.readOnly ? 'lock-keyhole' : 'file-text', 16) +
        esc(from) +
        (s.readOnly ? ' · Read-only' : '') +
        '</div>' +
        tabset(['Instructions', 'Files', 'History'], tab) +
        '<div class="rr-content">Loading…</div>' +
        '<div class="sl-buttons">' +
        (s.linked
          ? '<span class="rr-note">Edit this linked skill in its original folder.</span>'
          : btn('edit', editTitle, 'pen-line', true)) +
        (!s.readOnly ? tool('origin', 'Origin and updates', 'refresh-cw') : '') +
        (s.harnesses.length > 1
          ? '<select class="sl-select" id="sl-agent" aria-label="Prompt for">' +
            s.harnesses
              .map(
                (h) =>
                  '<option value="' +
                  esc(h) +
                  '" ' +
                  (h === agent(s) ? 'selected' : '') +
                  '>' +
                  esc(harnessLabel(h)) +
                  '</option>',
              )
              .join('') +
            '</select>'
          : '') +
        '</div></div></section>',
    );
    const output = stage.querySelector('.rr-content');
    async function show(path) {
      if (tab === 'History') {
        if (s.readOnly) {
          output.textContent =
            'Claude manages this copy. Save an editable copy to keep local versions.';
          return;
        }
        const data = await maintApi('provenance', { id: s.id });
        if (token !== version) return;
        output.innerHTML =
          '<div class="rr-history">' +
          icon('clock-3') +
          '<strong>Current version</strong></div>' +
          (data.archives
            .map(
              (rec) =>
                '<div class="rr-history">' +
                icon('clock-3') +
                '<span>' +
                esc(rec.at) +
                '</span><button class="sd-btn" data-rollback-id="' +
                esc(s.id) +
                '" data-rollback-token="' +
                esc(rec.token) +
                '">Review rollback</button></div>',
            )
            .join('') || '<p class="rr-note">No earlier local versions.</p>');
        return;
      }
      const result = await maintApi('installed-files', { id: s.id, path });
      if (token !== version) return;
      const info = result.message ? '<p class="rr-note">' + esc(result.message) + '</p>' : '';
      if (tab === 'Files') {
        output.innerHTML =
          '<select class="sl-select" aria-label="Skill file">' +
          result.files
            .map(
              (f) =>
                '<option ' + (f === result.path ? 'selected' : '') + '>' + esc(f) + '</option>',
            )
            .join('') +
          '</select>' +
          info +
          '<pre>' +
          esc(result.text) +
          '</pre>';
        const list = output.querySelector('select');
        list.onchange = () => {
          list.disabled = true;
          show(list.value).catch(notify);
        };
        if (path) list.focus();
      } else {
        const body = result.text
          .replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '')
          .trim();
        const heading = body.split(/\r?\n/)[0];
        const plain =
          heading.startsWith('# ') &&
          [label(s), s.name].some((n) => n.toLowerCase() === heading.slice(2).trim().toLowerCase())
            ? body.slice(heading.length).trim()
            : body;
        output.innerHTML = info + ed.markdown(plain || s.description || '');
      }
    }
    show().catch((e) => {
      if (token === version) output.textContent = e.message;
    });
    const select = $('#sl-agent');
    if (select)
      select.onchange = () =>
        changePrefs((p) => ({ ...p, agent: select.value }))
          .then(() => {
            $('#exact-invocation').textContent = skillInvocation(s, agent(s));
          })
          .catch(notify);
  }

  function listing(route) {
    const titles = { list: 'All skills', saved: 'Saved' };
    page(
      '<section class="rr-list">' +
        (route.view === 'search'
          ? ''
          : '<div class="rr-title"><h1>' +
            titles[route.view] +
            '</h1>' +
            btn('new', 'New skill', 'plus') +
            '</div>') +
        '<div class="rr-field">' +
        icon('search', 22) +
        '<input id="sl-query" aria-label="Search library" placeholder="Search skills" autocomplete="off" value="' +
        esc(route.query || '') +
        '">' +
        tool('clear', 'Clear search', 'x') +
        '</div><div id="sl-results"></div></section>',
    );
    const input = $('#sl-query');
    input.oninput = () => {
      route.query = input.value;
      route.at = 0;
      paintResults(route);
    };
    input.onkeydown = (e) => {
      const selected = $('#sl-results .on');
      if (e.key === 'Enter') {
        e.preventDefault();
        selected?.querySelector('.rr-target').click();
      }
      if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const all = stage.querySelectorAll('.rr-result');
      if (!all.length) return;
      route.at = ((route.at || 0) + (e.key === 'ArrowUp' ? -1 : 1) + all.length) % all.length;
      selected?.classList.remove('on');
      all[route.at].classList.add('on');
      all[route.at].scrollIntoView({ block: 'nearest' });
    };
    paintResults(route);
    input.focus({ preventScroll: true });
    if (route.at) $('#sl-results .on')?.scrollIntoView({ block: 'nearest' });
  }
  function paintResults(route) {
    const needle = (route.query || '').trim().toLowerCase();
    const matches = rows().filter(
      (s) =>
        (route.view !== 'saved' || saved.includes(s.id)) &&
        [s.name, label(s), s.description, locationName(s), sourceLabel(s)].some((v) =>
          String(v).toLowerCase().includes(needle),
        ),
    );
    const rank = (s) =>
      [s.name, label(s).toLowerCase()].some((v) => v === needle)
        ? 2
        : label(s).toLowerCase().startsWith(needle)
          ? 1
          : 0;
    if (needle) matches.sort((a, b) => rank(b) - rank(a));
    if (!route.at || route.at >= matches.length) route.at = 0;
    $('[data-sl="clear"]').hidden = !needle;
    const node = $('#sl-results');
    node.innerHTML =
      matches
        .map(
          (s, i) =>
            '<div class="rr-result' +
            (route.at === i ? ' on' : '') +
            '" data-sl-id="' +
            esc(s.id) +
            '">' +
            '<button class="rr-target" data-sl="detail">' +
            cover(s) +
            '<strong>' +
            esc(label(s)) +
            '</strong><span>' +
            esc(locationName(s)) +
            '</span></button>' +
            bookmarkControl(s) +
            tool('copy', 'Copy ' + label(s), 'copy') +
            '</div>',
        )
        .join('') ||
      '<div class="rr-none"><p>' +
        (route.view === 'saved' && !needle
          ? 'Use the bookmark on a skill to save it here.'
          : 'No skills match this view.') +
        '</p>' +
        btn('home', 'Browse covers', 'disc-3') +
        '</div>';
    node.onmousemove = (e) => {
      const row = e.target.closest('.rr-result');
      if (!row || row.classList.contains('on')) return;
      node.querySelector('.on')?.classList.remove('on');
      row.classList.add('on');
      route.at = Array.prototype.indexOf.call(node.children, row);
    };
  }
  function chooseScope(id) {
    const field = $('#project-scope');
    if (field && field.value !== id) {
      field.value = id;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  function options(view) {
    const row = (id, name, glyph, desc = '', extra = '') =>
      '<button class="sl-option" data-sl="' +
      id +
      '" ' +
      extra +
      '>' +
      icon(glyph, 22) +
      '<span><b>' +
      esc(name) +
      '</b>' +
      (desc ? '<small>' + esc(desc) + '</small>' : '') +
      '</span>' +
      icon('chevron-right') +
      '</button>';
    const dark = document.documentElement.dataset.theme === 'dark';
    const opts = {
      settings: [
        'Settings',
        row('theme', dark ? 'Light mode' : 'Dark mode', dark ? 'sun' : 'moon') +
          row(
            'motion',
            reduced() ? 'Reduced motion' : 'Full motion',
            'sliders-horizontal',
            mark.matches ? 'Following your system setting' : 'Change how covers and screens move',
          ) +
          row('projects', 'Projects & agents', 'layers') +
          row('preferences', 'Agent and app settings', 'settings') +
          row('backup', 'Backup & recovery', 'database') +
          row(
            'classic',
            'Detailed view',
            'panel-left',
            'Open collections, reports, recommendations and advanced tools.',
          ),
      ],
      projects: [
        'Projects & agents',
        row(
          'scope',
          'Personal library',
          'folder',
          !projectSelection ? 'Selected' : '',
          'data-scope=""',
        ) +
          projectData
            .map((p) =>
              row(
                'scope',
                p.name,
                'folder',
                !p.available ? 'Unavailable' : p.id === projectSelection ? 'Selected' : '',
                'data-scope="' + esc(p.id) + '"',
              ),
            )
            .join('') +
          row('project-tools', 'Manage projects', 'folder-open') +
          row('preferences', 'Agent settings', 'settings'),
      ],
      import: [
        'Import skills',
        row('import-web', 'GitHub or Markdown', 'file-text') +
          row('import-claude', 'Claude export', 'cloud') +
          row('import-package', 'Skill package', 'archive') +
          row('receive', 'Receive from a device', 'radio'),
      ],
    }[view];
    page(
      '<section class="rr-up"><div class="rr-title"><h1>' +
        opts[0] +
        '</h1></div>' +
        opts[1] +
        '</section>',
    );
  }
  function sharing(s) {
    page(
      '<section class="rr-up"><div class="rr-title"><h1>Share skill</h1></div>' +
        (s
          ? '<div class="rr-update sl-share"><button data-sl="detail">' +
            cover(s) +
            '<div><b>' +
            esc(label(s)) +
            '</b><small>' +
            esc(locationName(s)) +
            '</small></div></button>' +
            btn('download', 'Download SKILL.md', 'download', true) +
            '</div><p class="rr-note">The Markdown download contains only the instructions and metadata. Check for private content before sharing.</p>'
          : '') +
        '<h2>' +
        icon('radio', 25) +
        ' Nearby</h2><p>Open Skill-Desk on both desktops and connect them to the same local network.</p>' +
        '<div class="sl-buttons">' +
        (s ? btn('send', 'Send skills', 'send', true) : '') +
        btn('receive', 'Receive skills', 'radio') +
        '</div>' +
        '<h2>' +
        icon('archive', 24) +
        ' File transfer</h2><p>Include supporting files in a portable package. Review its contents before exporting.</p><div class="sl-buttons">' +
        (s ? btn('export', 'Export package', 'download') : '') +
        btn('import-package', 'Import package', 'upload') +
        '</div></section>',
    );
  }
  function updates() {
    const all = rows();
    const section = (heading, items) =>
      !items.length
        ? ''
        : '<h2>' +
          heading +
          '</h2>' +
          items
            .map(
              (s) =>
                '<div class="rr-update" data-sl-id="' +
                esc(s.id) +
                '"><button data-sl="detail">' +
                cover(s) +
                '<div><b>' +
                esc(label(s)) +
                '</b><small>' +
                esc(copyTitle(s)) +
                '</small></div></button>' +
                (s.readOnly
                  ? '<span class="rr-meta">' + icon('lock-keyhole', 16) + ' Read-only</span>'
                  : btn('origin', 'Origin and updates', 'refresh-cw')) +
                '</div>',
            )
            .join('');
    page(
      '<section class="rr-up"><div class="rr-title"><h1>Skill updates</h1>' +
        btn('check', 'Check for updates', 'refresh-cw') +
        '</div>' +
        '<p class="rr-note">Check tracked repositories or choose a newer Claude export in Origin and updates. Changes require review.</p>' +
        section(
          'Claude synced',
          all.filter((s) => s.readOnly),
        ) +
        (all.some((s) => s.readOnly)
          ? '<p class="rr-note">' +
            (personalSnapshot
              ? 'Quit and reopen this preview to refresh synced files.'
              : 'Claude manages these files.') +
            '</p>'
          : '') +
        section(
          'Installed skills',
          all.filter((s) => !s.readOnly),
        ) +
        '</section>',
    );
  }
  async function discover(route) {
    const token = page(
      '<section class="rr-up"><div class="rr-title"><h1>Discover</h1></div><div id="sl-catalog">Opening collections…</div></section>',
    );
    try {
      const data = await api('/api/collections');
      if (token !== version) return;
      const groups = data.filter((g) => g.skills?.length);
      const group = groups.find((g) => g.id === route.collection) || groups[0];
      if (!group) throw Error('No bundled collections are available.');
      const s = group.skills.find((s) => s.name === route.skill) || group.skills[0];
      $('#sl-catalog').innerHTML =
        tabset(
          groups.map((g) => g.name),
          group.name,
        ) +
        '<div class="sl-feature"><div>' +
        deck(s) +
        '</div><div><h2>' +
        esc(label(s)) +
        '</h2><p>' +
        esc(s.description) +
        '</p>' +
        '<div class="sl-buttons">' +
        btn('try', 'Review skill', 'plus', true) +
        btn('browse', 'Full collection', 'library') +
        '</div></div></div>' +
        '<div class="sl-strip">' +
        group.skills
          .map(
            (item, i) =>
              '<button data-pick="' +
              i +
              '" aria-pressed="' +
              (item === s) +
              '">' +
              cover(item) +
              '<span>' +
              esc(label(item)) +
              '</span></button>',
          )
          .join('') +
        '</div>';
      const catalog = $('#sl-catalog');
      catalog.onclick = async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.slTab) {
          e.stopPropagation();
          route.collection = groups.find((g) => g.name === b.dataset.slTab).id;
          route.skill = null;
          return discover(route);
        }
        if (b.dataset.pick) {
          route.skill = group.skills[Number(b.dataset.pick)].name;
          const x = catalog.querySelector('.sl-strip').scrollLeft;
          await discover(route);
          const strip = stage.querySelector('.sl-strip');
          if (strip) {
            strip.scrollLeft = x;
            strip.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
          }
        }
        if (b.dataset.sl === 'try') {
          if (activeDraft || activeJob) return toast('Finish the current review first.');
          b.disabled = true;
          try {
            const result = await api('/api/collection-preview', {
              collection: group.id,
              names: [s.name],
              target: collectionTarget,
            });
            previewPackage(result);
          } catch (error) {
            notify(error);
          } finally {
            b.disabled = false;
          }
        }
        if (b.dataset.sl === 'browse') {
          await switchLayout(true);
          if (root.hidden) {
            activeCollection = group.id;
            $('#mainnav [data-manage-tab="discover"]').click();
          }
        }
      };
    } catch (error) {
      if (token === version) $('#sl-catalog').textContent = error.message;
    }
  }
  function packageChoice(s, mode) {
    if (projectSelection && !s.harnesses.includes(projectAgent)) {
      const picker = $('#project-agent');
      picker.value = agent(s);
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    }
    clearFilters();
    exportPackageForm(mode, new Set([s.id]));
  }
  const actions = {
    clear() {
      const input = $('#sl-query');
      input.value = '';
      input.oninput();
      input.focus();
    },
    copy: copyOne,
    detail: open,
    edit,
    art: (s) => gallery.open(s.name),
    origin: (s) => maintProvenance(s.id),
    backup: maintenanceHome,
    theme() {
      root.querySelector('[data-theme-toggle]').click();
      options('settings');
    },
    async motion() {
      if (!mark.matches) await changePrefs((p) => ({ ...p, reduced: !p.reduced }));
      options('settings');
    },
    preferences: () => $('#library-settings').click(),
    'project-tools': () => $('#manage-projects').click(),
    'import-web': () => $('#import-skill').click(),
    'import-claude': () => claudeImport(),
    'import-package': importPackageForm,
    scope(s, b) {
      chooseScope(b.dataset.scope);
      current = '';
      return go('home');
    },
    check: () => $('#check-skill-updates').click(),
    receive: () => openNearby('receive'),
    send: (s) => packageChoice(s, 'send'),
    export: (s) => packageChoice(s, 'file'),
    async download(s) {
      const file = await maintApi('installed-files', { id: s.id });
      if (!file.text || file.message) throw Error(file.message || 'Unable to read this skill.');
      maintTextDownload('SKILL.md', file.text);
    },
  };
  root.addEventListener('click', async (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const key = button.dataset.sl;
    if (button.dataset.slTab) {
      here().tab = button.dataset.slTab;
      await draw();
      stage.querySelector('.sd-tabs [aria-pressed=true]')?.focus({ preventScroll: true });
      return;
    }
    if (!key) return;
    const id = button.closest('[data-sl-id]')?.dataset.slId;
    const s = id ? rows().find((r) => r.id === id) : selectedEntry();
    if (id && !s) return toast('That skill was removed. Please refresh.');
    try {
      if (Object.hasOwn(actions, key)) await actions[key](s, button);
      else if (items.some(([x]) => x === key) || key === 'search')
        await go(key, key === 'share' ? s?.id : undefined);
    } catch (error) {
      notify(error);
    }
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if (root.hidden || $('dialog[open]')) return;
      const modifier = e.ctrlKey || e.metaKey;
      const text = e.target.closest('input,select,textarea,[contenteditable]');
      const key = e.key.toLowerCase();
      if (key === 'escape') {
        if (!menu.hidden) toggleMenu(false, true);
        else returnView();
      } else if ((modifier && key === 'k') || (!modifier && key === '/' && !text)) {
        if (here().view === 'search') $('#sl-query').focus();
        else go('search');
      } else if (modifier && key === 'e' && !text && !ed.active() && selectedEntry())
        edit(selectedEntry());
      else return;
      e.stopImmediatePropagation();
      e.preventDefault();
    },
    true,
  );
  window.addEventListener('skilldesk-bookmarks', () => {
    if (root.hidden) return;
    if (here().view === 'saved') paintResults(here());
    else
      for (const b of root.querySelectorAll('[data-bookmark]')) {
        const active = saved.includes(b.dataset.bookmark);
        b.setAttribute('aria-pressed', active);
        b.title = active ? 'Remove from Saved' : 'Save bookmark';
        b.setAttribute('aria-label', b.title);
      }
  });
  window.addEventListener('skilldesk-artwork', async (e) => {
    for (const s of rows().filter(
      (s) => s.name === e.detail && Number.isInteger(prefs.covers[s.id]),
    ))
      await setCover(s.id, null);
    if (!root.hidden && !ed.active()) draw().catch(notify);
  });
  function artLoaded() {
    if (!ready || root.hidden || ed.active()) return;
    if (rows().some((s) => gallery.custom(s.name))) catalogChanged();
  }
  async function start() {
    let classic = false;
    try {
      const [layoutChoice, settings] = await deskStore.read([layouts, pref]);
      classic = layoutChoice === 'detailed';
      if (settings?.covers && typeof settings.covers === 'object') prefs = settings;
    } catch (err) {
      notify(err);
    }
    root.classList.toggle('sl-reduced', reduced());
    current = location.hash ? selected : '';
    ready = true;
    layout(classic);
  }
  document.addEventListener('DOMContentLoaded', start);
  return { page, back, cover, icon, refresh, setCover, artLoaded, catalogChanged };
})();
