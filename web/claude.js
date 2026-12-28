'use strict';

// A user-selected export is a separate, editable copy. Claude's synced files
// remain read-only, and we never request an account token or contact a provider.
function claudeImport(refresh = '') {
  if (packageInstalling) return toast('Wait for the installation to finish.');
  if (activeJob) return showJobProgress();
  if (activeDraft) return previewDraft(activeDraft);
  const target = projectSelection ? projectAgent : 'claude';
  showDialog(
    dialogHeader(refresh ? 'Compare a newer export' : 'Import Claude exports') +
      (refresh
        ? '<p>Choose the new export of this skill. You’ll see the file changes and any conflicts before replacing your copy.</p>'
        : '<p>Skills synced to this computer appear in the Library as read-only. For skills available only in your Claude account, choose exported files to make separate editable copies.</p>') +
      `<form id="claude-import-form">
        <label for="claude-files">${refresh ? 'Choose one export' : 'Choose up to 30 exports'}</label>
        <input type="file" id="claude-files" accept=".zip,.skill,.md" required ${refresh ? '' : 'multiple'}>
        <p class="manage-note">ZIP, .skill or SKILL.md · 100 MB total. Use an archive to include supporting files. Files stay on this device.</p>
        ${refresh ? '' : `<label for="skill-target">Install into</label><select id="skill-target"><option value="shared">Default skill library</option>${agentOptions(target)}</select>`}
        ${personalSnapshot ? '<p class="manage-note">Changes stay in this preview. Your Claude account and original folders stay unchanged.</p>' : ''}
        <p id="form-message" role="status"></p>
        <button type="submit" class="button primary">${refresh ? 'Compare export' : 'Review skills'}</button>
      </form>`,
  );
  const form = $('#claude-import-form');
  const input = $('#claude-files');
  const submit = form.querySelector('button');
  const visible = () => modal.open && form.isConnected;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const files = [...input.files];
    if (
      !files.length ||
      files.length > (refresh ? 1 : 30) ||
      files.reduce((n, f) => n + f.size, 0) > 1e8
    )
      return errorMessage('Choose a smaller selection of files.');
    const body = refresh ? { refresh } : { target: $('#skill-target').value };
    body.files = [];
    submit.disabled = input.disabled = true;
    if (!refresh) $('#skill-target').disabled = true;
    $('#form-message').textContent = 'Checking the selected files…';
    try {
      for (const file of files) {
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = () => reject(Error('Could not read ' + file.name));
          reader.readAsDataURL(file);
        });
        if (!visible()) return;
        body.files.push({ name: file.name, data });
      }
      const result = await api('/api/claude-preview', body);
      if (!visible()) {
        if (refresh) await maintApi('update-discard', { id: result.id });
        else await api('/api/discard', { draft: result.draft });
        return;
      }
      if (refresh) maintUpdateReview(result);
      else previewPackage(result);
    } catch (err) {
      if (!visible()) return;
      errorMessage(err.message);
      submit.disabled = input.disabled = false;
      if (!refresh && !projectSelection) $('#skill-target').disabled = false;
    }
  };
}

document.addEventListener('click', (event) => {
  if (event.target.closest('#import-claude, #snapshot-import-claude')) claudeImport();
});
