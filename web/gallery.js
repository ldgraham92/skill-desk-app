'use strict';
const gallery = (() => {
  const choices = new Map();
  const saving = new Set();
  const key = (name) => 'artwork.' + name;
  const validImage = (src) =>
    typeof src === 'string' && /^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(src);
  let activeName = '';
  function picture(name, small, choice, animate = false) {
    if (validImage(choice?.png))
      return (
        '<img alt="" class="' +
        (small ? 'skill-glyph' : 'skill-art') +
        '" src="' +
        choice.png +
        '">'
      );
    return SkillArt.svg(SkillArt.choose(name, choice?.id), small, animate);
  }
  function image(name, small = false) {
    const animate = !small && activeName !== name;
    if (!small) activeName = name;
    return (
      '<span class="art-slot" data-art-name="' +
      esc(name) +
      '" data-size="' +
      (small ? 'icon' : 'large') +
      '">' +
      picture(name, small, choices.get(name), animate) +
      '</span>'
    );
  }
  function trigger(s) {
    const name = skillName(s);
    return (
      '<button class="art-edit" id="change-art" data-art-edit="' +
      esc(name) +
      '" title="Change artwork" aria-label="Change artwork for ' +
      esc(name) +
      '">' +
      image(name) +
      '<span>Change artwork</span></button>'
    );
  }
  function refresh(name) {
    for (const el of document.querySelectorAll('[data-art-name="' + CSS.escape(name) + '"]')) {
      const small = el.dataset.size === 'icon';
      el.innerHTML = picture(name, small, choices.get(name), !small);
    }
  }
  const pending = new Set();
  async function load(rows) {
    const missing = [...new Set(rows.map(skillName))].filter(
      (name) => !choices.has(name) && !pending.has(name),
    );
    missing.forEach((name) => pending.add(name));
    try {
      for (let i = 0; i < missing.length; i += 32) {
        const names = missing.slice(i, i + 32);
        const values = await deskStore.read(names.map(key));
        names.forEach((name, j) => {
          choices.set(name, values[j]);
          if (values[j]) refresh(name);
          pending.delete(name);
        });
      }
    } catch (err) {
      missing.forEach((name) => pending.delete(name));
      toast('Could not load artwork. ' + err.message);
    }
  }
  // Never insert imported markup into the document. Decode as a passive image
  // and persist only the scaled bitmap, without source paths or EXIF metadata.
  async function decode(file) {
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type) || file.size > 5 * 1024 * 1024)
      throw Error('Choose a PNG, JPEG, WebP or SVG file up to 5 MB.');
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error('Could not read this file.'));
      reader.readAsDataURL(file);
    });
    const img = new Image();
    img.src = data;
    try {
      await img.decode();
    } catch {
      throw Error('This image could not be opened. Try a different file.');
    }
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 24000000)
      throw Error('Choose an image up to 24 megapixels.');
    const scale = Math.min(384 / Math.max(img.naturalWidth, img.naturalHeight), 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return { png: canvas.toDataURL('image/png') };
  }
  function open(name) {
    if (saving.has(name)) return toast('Artwork is still saving. Please try again.');
    if (!choices.has(name)) {
      toast('Artwork is still loading. Please try again.');
      load([{ name }]);
      return;
    }
    let draft = choices.get(name),
      version = 0;
    const automatic = SkillArt.choose(name);
    showDialog(
      dialogHeader('Skill artwork') +
        `
      <div class="gallery-editor">
      <div class="gallery-header"><div id="art-preview"></div><div><h3>${esc(displaySkillName(name))}</h3>
      <p id="art-label" role="status"></p>
      <div class="manage-actions"><button class="button" id="art-auto">Automatic</button>
      <button class="button" id="art-upload">Choose image…</button></div>
      <input id="art-file" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden>
      <small>PNG, JPEG, WebP or SVG · Up to 5 MB</small></div></div>
      <input type="search" placeholder="Search illustrations" aria-label="Search illustrations" id="art-query">
      <div id="art-grid"></div>
      <p id="art-error" class="form-error" role="alert"></p>
      <div class="gallery-footer"><small>For all copies of this name on this computer.</small><button class="button primary" id="art-save">Save artwork</button></div></div>`,
    );
    const grid = $('#art-grid'),
      save = $('#art-save'),
      file = $('#art-file'),
      error = $('#art-error');
    function paint() {
      $('#art-preview').innerHTML = picture(name, false, draft, true);
      $('#art-label').textContent = validImage(draft?.png)
        ? 'Custom image'
        : draft?.id
          ? SkillArt.names[draft.id]
          : 'Automatic · ' + SkillArt.names[automatic];
      $('#art-auto').setAttribute('aria-pressed', String(!draft));
      grid
        .querySelectorAll('button')
        .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.art === draft?.id)));
    }
    function search() {
      const text = $('#art-query').value.trim().toLowerCase();
      grid.innerHTML =
        Object.entries(SkillArt.names)
          .filter(([id, label]) => (label + ' ' + id).toLowerCase().includes(text))
          .map(
            ([id, label]) =>
              `<button data-art="${id}">${SkillArt.svg(id)}<span>${esc(label)}</span></button>`,
          )
          .join('') || '<p>No matching illustrations.</p>';
      paint();
    }
    function selectChoice(value) {
      version++;
      draft = value;
      error.textContent = '';
      save.disabled = false;
      paint();
    }
    grid.onclick = (e) => {
      const btn = e.target.closest('[data-art]');
      if (btn) selectChoice({ id: btn.dataset.art });
    };
    $('#art-query').oninput = search;
    $('#art-auto').onclick = () => selectChoice(null);
    $('#art-upload').onclick = () => file.click();
    file.onchange = async () => {
      if (!file.files.length) return;
      const ticket = ++version;
      save.disabled = true;
      try {
        const next = await decode(file.files[0]);
        if (ticket === version && file.isConnected && modal.open) selectChoice(next);
      } catch (err) {
        if (ticket === version) {
          error.textContent = err.message;
          save.disabled = false;
        }
      } finally {
        file.value = '';
      }
    };
    save.onclick = async () => {
      const choice = draft;
      saving.add(name);
      const controls = save.closest('.gallery-editor').querySelectorAll('button,input');
      controls.forEach((control) => (control.disabled = true));
      try {
        if (choice) await deskStore.set(key(name), choice);
        else await deskStore.remove(key(name));
        choices.set(name, choice);
        window.dispatchEvent(new CustomEvent('skilldesk-artwork', { detail: name }));
        refresh(name);
        if (save.isConnected) modal.close();
        toast(choice ? 'Artwork saved' : 'Automatic artwork restored');
      } catch (err) {
        if (save.isConnected && modal.open) error.textContent = err.message;
        else toast(err.message);
        controls.forEach((control) => (control.disabled = false));
      } finally {
        saving.delete(name);
      }
    };
    search();
  }
  document.addEventListener('click', (e) => {
    const button = e.target.closest('[data-art-edit]');
    if (button) open(button.dataset.artEdit);
  });
  function custom(name) {
    const value = choices.get(name);
    if (validImage(value?.png) || Object.hasOwn(SkillArt.names, value?.id))
      return picture(name, false, value);
    return '';
  }
  return { load, image, trigger, custom, open };
})();
