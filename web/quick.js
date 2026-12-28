'use strict';
(() => {
  // Templates belong to individual installed copies. Values typed into fields
  // live only in the open form, never in preferences, job payloads or history.
  if (/Mac/.test(navigator.platform)) $('#quick-switch kbd').textContent = '⌘ K';
  const key = 'quick.templates';
  const slot = /\{\{\s*([\p{L}\p{N}_][\p{L}\p{N} _-]{0,39}?)\s*\}\}/gu;
  let templates = new Map();
  function fields(text) {
    const literal = text.replace(slot, '');
    const names = [...text.matchAll(slot)].map((m) => m[1]);
    if (/\{\{|\}\}/.test(literal)) throw Error('Use double braces around each short field name.');
    if (!names.includes('skill')) throw Error('Include {{skill}} for the agent’s invocation.');
    const unique = [...new Set(names.filter((name) => name !== 'skill'))];
    if (unique.length > 12) throw Error('Choose up to 12 different fields.');
    return unique;
  }

  const changed = () => window.dispatchEvent(new CustomEvent('skilldesk-templates'));
  let loaded = false;
  async function loadTemplates() {
    loaded = false;
    try {
      const saved = await deskStore.get(key);
      const next = new Map();
      for (const [id, text] of Object.entries(saved || {})) {
        if (typeof text !== 'string' || text.length > 4000) continue;
        try {
          fields(text);
          next.set(id, text);
        } catch {
          // An unreadable template must not break other skills.
        }
      }
      templates = next;
      loaded = true;
      if (templates.size) changed();
    } catch {
      toast('Could not load local prompt templates. Reopen the app to retry.');
    }
  }
  let ready = loadTemplates();
  async function reload() {
    await ready;
    ready = loadTemplates();
    return ready;
  }

  function prompt(s, agent, values = new Map()) {
    return (
      templates
        .get(s.id)
        ?.replace(slot, (original, name) =>
          name === 'skill' ? skillInvocation(s, agent) : (values.get(name) ?? original),
        ) ?? null
    );
  }

  function label(s, agent) {
    return (
      '<p class="quick-context">' +
      esc(displaySkillName(skillName(s))) +
      ' <span>·</span> ' +
      esc(harnessLabel(agent)) +
      '</p>'
    );
  }

  async function copyPrompt(text, agent, preview) {
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      if (!preview.isConnected || !modal.open) return;
      // A WebView may only support a copy command on an explicit selection.
      const selection = getSelection();
      selection.selectAllChildren(preview);
      try {
        copied = document.execCommand('copy');
      } catch {}
    }
    if (!preview.isConnected || !modal.open) return;
    if (copied) {
      modal.close();
      toast('Copied for ' + harnessLabel(agent));
    } else {
      errorMessage('Select the preview and copy it with your keyboard.');
    }
  }

  function fill(s, agent) {
    const text = templates.get(s.id);
    if (!text) return;
    const names = fields(text);
    showDialog(
      dialogHeader('Fill in prompt') +
        label(s, agent) +
        `<form id="quick-fill" autocomplete="off">
        ${names.map((name, i) => `<label for="quick-value-${i}">${esc(name)}</label><input id="quick-value-${i}" maxlength="1000" required>`).join('')}
        <p class="manage-note">Field values disappear when you close this window.</p>
        <pre class="quick-preview"></pre>
        <div class="manage-actions"><button type="submit" class="button primary">Copy prompt</button><button type="button" class="button" id="quick-edit">Edit template</button></div>
        <p role="alert" id="form-message"></p>
      </form>`,
    );
    const form = $('#quick-fill');
    const inputs = [...form.querySelectorAll('input')];
    const preview = form.querySelector('pre');
    function update() {
      const values = new Map();
      inputs.forEach((input, i) => {
        const value = input.value.trim();
        input.setCustomValidity(input.value && !value ? 'Enter a value.' : '');
        if (value) values.set(names[i], value);
      });
      preview.textContent = prompt(s, agent, values);
    }
    form.oninput = update;
    update();
    form.onsubmit = (event) => {
      event.preventDefault();
      copyPrompt(preview.textContent, agent, preview);
    };
    $('#quick-edit').onclick = () => edit(s, agent);
    (inputs[0] || form.querySelector('[type=submit]')).focus();
  }

  let saving = false;
  async function edit(s, agent) {
    await ready;
    if (document.querySelector('dialog[open]') && !$('#quick-fill')) return;
    if (!loaded || saving) return toast('Prompt templates are unavailable. Try again later.');
    const current = templates.get(s.id);
    showDialog(
      dialogHeader('Prompt template') +
        label(s, agent) +
        `<form id="quick-template">
        <label for="quick-text">Prompt for this copy</label>
        <textarea id="quick-text" rows="4" required maxlength="4000"></textarea>
        <p class="manage-note"><code>{{skill}}</code> follows the selected agent. Add blanks such as <code>{{branch}}</code> or <code>{{output format}}</code>. Only the template is saved on this device.</p>
        <p id="quick-fields" role="status"></p>
        <div class="manage-actions"><button type="submit" class="button primary">Save template</button>${current ? '<button type="button" class="button" id="quick-default">Use default prompt</button>' : ''}</div>
        <p role="alert" id="form-message"></p>
      </form>`,
    );
    const form = $('#quick-template');
    const input = $('#quick-text');
    input.value = current || '{{skill}} {{task}}';
    input.oninput = () => {
      try {
        const names = fields(input.value);
        $('#quick-fields').textContent = names.length
          ? 'Fill in · ' + names.join(' · ')
          : 'Ready to copy without extra fields';
        input.setCustomValidity('');
      } catch (err) {
        $('#quick-fields').textContent = err.message;
        input.setCustomValidity(err.message);
      }
    };
    input.oninput();
    input.focus();
    if (!current) input.select();
    async function save(value) {
      if (saving) return;
      saving = true;
      const next = new Map(templates);
      if (value) next.set(s.id, value);
      else next.delete(s.id);
      const controls = form.querySelectorAll('button,textarea');
      controls.forEach((el) => (el.disabled = true));
      try {
        if (next.size) await deskStore.set(key, Object.fromEntries(next));
        else await deskStore.remove(key);
        templates = next;
        if (form.isConnected && modal.open) modal.close();
        changed();
        toast(value ? 'Template saved for this copy' : 'Default prompt restored');
      } catch (err) {
        controls.forEach((el) => (el.disabled = false));
        if (form.isConnected && modal.open) errorMessage(err.message);
        else toast(err.message);
      } finally {
        saving = false;
      }
    }
    form.onsubmit = (event) => {
      event.preventDefault();
      save(input.value.trim());
    };
    if (current) $('#quick-default').onclick = () => save('');
  }

  async function open() {
    if (document.querySelector('dialog[open]')) {
      $('#quick-query')?.focus();
      return;
    }
    showDialog(
      dialogHeader('Quick switcher') +
        `
      <section id="quick-picker">
        <div class="quick-controls">
          <input id="quick-query" type="search" role="combobox" aria-label="Find a skill" aria-expanded="true" aria-controls="quick-results" aria-autocomplete="list" placeholder="Search skills or agents" autocomplete="off">
          <select id="quick-agent" aria-label="Filter by agent"><option value="all">All agents</option>${agentOptions('')}</select>
        </div>
        <p class="quick-context">${esc(selectedProject()?.name || 'Personal libraries')} <span>·</span> <span id="quick-count" role="status">Loading…</span></p>
        <div id="quick-results" role="listbox" aria-label="Skill and agent"></div>
        <pre class="quick-preview" id="quick-command" aria-live="polite" hidden></pre>
        <div class="quick-controls"><span class="manage-note">↑ ↓ to choose · Enter to continue</span><button class="button primary" id="quick-copy" disabled>Copy prompt</button></div>
        <p role="alert" id="form-message"></p>
      </section>`,
    );
    const input = $('#quick-query'),
      agent = $('#quick-agent'),
      results = $('#quick-results'),
      button = $('#quick-copy'),
      preview = $('#quick-command');
    const selectedAgent = projectSelection ? projectAgent : harnessFilter;
    agent.value = selectedAgent;
    input.focus();
    // The tray can launch the switcher before the initial library fetch finishes.
    await Promise.all([
      ready,
      !skills.length && syncCatalog(),
      !manageData.installed.length && loadManage(true),
    ]);
    if (!input.isConnected || !modal.open) return;
    const rows = new Map(manageData.installed.filter(scopeMatches).map((s) => [s.id, s]));
    const options = skills.flatMap((s) => {
      const row = rows.get(s.id);
      if (!row || s.error || row.error) return [];
      return (s.harnesses || []).map((agent) => ({
        s,
        agent,
        path: row.location,
        terms: [s.name, s.summary, row.location, agent, harnessLabel(agent)]
          .join(' ')
          .toLowerCase(),
      }));
    });
    // The first result for the active skill should copy the same text as
    // the visible command, even on shared libraries with several agents.
    if (isLibrary()) {
      const current = options.findIndex((o) => o.s.id === selected && o.agent === useAgent);
      if (current > 0) options.unshift(...options.splice(current, 1));
    }
    let visible = [],
      index = 0;
    function choose(next) {
      if (!visible.length) return;
      const current = results.children[index];
      current?.setAttribute('aria-selected', 'false');
      index = (next + visible.length) % visible.length;
      const row = results.children[index];
      row.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({ block: 'nearest' });
      const { s, agent } = visible[index];
      preview.textContent = prompt(s, agent) ?? skillPrompt(s, agent).trim();
      preview.hidden = false;
      button.textContent =
        templates.has(s.id) && fields(templates.get(s.id)).length
          ? 'Fill in prompt'
          : 'Copy for ' + harnessLabel(agent);
    }
    function search() {
      const words = input.value.trim().toLowerCase().split(/\s+/);
      visible = options.filter(
        (o) =>
          (agent.value === 'all' || agent.value === o.agent) &&
          words.every((word) => o.terms.includes(word)),
      );
      $('#quick-count').textContent =
        visible.length + (visible.length === 1 ? ' match' : ' matches');
      button.disabled = !visible.length;
      preview.hidden = !visible.length;
      input.removeAttribute('aria-activedescendant');
      results.innerHTML =
        visible
          .map(
            ({ s, agent, path }, i) =>
              `<div id="quick-option-${i}" data-quick-row="${i}" role="option" aria-selected="false">
          <div class="quick-name">${esc(displaySkillName(skillName(s)))}<small title="${esc(path)}" dir="rtl"><bdi dir="ltr">${esc(path)}</bdi></small></div>
          <span>${esc(harnessLabel(agent))}</span></div>`,
          )
          .join('') || '<p class="manage-note">No matches. Try another agent or workspace.</p>';
      choose(0);
    }
    function use() {
      if (!visible.length) return;
      const { s, agent } = visible[index];
      if (
        !skills.some(
          (row) =>
            row.id === s.id &&
            row.name === s.name &&
            row.prompt === s.prompt &&
            row.harnesses.includes(agent) &&
            !row.error,
        )
      ) {
        errorMessage('This copy changed. Reopen the switcher to refresh.');
        return;
      }
      if (templates.has(s.id) && fields(templates.get(s.id)).length) fill(s, agent);
      else copyPrompt(preview.textContent, agent, preview);
    }
    input.oninput = agent.onchange = search;
    input.onkeydown = (e) => {
      if (e.isComposing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'Enter') use();
      else choose(index + (e.key === 'ArrowDown' ? 1 : -1));
    };
    results.onclick = (e) => {
      const row = e.target.closest('[data-quick-row]');
      if (!row) return;
      choose(Number(row.dataset.quickRow));
      input.focus();
    };
    button.onclick = use;
    search();
  }
  // Drag-and-drop grants browser File objects, never permission for the
  // service to open an arbitrary local path. Folders go through package review.
  function github(value) {
    return /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(?:\/[^\s]*)?$/i.test(value.trim());
  }
  function checkFile(files, path, file) {
    if (path.split('/').includes('.git')) return;
    if (
      /(^|\/)(\.env(?:\.[^/]*)?|\.ssh|\.aws|\.credentials|credentials\.json|auth\.json)(\/|$)/i.test(
        path,
      )
    )
      throw Error('Remove private configuration files from this skill before importing.');
    if (file.size > 10000000 || files.length >= 1000)
      throw Error('Choose up to 1,000 files of at most 10 MB each.');
    files.push({ file, path });
  }
  async function readDirectory(root) {
    const files = [];
    let directories = 0;
    async function walk(directory, prefix) {
      if (++directories > 1000 || prefix.length > 240)
        throw Error('Choose one smaller skill folder.');
      const reader = directory.createReader();
      // Chromium returns directories in batches, often 100 entries at a time.
      while (true) {
        const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) return;
        for (const entry of batch) {
          if (entry.name === '.git') continue;
          if (entry.isDirectory) await walk(entry, prefix + entry.name + '/');
          else if (entry.isFile) {
            const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
            checkFile(files, prefix + entry.name, file);
          } else throw Error('Choose a folder containing regular files.');
        }
      }
    }
    await walk(root, '');
    return files;
  }
  function encoded(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(Error('Could not read ' + file.name));
      reader.readAsDataURL(file);
    });
  }
  function canImport() {
    if (packageInstalling) {
      toast('Wait for the package installation to finish.');
      return false;
    }
    return requireIdle();
  }
  function sourceDialog() {
    if (document.querySelector('dialog[open]') || !canImport()) return;
    showDialog(
      dialogHeader('Import a skill') +
        `
      <form id="quick-source">
        <div class="quick-drop">
          <strong>Drop a skill folder, Markdown file or package</strong>
          <p>Choose one skill folder with SKILL.md at its top level.</p>
          <div class="manage-actions">
            <button type="button" id="quick-pick-file" class="button">Choose file</button>
            <button type="button" id="quick-pick-folder" class="button">Choose folder</button>
          </div>
          <input type="file" id="quick-file" accept=".md,.markdown,.zip" hidden>
          <input type="file" id="quick-folder" webkitdirectory multiple hidden>
        </div>
        <label for="quick-url">Or paste a GitHub link</label>
        <input type="url" id="quick-url" placeholder="https://github.com/owner/repository" required>
        <p class="manage-note">Choose where to install and review the skill before making changes.</p>
        <button type="submit" class="button primary">Continue</button>
        <p id="form-message" role="alert"></p>
      </form>`,
    );
    const source = $('#quick-source');
    $('#quick-pick-file').onclick = () => $('#quick-file').click();
    $('#quick-pick-folder').onclick = () => $('#quick-folder').click();
    if (!('webkitdirectory' in $('#quick-folder'))) $('#quick-pick-folder').hidden = true;
    $('#quick-file').onchange = (e) => {
      if (e.target.files.length) prepare(source, { file: e.target.files[0] });
    };
    $('#quick-folder').onchange = (e) => {
      if (e.target.files.length) prepare(source, { picked: e.target.files });
    };
    source.onsubmit = (e) => {
      e.preventDefault();
      prepare(source, { url: $('#quick-url').value.trim() });
    };
    $('#quick-url').focus();
    return source;
  }

  function reviewInputs(url, markdown) {
    function useImport() {
      importForm();
      $('#import-mode').value = url ? 'github' : 'markdown';
      if (url) {
        $('#repo-url').value = url;
        $('#repo-ref').value = $('#repo-path').value = '';
      } else {
        $('#md-content').value = markdown;
        $('#md-name').value = $('#md-description').value = '';
      }
      $('#import-mode').dispatchEvent(new Event('change', { bubbles: true }));
      $('#skill-target').focus();
    }
    const draft = formDrafts[draftContext('import-form')];
    const previous = url
      ? ['repo-url', 'repo-ref', 'repo-path']
      : ['md-content', 'md-name', 'md-description'];
    if (previous.some((key) => draft?.[key])) {
      showDialog(
        dialogHeader('Replace unfinished import?') +
          '<p>You already have input in this import form. Using the new source will replace the unfinished text. No installed files will change.</p><div class="manage-actions"><button class="button" id="quick-keep">Keep existing input</button><button class="button primary" id="quick-replace">Use new source</button></div>',
      );
      $('#quick-keep').onclick = importForm;
      $('#quick-replace').onclick = useImport;
    } else useImport();
  }

  async function prepare(source, { url, file, entry, picked }) {
    if (!source || source.hasAttribute('aria-busy')) return;
    source.setAttribute('aria-busy', 'true');
    $('#form-message').textContent = 'Checking source…';
    try {
      if (url != null) {
        if (!github(url)) throw Error('Paste an https://github.com/owner/repository link.');
        return reviewInputs(url);
      }
      if (entry?.isDirectory || picked) {
        const files = [];
        if (picked) {
          for (const item of picked)
            checkFile(files, item.webkitRelativePath.split('/').slice(1).join('/'), item);
        } else files.push(...(await readDirectory(entry)));
        if (!files.some((item) => item.path === 'SKILL.md'))
          throw Error('Choose a folder with SKILL.md at its top level.');
        if (files.reduce((sum, item) => sum + item.file.size, 0) > 30000000)
          throw Error('Choose a skill folder up to 30 MB.');
        if (source.isConnected && modal.open) packageDialog(files);
        return;
      }
      if (file && /\.zip$/i.test(file.name)) {
        if (file.size > 100000000) throw Error('Choose a package up to 100 MB.');
        return packageDialog(null, file);
      }
      if (!file || !/\.(md|markdown)$/i.test(file.name))
        throw Error('Choose one .md, .markdown or .zip file, or a skill folder.');
      if (file.size > 200000) throw Error('Choose a Markdown file up to 200 KB.');
      const content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        await file.arrayBuffer(),
      );
      if (source.isConnected && modal.open) reviewInputs('', content);
    } catch (err) {
      if (source.isConnected && modal.open) errorMessage(err.message);
    } finally {
      source.removeAttribute('aria-busy');
    }
  }

  function packageDialog(files, zip) {
    const project = projectSelection;
    showDialog(
      dialogHeader(files ? 'Review skill folder' : 'Review package') +
        `<form id="quick-package">
        ${
          files
            ? `<details><summary>${files.length} files · Check included files</summary><ul class="quick-files">${files.map((item) => '<li>' + esc(item.path) + '</li>').join('')}</ul></details>
          <p class="manage-note">This copies file contents. Git history, empty directories and executable permissions are excluded.</p>`
            : `<p class="quick-context">${esc(zip.name)}</p>`
        }
        <label for="package-target">Install into</label>
        <select id="package-target"><option value="shared">Default skill library</option>${agentOptions('shared')}</select>
        <p class="manage-note">Review instructions and conflicts next. No skills will be installed yet.</p>
        <button type="submit" class="button primary">Preview import</button>
        <p id="form-message" role="status"></p>
      </form>`,
    );
    const form = $('#quick-package'),
      button = form.querySelector('button'),
      target = $('#package-target');
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (button.disabled || !canImport()) return;
      const body = { target: target.value, project };
      button.disabled = target.disabled = true;
      try {
        $('#form-message').textContent = 'Reading files…';
        if (files) {
          body.folder = [];
          for (const { path, file } of files) {
            if (!form.isConnected || !modal.open) return;
            body.folder.push({ path, data: await encoded(file) });
          }
        } else body.data = await encoded(zip);
        if (!form.isConnected || !modal.open || !canImport()) return;
        $('#form-message').textContent = 'Preparing local preview…';
        const draft = await api('/api/package-preview', body);
        if (form.isConnected && modal.open) previewPackage(draft);
        else {
          activeDraft = draft;
          toast('Preview ready. Open Import to review.');
        }
      } catch (err) {
        if (form.isConnected && modal.open) errorMessage(err.message);
        else toast(err.message);
      } finally {
        button.disabled = false;
        target.disabled = !!project;
      }
    };
  }

  document.addEventListener('keydown', (event) => {
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === 'k'
    ) {
      event.preventDefault();
      open();
    }
  });
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.id === 'quick-switch') open();
    if (button.id === 'drop-import') sourceDialog();
    if (button.id === 'prompt-template') {
      const s = skills.find((s) => s.id === button.dataset.id);
      const preferred = button.dataset.agent || (projectSelection ? projectAgent : harnessFilter);
      if (s) edit(s, s.harnesses.includes(preferred) ? preferred : s.harnesses[0]);
    }
  });
  document.addEventListener('paste', (event) => {
    if (
      event.target.closest('input,textarea,select,[contenteditable]') ||
      document.querySelector('dialog[open]')
    )
      return;
    const url = event.clipboardData?.getData('text/plain').trim();
    if (url && github(url)) {
      event.preventDefault();
      prepare(sourceDialog(), { url });
    }
  });
  for (const type of ['dragover', 'drop']) {
    document.addEventListener(type, (event) => {
      const transfer = event.dataTransfer;
      if (!transfer || event.target.closest('input[type=file]')) return;
      const isFile = transfer.types.includes('Files');
      if (
        !isFile &&
        (event.target.closest('input,textarea,[contenteditable]') ||
          !transfer.types.includes('text/uri-list'))
      )
        return;
      event.preventDefault();
      if (type === 'dragover') {
        transfer.dropEffect = 'copy';
        return;
      }
      const source = $('#quick-source') || sourceDialog();
      if (!source) return;
      if (!isFile) return prepare(source, { url: transfer.getData('text/uri-list').trim() });
      if (transfer.files.length !== 1) return errorMessage('Drop one file or folder at a time.');
      prepare(source, { file: transfer.files[0], entry: transfer.items[0]?.webkitGetAsEntry?.() });
    });
  }
  modal.addEventListener('close', () => {
    if (
      !modal.open &&
      modal.querySelector('#quick-fill,#quick-template,#quick-picker,#quick-package,#quick-source')
    )
      $('#dialog-body').replaceChildren();
  });
  window.QuickSkills = { open, prompt, fill, reload };
})();
