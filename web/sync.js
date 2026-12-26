let lastCatalog = '';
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
      value: el.value,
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
document.querySelector('.subtitle').textContent = 'YOUR SKILL LIBRARY';
async function syncCatalog() {
  try {
    const response = await fetch('/api/skills', { cache: 'no-store' });
    if (!response.ok) throw Error('Sync unavailable');
    const data = await response.json();
    const signature = JSON.stringify(data.skills);
    if (signature !== lastCatalog) {
      lastCatalog = signature;
      skills.splice(0, skills.length, ...data.skills);
      if (view !== 'manage') refreshView(render);
    }
    const footer = document.querySelector('.sidebar footer');
    const wasOpen = footer.querySelector('details')?.open;
    footer.textContent = data.status;
    if (data.errors.length) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Sync errors';
      details.open = !!wasOpen;
      details.append(summary);
      const text = document.createElement('pre');
      text.style.whiteSpace = 'pre-wrap';
      text.textContent = data.errors.join('\\n');
      details.append(text);
      footer.append(details);
    }
  } catch (e) {
    document.querySelector('.sidebar footer').textContent =
      'Server disconnected. Showing last loaded skills.';
  }
}
syncCatalog();
const catalogEvents = new EventSource('/api/events');
catalogEvents.onmessage = () => {
  syncCatalog();
  window.dispatchEvent(new Event('skilldesk-change'));
};
