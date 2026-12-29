'use strict';

// This editor owns one working text buffer. Nothing writes into a skill directory
// until the user reviews a staged, server-validated folder and confirms its digest.
window.SleeveEditor = (() => {
  let session = null;
  const wide = matchMedia('(min-width: 960px)');
  const icons = (name, size = 18) => window.Sleeves.icon(name, size);
  const labels = { edit: 'Edit skill', copy: 'Edit a copy', new: 'New skill' };
  const saveLabels = { edit: 'Save changes', copy: 'Save local copy', new: 'Create skill' };
  const tools = [
    ['bold', 'Bold', '**', '**'],
    ['italic', 'Italic', '_', '_'],
    ['link-2', 'Link', '[', '](https://example.com)', 'link text'],
    ['list', 'Bullet list', () => '- ', '', 'Task'],
    ['list-ordered', 'Numbered list', (i) => i + 1 + '. ', '', 'Step'],
    ['code', 'Inline code', '`', '`', 'code'],
  ];

  // Preview text, never HTML. Only emit our own fixed tags and always escape the
  // text fragments separately. Link titles and image descriptions stay inert.
  function inline(text) {
    const tokens = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_|!?\[([^\[\]]*)\]\([^()]*\)/g;
    let output = '',
      start = 0;
    for (const m of text.matchAll(tokens)) {
      const tag = m[1] ? 'code' : m[2] ? 'strong' : m[3] || m[4] ? 'em' : 'span';
      output +=
        esc(text.slice(start, m.index)) +
        '<' +
        tag +
        (tag === 'span' ? ' class="sd-link"' : '') +
        '>' +
        esc(m[1] || m[2] || m[3] || m[4] || m[5] || 'Image') +
        '</' +
        tag +
        '>';
      start = m.index + m[0].length;
    }
    return output + esc(text.slice(start));
  }

  function markdown(text) {
    const rows = String(text ?? '')
      .replace(/\r\n?/g, '\n')
      .split('\n');
    if (rows.length > 5000) return '<div class="sd-read"><pre>' + esc(text) + '</pre></div>';
    let block = '',
      fence = '',
      out = '<div class="sd-read">';
    function switchTo(next) {
      if (block === next) return;
      if (block) out += '</' + block + '>';
      block = next;
      if (block) out += '<' + block + '>';
    }
    for (const row of rows) {
      const delimiter = row.match(/^\s{0,3}(```|~~~)/)?.[1];
      if (delimiter && (!fence || fence === delimiter)) {
        fence = fence ? '' : delimiter;
        switchTo(fence ? 'pre' : '');
      } else if (fence) out += esc(row) + '\n';
      else if (!row.trim()) switchTo('');
      else {
        const heading = row.match(/^(#{1,6})\s+(.*)$/);
        const item = row.match(/^\s*([-+*]|\d+[.)])\s+(.*)$/);
        if (heading) {
          switchTo('');
          const tag = 'h' + heading[1].length;
          out += '<' + tag + '>' + inline(heading[2]) + '</' + tag + '>';
        } else if (item) {
          switchTo(/^\d/.test(item[1]) ? 'ol' : 'ul');
          out += '<li><span>' + inline(item[2]) + '</span></li>';
        } else if (/^>\s?/.test(row)) {
          switchTo('blockquote');
          out += inline(row.replace(/^>\s?/, '')) + '\n';
        } else if (/^---+$/.test(row)) {
          switchTo('');
          out += '<hr>';
        } else {
          switchTo('p');
          out += inline(row) + (row.endsWith('  ') ? '<br>' : '\n');
        }
      }
    }
    switchTo('');
    return out + '</div>';
  }

  function diff(text) {
    const rows = (text || '').split('\n');
    if (rows[0]?.startsWith('--- ') && rows[1]?.startsWith('+++ ')) rows.splice(0, 2);
    if (rows.length > 4000) return '<pre>' + esc(text) + '</pre>';
    return rows
      .map((line) => {
        const kind = line.startsWith('+') ? 'ins' : line.startsWith('-') ? 'del' : '';
        const prefix = kind === 'ins' ? '+' : kind === 'del' ? '−' : ' ';
        const content = kind || line.startsWith(' ') ? line.slice(1) : line;
        return `<div class="${kind}"><div><span>${prefix}</span><code>${esc(content || ' ')}</code></div></div>`;
      })
      .join('');
  }

  function titleFor(target) {
    return target === 'shared' ? 'Default library' : harnessLabel(target);
  }

  function cover(s, index = s.data.cover) {
    return window.Sleeves.cover(
      s.entry || { id: s.data.id, name: s.data.name || 'new-skill' },
      index,
    );
  }

  function report(s, err) {
    const box = s.find('.ed-error');
    if (!box) return;
    box.textContent = err?.message || err || '';
    if (err) box.scrollIntoView({ block: 'nearest' });
  }

  function status(s, label, pending = false) {
    const node = s.find('.ed-status span');
    if (!node) return;
    node.innerHTML = '<i' + (pending ? ' data-pending' : '') + '></i>' + esc(label);
  }

  // Serialize autosaves. A delayed write may never overtake a newer edit,
  // a confirmed save, or a user's decision to discard.
  function flush(s) {
    clearTimeout(s.timer);
    if (!s.dirty) return Promise.resolve();
    const snapshot = { ...s.data },
      generation = s.generation;
    if (s.queued === generation) return s.saving;
    s.queued = generation;
    s.saving = s.saving
      .catch(() => {})
      .then(async () => {
        try {
          await maintApi('editor-save', snapshot);
          if (generation === s.generation) {
            s.dirty = false;
            s.recovered = true;
            status(s, 'Local draft saved');
          }
        } catch (error) {
          if (generation === s.generation) {
            s.queued = null;
            status(s, 'Draft not saved', true);
            report(s, error);
          }
          throw error;
        }
      });
    return s.saving;
  }

  function changed(s) {
    report(s, '');
    s.dirty = true;
    s.generation++;
    status(s, 'Saving draft…', true);
    clearTimeout(s.timer);
    s.timer = setTimeout(() => flush(s).catch(() => {}), 350);
  }

  async function release(s) {
    if (s.preview?.draft) await api('/api/discard', { draft: s.preview.draft });
    s.preview = null;
  }

  async function lock(s, task) {
    if (s !== session || s.busy) return false;
    s.busy = true;
    s.box.inert = true;
    s.box.setAttribute('aria-busy', 'true');
    report(s, '');
    try {
      await task();
      return true;
    } catch (error) {
      report(s, error);
      return false;
    } finally {
      s.busy = false;
      s.box.inert = false;
      s.box.removeAttribute('aria-busy');
    }
  }

  async function canLeave() {
    const s = session;
    if (!s) return true;
    return lock(s, async () => {
      await flush(s);
      await release(s);
      session = null;
    });
  }

  async function back() {
    const s = session;
    if (!s) return window.Sleeves.back();
    if (s.busy) return;
    if (s.preview) {
      if (await lock(s, () => release(s))) write(s);
    } else if (await canLeave()) {
      if (s.fromDrafts) await drafts();
      else window.Sleeves.back();
    }
  }

  async function remove(s) {
    const removed = await lock(s, async () => {
      clearTimeout(s.timer);
      await s.saving.catch(() => {});
      await release(s);
      await maintApi('editor-delete', { id: s.data.id, mode: s.data.mode });
      session = null;
    });
    if (removed) {
      if (s.fromDrafts) await drafts();
      else window.Sleeves.back();
    }
  }

  function toggleDiscard(s, show) {
    const el = s.find('.ed-discard');
    el.hidden = !show;
    if (show) {
      el.scrollIntoView({ block: 'nearest' });
      el.querySelector('button').focus();
    } else s.find('.ed-under button').focus();
  }

  function format(s, tool) {
    const [, , left, right, hint = 'text'] = tool;
    const t = s.find('#ed-body'),
      text = t.value;
    let i = t.selectionStart,
      j = t.selectionEnd,
      insert,
      selectStart = i,
      selection;
    if (typeof left === 'function') {
      i = i ? text.lastIndexOf('\n', i - 1) + 1 : 0;
      const end = text.indexOf('\n', j > i && text[j - 1] === '\n' ? j - 1 : j);
      j = end < 0 ? text.length : end;
      selectStart = i;
      insert = selection = (text.slice(i, j) || hint)
        .split('\n')
        .map((line, n) => left(n) + line)
        .join('\n');
    } else {
      selection = text.slice(i, j) || hint;
      insert = left + selection + right;
      selectStart += left.length;
    }
    t.focus();
    t.setRangeText(insert, i, j, 'end');
    t.setSelectionRange(selectStart, selectStart + selection.length);
    t.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function renderReading(s) {
    const reading = s.find('.ed-reading');
    if (!reading || reading.hidden) return;
    const y = reading.scrollTop;
    reading.innerHTML = markdown(s.data.body);
    reading.scrollTop = y;
  }

  function selectView(s, name) {
    const room = wide.matches;
    s.view = name === 'Split view' && !room ? 'Write' : name;
    s.box.classList.toggle('ed-split', s.view === 'Split view');
    for (const button of s.box.querySelectorAll('[data-ed-view]')) {
      button.hidden = !room && button.dataset.edView === 'Split view';
      button.setAttribute('aria-pressed', button.dataset.edView === s.view);
      button.querySelector('i').hidden = button.dataset.edView !== s.view;
    }
    s.find('.ed-reading').hidden = s.view === 'Write';
    s.find('.ed-write').hidden = s.view === 'Preview';
    renderReading(s);
  }
  wide.addEventListener('change', () => {
    if (session?.find('#ed-body')) selectView(session, session.view);
  });

  function heading(s, title, label) {
    const { mode, target } = s.data;
    const subtitle =
      mode === 'new'
        ? 'New local draft'
        : mode === 'copy'
          ? 'Local copy of ' + (s.entry?.name || s.data.name)
          : (s.entry?.name || s.data.name) + ' · ' + titleFor(target);
    return `<div class="ed-heading">
       <button class="ed-art" aria-label="Change cover" title="Change cover" ${s.preview || s.stale ? 'disabled' : 'aria-expanded="false"'}>${cover(s)}${s.preview || s.stale ? '' : '<i>' + icons('image', 14) + '</i>'}</button>
       <div class="ed-heading-name"><h1 tabindex="-1">${esc(title)}</h1><span>${esc(subtitle)}</span></div>
       ${label ? `<button class="sd-btn sd-strong ed-go">${icons('check', 19)}${esc(label)}</button>` : ''}
       </div>`;
  }

  function editorMarkup(s) {
    const { mode, target } = s.data;
    const copy = mode === 'copy';
    return `${heading(s, labels[mode], s.stale ? null : 'Review changes')}
      <div class="ed-gallery" hidden>${Array.from({ length: 9 }, (_, i) => `<button aria-label="Cover ${i + 1}" aria-pressed="${s.data.cover === i}" data-ed-cover="${i}">${cover(s, i)}</button>`).join('')}</div>
      ${s.stale ? '<p class="ed-alert">' + esc(s.stale) + ' Select and copy your work before discarding this draft.</p>' : ''}
      <div class="ed-meta">
        <label>Name<input id="ed-name" maxlength="63" placeholder="my-skill" autocomplete="off" spellcheck="false" ${mode === 'edit' || s.stale ? 'readonly' : ''}></label>
        <label>Description<textarea id="ed-description" rows="1" maxlength="1024" placeholder="When should the agent use this skill?" ${s.stale ? 'readonly' : ''}></textarea></label>
        ${mode === 'edit' ? '' : `<label>Agent<select id="ed-target" ${s.stale ? 'disabled' : ''}><option value="shared">Default library</option>${agentOptions(target)}</select></label>`}
      </div>
      <div class="sd-tabs" role="group" aria-label="Editor view">
      ${['Write', 'Preview', 'Split view'].map((name) => `<button data-ed-view="${name}">${name}<i hidden></i></button>`).join('')}
      </div>
      <div class="ed-surface">
        <div class="ed-write">
          <div class="ed-toolbar" role="group" aria-label="Markdown formatting">
            ${tools.map(([name, label], i) => `<button ${s.stale ? 'disabled' : ''} data-ed-format="${i}" aria-label="${label}" title="${label}">${icons(name)}</button>`).join('')}
            <span>SKILL.md</span>
          </div>
          <textarea aria-label="Skill instructions" id="ed-body" spellcheck="false" maxlength="200000" placeholder="Write your instructions in Markdown…" ${s.stale ? 'readonly' : ''}></textarea>
        </div>
        <div class="ed-reading" tabindex="0" aria-label="Formatted instructions"></div>
        <div class="ed-status"><span role="status"><i></i>${s.stale ? 'Read-only draft' : s.recovered ? 'Local draft saved' : 'Saved locally as you type'}</span><span></span></div>
      </div>
      <div class="ed-under"><span>${copy ? icons('lock-keyhole', 15) + ' Original stays unchanged' : icons('clock-3', 15) + ' Drafts stay on this computer'}</span><button>${icons('trash-2', 15)} Discard draft</button></div>
      <div class="ed-discard" hidden><b>Discard this draft?</b><button class="sd-btn">Keep editing</button><button class="sd-btn sd-strong">Discard</button></div>
      <p class="ed-alert ed-error" role="alert"></p>`;
  }
  function write(s) {
    s.box.innerHTML = editorMarkup(s);
    const { data, find } = s;
    const body = find('#ed-body');
    const name = find('#ed-name');
    const target = find('#ed-target');
    name.value = data.name;
    find('#ed-description').value = data.description;
    body.value = data.body;
    body.onkeydown = (event) => {
      if (
        s.stale ||
        event.isComposing ||
        !(event.ctrlKey || event.metaKey) ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const index = ['b', 'i'].indexOf(event.key.toLowerCase());
      if (index < 0) return;
      event.preventDefault();
      format(s, tools[index]);
    };
    if (target) target.value = data.target;
    for (const key of ['body', 'description', 'name', 'target']) {
      const el = find('#ed-' + key);
      if (!el || s.stale) continue;
      el.addEventListener(key === 'target' ? 'change' : 'input', () => {
        data[key] = el.value;
        changed(s);
        if (key === 'body' && s.view === 'Split view') {
          cancelAnimationFrame(s.frame);
          s.frame = requestAnimationFrame(() => renderReading(s));
        }
        if (key === 'target' || key === 'name') updateInvocation();
      });
    }
    function updateInvocation() {
      find('.ed-status span:last-child').textContent = data.name
        ? (data.target === 'codex' || data.target === 'shared' ? '$' : '/') + data.name
        : titleFor(data.target);
    }
    updateInvocation();
    const art = find('.ed-art'),
      gallery = find('.ed-gallery');
    art.onclick = () => {
      gallery.hidden = !gallery.hidden;
      art.setAttribute('aria-expanded', !gallery.hidden);
    };
    for (const button of gallery.querySelectorAll('button')) {
      button.onclick = () => {
        data.cover = Number(button.dataset.edCover);
        gallery.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        art.innerHTML = cover(s) + '<i>' + icons('image', 14) + '</i>';
        art.click();
        art.focus();
        changed(s);
      };
    }
    for (const button of s.box.querySelectorAll('[data-ed-view]')) {
      button.onclick = () => selectView(s, button.dataset.edView);
    }
    for (const button of s.box.querySelectorAll('[data-ed-format]')) {
      button.onmousedown = (e) => e.preventDefault();
      button.onclick = () => format(s, tools[Number(button.dataset.edFormat)]);
    }
    selectView(s, s.view);
    if (!s.stale) find('.ed-go').onclick = () => review(s);
    find('.ed-under button').onclick = () => toggleDiscard(s, true);
    find('.ed-discard button').onclick = () => toggleDiscard(s, false);
    find('.ed-discard .sd-strong').onclick = () => remove(s);
    find('h1').focus({ preventScroll: true });
    s.box.closest('#sl-page').scrollTop = 0;
  }

  function validate(s) {
    const { name, description, body } = s.data;
    function invalid(key, message) {
      report(s, message);
      if (key === 'body' && s.view === 'Preview') selectView(s, 'Write');
      s.find('#ed-' + key).focus();
      return false;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 63)
      return invalid(
        'name',
        'Use lowercase letters, numbers and single hyphens, up to 63 characters. For example, motion-rules.',
      );
    if (!description.trim()) return invalid('description', 'Describe when to use this skill.');
    if (!body.trim()) return invalid('body', 'Add instructions before reviewing.');
    return true;
  }

  async function review(s) {
    if (s.stale || s.preview || !validate(s)) return;
    const ready = await lock(s, async () => {
      await flush(s);
      const artOnly =
        s.data.mode === 'edit' &&
        Number.isInteger(s.data.cover) &&
        ['name', 'description', 'body'].every((field) => s.data[field] === s.base[field]);
      s.preview = artOnly ? { artOnly: true } : await maintApi('editor-preview', s.data);
    });
    if (!ready) return;
    const preview = s.preview;
    const item = preview.candidates?.[0];
    const edit = s.data.mode === 'edit' && !preview.artOnly;
    const warnings = [
      ...(item?.warnings || []),
      ...(item?.compatibility?.issues || []).map((issue) => issue.message),
    ];
    const summary = preview.artOnly
      ? 'Only the cover in Skill-Desk will change.'
      : edit
        ? 'Only SKILL.md will change. Skill-Desk will archive the current folder first.'
        : s.data.mode === 'copy'
          ? 'The original stays unchanged. The new skill gets its own copy of the included files.'
          : 'This creates a new skill in the selected library.';
    const destination = preview.review?.destination || preview.destination;
    s.box.classList.remove('ed-split');
    s.box.innerHTML = `${heading(s, 'Review changes', preview.artOnly ? 'Save cover' : saveLabels[s.data.mode])}
      <div class="ed-review">
      <p class="ed-hint">${summary}</p>
      <div class="ed-review-title"><div><strong>${esc(s.data.name)}</strong><small>${esc(titleFor(s.data.target))}${destination ? ' · ' + esc(destination) : ''}</small></div>
      <span class="ed-count">${s.data.body.trim().split(/\s+/).length} words</span></div>
      ${Number.isInteger(s.data.cover) ? '<div class="ed-delta"><span>Artwork</span> New cover selected</div>' : ''}
      ${
        item
          ? `<div class="ed-delta"><span>Files</span>${item.files.length} included · ${esc(item.invocation)}
        <details><summary>Review file list</summary><ul>${item.files.map((file) => '<li>' + esc(file) + '</li>').join('')}</ul></details></div>
        ${warnings.map((w) => '<p class="ed-hint">' + esc(w) + '</p>').join('')}
        <div class="ed-surface ed-diff">
          <div class="ed-diff-head">${icons('file-text', 16)} SKILL.md <span>Changes</span></div>
          <div class="ed-code" tabindex="0">${diff(preview.diff)}</div>
        </div>
        ${preview.truncated ? '<p class="ed-hint">The comparison is shortened. Check the complete file below before saving.</p>' : ''}
        <details ${preview.truncated ? 'open' : ''}><summary>Full SKILL.md</summary><pre tabindex="0">${esc(item.content)}</pre></details>`
          : ''
      }
      ${edit ? '<label class="ed-confirm"><input id="ed-reviewed" type="checkbox">I reviewed these changes. Archive the previous version.</label>' : ''}
      <div class="ed-operations"><button class="sd-btn ed-resume">${icons('arrow-left', 16)} Back to editor</button></div>
      <p class="ed-alert ed-error" role="alert"></p>
      </div>`;
    const save = s.find('.ed-go'),
      check = s.find('#ed-reviewed');
    if (check) {
      s.find('.ed-operations').append(save);
      save.disabled = true;
      check.onchange = () => {
        save.disabled = !check.checked;
      };
    }
    save.onclick = () => commit(s);
    s.find('.ed-resume').onclick = back;
    s.find('h1').focus({ preventScroll: true });
    s.box.closest('#sl-page').scrollTop = 0;
  }

  async function commit(s) {
    const { data, preview } = s;
    const editing = data.mode === 'edit';
    if (!preview || s.find('.ed-go').disabled || s.stale) return;
    let result;
    const done = await lock(s, async () => {
      if (preview.artOnly) {
        await window.Sleeves.setCover(data.id, data.cover);
      } else {
        const candidate = preview.candidates[0];
        if (!candidate.treeDigest || (editing && !preview.review?.fingerprint))
          throw Error('Please return to the editor and review this skill again.');
        result = await api(editing ? '/api/replace' : '/api/install', {
          draft: preview.draft,
          candidate: candidate.candidate,
          reviewDigest: candidate.treeDigest,
          ...(editing ? { fingerprint: preview.review.fingerprint } : {}),
        });
      }
      // Installation is final. Cleanup or refresh failures must never cause a
      // second install when a user retries.
      const cleanup = await Promise.allSettled([
        release(s),
        maintApi('editor-delete', { id: data.id, mode: data.mode }),
      ]);
      if (cleanup.some((r) => r.status === 'rejected'))
        toast('Saved. Check Drafts for a remaining working copy.');
      session = null;
    });
    if (!done) return;
    try {
      await window.Sleeves.refresh(
        data.name,
        preview.artOnly ? undefined : (data.cover ?? undefined),
        result?.root || s.entry?.library,
      );
    } catch (error) {
      s.box.innerHTML =
        '<p role="alert">Saved. Reopen the library to refresh this view. ' +
        esc(error.message) +
        '</p>';
    }
  }

  async function open(
    entry = null,
    mode = entry?.readOnly || entry?.linked ? 'copy' : entry ? 'edit' : 'new',
    recovery = null,
  ) {
    if (!(await canLeave())) return;
    await window.Sleeves.page(
      '<section class="ed-main"><p role="status">Opening editor…</p></section>',
      back,
    );
    const box = $('#sl-page .ed-main');
    if (!box) return;
    const id = entry?.id || '';
    const s = {
      entry: recovery && id ? skills.find((row) => row.id === id) || entry : entry,
      box,
      find: (sel) => box.querySelector(sel),
      fromDrafts: !!recovery,
      dirty: false,
      busy: true,
      view: 'Write',
      saving: Promise.resolve(),
      generation: 0,
    };
    session = s;
    try {
      const { saved, ...base } = await maintApi('editor-open', { id, mode });
      s.base = base;
      s.recovered = Boolean(saved);
      s.data = saved || { ...base };
      if (saved && saved.expected !== base.expected) {
        s.stale =
          'The source has changed since this draft was saved. Your draft is read-only to protect the newer version.';
      }
    } catch (error) {
      if (!recovery) {
        session = null;
        box.innerHTML =
          '<p class="ed-alert" role="alert">' +
          esc(entry?.linked ? 'Open the source folder to edit a linked skill.' : error.message) +
          '</p>';
        return;
      }
      s.stale = 'The source is unavailable. ' + error.message;
      s.data = recovery;
    } finally {
      s.busy = false;
    }
    write(s);
  }

  async function drafts() {
    if (!(await canLeave())) return;
    await window.Sleeves.page(
      '<section class="ed-main ed-drafts"><h1>Drafts</h1><p role="status">Looking for local drafts…</p></section>',
    );
    const box = $('#sl-page .ed-drafts');
    if (!box) return;
    try {
      const { drafts: items } = await maintApi('editor-drafts');
      if (!box.isConnected) return;
      box.innerHTML = `<h1>Drafts</h1>
        <p class="ed-sidebar">${items.length ? 'Resume a local edit. Only reviewed changes are applied to skills.' : 'Your unfinished edits will appear here.'}</p>
        ${items
          .map(
            (data, i) => `<button class="ed-entry" data-ed-index="${i}">
          ${cover({ data })}
          <span><strong>${esc(data.name || 'Untitled skill')}</strong><small>${esc(labels[data.mode])} · ${esc(titleFor(data.target))} · ${esc(new Date(data.savedAt * 1000).toLocaleString())}</small></span>
          ${icons('pen-line', 18)}
        </button>`,
          )
          .join('')}
        <div class="ed-operations ed-append">
          <button class="sd-btn sd-strong">New skill</button>
          <button class="sd-btn">Other saved previews</button>
        </div>`;
      for (const button of box.querySelectorAll('[data-ed-index]')) {
        const data = items[Number(button.dataset.edIndex)];
        button.onclick = () =>
          open(data.id ? { id: data.id, name: data.name } : null, data.mode, data);
      }
      box.querySelector('.ed-operations button').onclick = () => open();
      box.querySelector('.ed-operations button:last-child').onclick = () =>
        savedDraftsDialog().catch((err) => toast(err.message));
    } catch (error) {
      box.innerHTML = '<p role="alert">' + esc(error.message) + '</p>';
    }
  }

  document.addEventListener('keydown', (event) => {
    if (
      !session ||
      !session.box.isConnected ||
      event.key.toLowerCase() !== 's' ||
      (!event.ctrlKey && !event.metaKey) ||
      event.altKey
    )
      return;
    event.preventDefault();
    if (
      event.repeat ||
      session.busy ||
      document.querySelector('dialog[open],#sl-app [aria-expanded="true"]:not(.ed-art)')
    )
      return;
    if (!session.preview) session.find('.ed-go')?.click();
    else if (session.find('.ed-go:disabled')) session.find('#ed-reviewed')?.focus();
    else session.find('.ed-go')?.focus();
  });
  window.addEventListener('blur', () => {
    if (session?.dirty && !session.busy) flush(session).catch(() => {});
  });
  return { open, active: () => !!session, markdown, drafts, canLeave };
})();
