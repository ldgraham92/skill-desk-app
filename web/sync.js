let lastCatalog = '',
  descriptionStatus;
function paintDescriptions() {
  const box = $('#description-options'),
    s = descriptionStatus;
  if (!box || !s) return;
  const signature = JSON.stringify(s);
  if (box.dataset.state === signature) return;
  box.dataset.state = signature;
  box.innerHTML = s.enabled
    ? `<h3>AI descriptions</h3><p>Each description sends skill documents to your selected agent and uses its allowance. Existing descriptions stay available.</p><label class="checkbox-label"><input type="checkbox" id="auto-descriptions" ${s.automatic ? 'checked' : ''}>Write descriptions for new skills automatically</label><p role="status">${s.total ? s.done + ' of ' + s.total + ' processed' : ''} ${s.paused ? 'Paused' : ''}</p><div class="manage-actions">${s.running ? '<button class="button" data-author="pause">Pause</button><button class="button" data-author="cancel">Cancel</button>' : `<button class="button" data-author="start" ${s.missing ? '' : 'disabled'}>Write descriptions for ${s.missing} skills</button>`}</div>`
    : window.skillDeskMode === 'preview'
      ? '<p>AI descriptions are off while agents are disconnected.</p>'
      : '<p>AI descriptions are disabled by --no-author.</p>';
}
document.addEventListener('click', async (e) => {
  const action =
    e.target.dataset.author ||
    (e.target.id === 'auto-descriptions' ? (e.target.checked ? 'on' : 'off') : '');
  if (!action) return;
  const control = e.target;
  control.disabled = true;
  try {
    descriptionStatus = await api('/api/descriptions', { action });
    paintDescriptions();
  } catch (err) {
    if (control.id === 'auto-descriptions') control.checked = descriptionStatus.automatic;
    toast(err.message);
  } finally {
    control.disabled = false;
  }
});
// Capture only the replaced view. Keep dialogs and the search field alive.
function refreshView(draw) {
  const content = $('#content');
  const [x, y] = [scrollX, scrollY];
  const active = document.activeElement;
  const saved = [];
  function selector(el) {
    if (el.id) return '#' + CSS.escape(el.id);
    const key = [...el.attributes].find((a) => a.name.startsWith('data-') && a.value);
    if (key)
      return (
        el.localName +
        '[' +
        key.name +
        '="' +
        CSS.escape(key.value) +
        '"]' +
        (el.classList.contains('library-name') ? '.library-name' : '')
      );
    const row = el.closest('.library-row');
    if (row && el.parentElement === row) return selector(row) + ' > ' + el.localName;
    if (el === row) return '.library-row:has(' + selector(row.querySelector('.library-name')) + ')';
    const parent = el.parentElement;
    return (
      selector(parent) +
      ' > ' +
      el.localName +
      ':nth-child(' +
      ([...parent.children].indexOf(el) + 1) +
      ')'
    );
  }
  for (const el of content.querySelectorAll(
    'details,input,textarea,select,.skill-list,.detail,.library-list,:focus',
  )) {
    saved.push({
      key: selector(el),
      focused: el === active,
      open: el.open,
      value: el.id === 'use-agent' ? undefined : el.value,
      checked: el.checked,
      top: el.scrollTop,
      left: el.scrollLeft,
      start: el.selectionStart,
      end: el.selectionEnd,
    });
  }
  draw();
  for (const state of saved) {
    const el = document.querySelector(state.key);
    if (!el) continue;
    for (const key of ['open', 'value', 'checked'])
      if (state[key] !== undefined) el[key] = state[key];
    if (state.focused) el.focus({ preventScroll: true });
    if (state.start != null) el.setSelectionRange(state.start, state.end);
    el.scrollTop = state.top;
    el.scrollLeft = state.left;
  }
  scrollTo(x, y);
}

