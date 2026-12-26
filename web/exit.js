'use strict';
window.reviewExit = function (review, updating) {
  if ($('#exit-dialog')) return;
  const box = document.createElement('dialog');
  box.className = 'skill-dialog';
  box.id = 'exit-dialog';
  box.innerHTML = `<h2>Before you ${updating ? 'update' : 'quit'}</h2>
    <p>${review.drafts} unsaved previews. ${review.running ? 'Running work will stop and will not restart automatically.' : ''}</p>
    <p>Only applied edits are saved. Keep working to apply changes still in an editor.</p>
    <div class="manage-actions"><button class="button" value="stay" autofocus>Keep working</button>
    <button class="button" value="quit">${updating ? 'Continue update' : 'Quit'} without saving</button>
    <button class="button primary" value="save">Save drafts and ${updating ? 'update' : 'quit'}</button></div>
    <p role="status"></p>`;
  document.body.append(box);
  box.showModal();
  box.oncancel = (e) => {
    e.preventDefault();
    box.querySelector('button').click();
  };
  box.onclick = async (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const controls = box.querySelectorAll('button');
    controls.forEach((el) => (el.disabled = true));
    try {
      while ((await api('/api/exit-choice', { choice: button.value })).waiting) {
        box.querySelector('[role=status]').textContent = 'Stopping agent work…';
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      box.close();
      box.remove();
    } catch (err) {
      box.querySelector('[role=status]').textContent = err.message;
      controls.forEach((el) => (el.disabled = false));
    }
  };
};
