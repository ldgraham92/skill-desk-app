'use strict';
const skills = JSON.parse(document.getElementById('skill-data').textContent),
  $ = (s) => document.querySelector(s),
  esc = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
let saved = window.skillDeskSaved || [];
let bookmarkWrites = Promise.resolve();
let view = 'all',
  category = '',
  selected = location.hash.slice(1),
  query = '',
  timer;
const cats = ['Understand', 'Design', 'Build', 'Verify', 'Write', 'Continue'];
$('#categories').innerHTML = cats.map((c) => `<button data-category="${c}">${c}</button>`).join('');
const list = (a) => `<ul>${(a || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
function toast(t) {
  $('#toast').textContent = t;
  clearTimeout(timer);
  timer = setTimeout(() => ($('#toast').textContent = ''), 3200);
}
function skillName(s) {
  return s.name || s.id;
}
function promptProvider(s) {
  if (typeof projectSelection !== 'undefined' && projectSelection) return projectAgent;
  return typeof harnessFilter !== 'undefined' && harnessFilter !== 'all'
    ? harnessFilter
    : (s.harnesses || ['codex'])[0];
}
function skillInvocation(s, agent = promptProvider(s)) {
  return (
    (agent === 'opencode' ? 'Use the ' : ['claude', 'cursor'].includes(agent) ? '/' : '$') +
    skillName(s) +
    (agent === 'opencode' ? ' skill.' : '')
  );
}
function skillPrompt(s, agent = promptProvider(s)) {
  const name = skillName(s);
  const invocation = skillInvocation(s, agent);
  let invoked = false;
  const prompt = String(s.prompt || '').replace(
    new RegExp(
      '(^|[\\s`(])[$/]' +
        name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
        '(?=$|[\\s`,;!?)]|\\.(?:\\s|$))',
      'g',
    ),
    (_, before) => {
      invoked = true;
      return before + (agent === 'opencode' ? name + ' skill' : invocation);
    },
  );
  // An authored example can be plain task text. Keep an explicit invocation
  // in the command preview and the clipboard even when it was omitted.
  if (!invoked && !(agent === 'opencode' && prompt.startsWith(invocation)))
    return (invocation + ' ' + prompt).trim();
  return agent === 'opencode' && prompt.startsWith(name + ' skill') ? 'Use the ' + prompt : prompt;
}
function overview() {
  return '<div class="page"><h1>Using Skill-Desk</h1><p>Choose a personal or project library, then select a skill to see its prompt, files and installed copies. Codex uses $name, Claude Code and Cursor use /name, and OpenCode accepts a request in plain language.</p><p>Descriptions can be written by your selected agent when you opt in under Settings. Check the installed instructions for the source.</p><button class="button" data-view="all">Open Library</button></div>';
}
function reference() {
  return `<div class="page"><span class="eyebrow">Keep this beside your task</span><div class="reference-heading"><h1>Quick reference</h1><button class="button" id="print-cheatsheet" ${filtered().length ? '' : 'disabled'}>Print Cheatsheet</button></div><p class="lead">Choose by the job in front of you. Open an entry for a ready-to-copy example.</p><table class="reference"><thead><tr><th>Invoke</th><th>Use it to</th><th>Starts</th></tr></thead><tbody>${filtered()
    .map(
      (s) =>
        `<tr><td><button class="text-link" data-skill="${esc(s.id)}"><code>${esc(skillInvocation(s))}</code></button></td><td>${esc(s.summary)}</td><td>${esc(s.invocationLabel)}</td></tr>`,
    )
    .join(
      '',
    )}</tbody></table>${filtered().length ? '' : '<p>No matching skills. Try a shorter search.</p>'}<p class="check">Print the skills shown here, using the current search and provider filters.</p></div>`;
}
async function copy(id, agent, button) {
  const s = skills.find((row) => row.id === id);
  const template =
    typeof window !== 'undefined' && window.QuickSkills
      ? window.QuickSkills.prompt(s, agent)
      : null;
  if (template?.includes('{{')) return window.QuickSkills.fill(s, agent);
  const text = template ?? skillPrompt(s, agent).trim();
  function confirmed() {
    if (!button) return toast('Prompt copied');
    const label = 'Copied for ' + harnessLabel(agent);
    button.textContent = '✓ ' + label;
    toast(label);
    clearTimeout(button.undoLabel);
    button.undoLabel = setTimeout(() => {
      button.textContent = 'Copy prompt';
    }, 2200);
  }
  try {
    if (!navigator.clipboard) throw Error();
    await navigator.clipboard.writeText(text);
    confirmed();
    return true;
  } catch {
    let el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('aria-label', 'Prompt to copy');
    el.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px';
    document.body.append(el);
    el.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {}
    el.remove();
    button?.focus();
    if (ok) {
      confirmed();
      return true;
    } else {
      toast('Copy unavailable. Select the prompt text and copy it.');
      let p = document.querySelector('#exact-command');
      if (p) {
        let r = document.createRange();
        r.selectNodeContents(p);
        let sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      }
    }
  }
}
document.addEventListener('click', async (e) => {
  let b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.view) {
    const stay =
      ['all', 'manage'].includes(view) &&
      ['all', 'manage'].includes(b.dataset.view) &&
      manageTab === 'installed';
    view = b.dataset.view;
    if (!stay) {
      category = '';
      query = $('#search').value = '';
    }
    if (view !== 'manage') manageTab = 'installed';
    document.body.classList.remove('reading');
    render();
  } else if (b.dataset.category) {
    category = b.dataset.category === category ? '' : b.dataset.category;
    view = 'all';
    render();
  } else if (b.dataset.skill) {
    if (!b.classList.contains('skill-row')) {
      view = 'all';
      clearFilters();
    }
    select(b.dataset.skill);
  } else if (b.dataset.copy) copy(b.dataset.copy, b.dataset.agent, b);
  else if (b.id === 'save' || b.dataset.bookmark) {
    const id = b.dataset.bookmark || selected;
    // Preferences store the whole list. Serialize clicks and build each new
    // list from the last successful write, so failed saves can be retried.
    bookmarkWrites = bookmarkWrites.then(async () => {
      const next = saved.includes(id) ? saved.filter((x) => x !== id) : [...saved, id];
      try {
        await api('/api/preferences', { saved: next });
      } catch {
        toast('Could not update Saved. Please retry.');
        return;
      }
      saved = next;
      window.dispatchEvent(new Event('skilldesk-bookmarks'));
      if (isLibrary()) refreshView(render);
      toast('Saved list updated');
    });
  } else if (b.id === 'reset') {
    view = 'all';
    category = '';
    query = '';
    $('#search').value = '';
    render();
  } else if (b.id === 'print-cheatsheet') printCheatsheet();
});
$('#search').addEventListener('input', (e) => {
  query = e.target.value;
  if (view === 'overview') view = 'all';
  document.body.classList.remove('reading');
  render();
});
document.addEventListener('keydown', (e) => {
  if (
    e.key === '/' &&
    !document.querySelector('dialog[open]') &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) &&
    !document.activeElement.isContentEditable
  ) {
    e.preventDefault();
    if (document.body.classList.contains('show-nav')) showNav(false);
    document.body.classList.remove('reading');
    $('#search').focus();
  }
  if (e.key === 'Escape' && document.activeElement === $('#search')) {
    $('#search').value = '';
    query = '';
    render();
  }
});
function printCheatsheet() {
  const rows = filtered();
  if (!rows.length) return;
  $('#printguide').innerHTML =
    '<h1>Skill-Desk cheatsheet</h1><p>' +
    rows.length +
    ' ' +
    (rows.length === 1 ? 'skill' : 'skills') +
    ' · Current Quick Reference filters</p><table class="reference"><thead><tr><th>Invoke</th><th>Use it to</th><th>Starts</th></tr></thead><tbody>' +
    rows
      .map(
        (s) =>
          `<tr><td><code>${esc(skillInvocation(s))}</code></td><td>${esc(s.summary)}</td><td>${esc(s.invocationLabel)}</td></tr>`,
      )
      .join('') +
    '</tbody></table>';
  window.print();
}