// Manual and event-driven refreshes can complete in either order.
let catalogRequest = 0;
let catalogApplied = 0;
async function syncCatalog() {
  const request = ++catalogRequest;
  try {
    const response = await fetch('/api/skills', { cache: 'no-store' });
    if (!response.ok) throw Error('Sync unavailable');
    const data = await response.json();
    if (request < catalogApplied) return;
    catalogApplied = request;
    descriptionStatus = data.descriptions;
    paintDescriptions();
    const signature = JSON.stringify(data.skills);
    if (signature !== lastCatalog) {
      lastCatalog = signature;
      skills.splice(0, skills.length, ...data.skills);
      gallery.load(skills).then(() => window.Sleeves?.artLoaded());
      window.Sleeves?.catalogChanged();
      if (view !== 'manage') refreshView(render);
    }
    const footer = document.querySelector('.sidebar footer');
    const wasOpen = footer.querySelector('details')?.open;
    footer.textContent = data.scannedAt
      ? 'Scanned ' +
        new Date(data.scannedAt * 1000).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })
      : data.status;
    if (data.errors.length) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Sync errors';
      details.open = !!wasOpen;
      details.append(summary);
      const text = document.createElement('pre');
      text.style.whiteSpace = 'pre-wrap';
      text.textContent = data.errors.join('\n');
      details.append(text);
      footer.append(details);
    }
  } catch (e) {
    if (request < catalogApplied) return;
    document.querySelector('.sidebar footer').textContent =
      'Server disconnected. Showing last loaded skills.';
  }
}
// Templates may finish loading before this script. The initial render already
// reads them. Subscribe to later changes only once refreshView is available.
for (const event of ['skilldesk-templates', 'skilldesk-insights']) {
  window.addEventListener(event, () => {
    if (isLibrary()) refreshView(render);
  });
}
// Boot only once the dialog handlers, renderer and focus restoration are ready.
render();
loadProjects().catch((e) => toast(e.message));
loadManage();
syncCatalog();
const catalogEvents = new EventSource('/api/events');
catalogEvents.onmessage = () => {
  syncCatalog();
  window.dispatchEvent(new Event('skilldesk-change'));
};

// Navigation only. Never resume a request or store agent content here.
window.rememberLibrary = () => {
  catalogEvents.close();
  sessionStorage.removeItem('skill-desk-job');
  sessionStorage.setItem(
    'library-place',
    JSON.stringify({
      view,
      selected,
      category,
      query,
      manageTab,
      activeCollection,
      collectionTarget,
      projectSelection,
      projectAgent,
      y: scrollY,
      top: $('.skill-list')?.scrollTop || scrollList,
      agent: useAgent,
      reading: document.body.classList.contains('reading'),
      harnessFilter,
      librarySource,
      filters,
    }),
  );
};
async function recoverLibrary() {
  const value = sessionStorage.getItem('library-place');
  if (!value) return;
  sessionStorage.removeItem('library-place');
  const place = JSON.parse(value);
  await Promise.all([syncCatalog(), loadManage(), loadProjects()]);
  ({ view, selected, category, query, manageTab, projectSelection, projectAgent } = place);
  if (projectSelection && !selectedProject()) projectSelection = '';
  collectionTarget = projectSelection
    ? projectAgent
    : place.projectSelection
      ? 'shared'
      : place.collectionTarget || 'shared';
  harnessFilter = place.harnessFilter || 'all';
  librarySource = place.librarySource || 'all';
  filters = place.filters || {};
  lastSelected = selected;
  useAgent = place.agent || '';
  document.body.classList.toggle('reading', Boolean(place.reading));
  $('#search').value = query;
  if (view === 'manage') {
    await selectManageTab(manageTab);
    if (manageTab === 'discover' && collectionData?.some((c) => c.id === place.activeCollection)) {
      activeCollection = place.activeCollection;
      renderManage();
    }
  } else render();
  scrollList = place.top || 0;
  if ($('.skill-list')) $('.skill-list').scrollTop = scrollList;
  scrollTo(0, place.y);
  toast('Local service restarted. Interrupted requests were not repeated.');
}
recoverLibrary();
