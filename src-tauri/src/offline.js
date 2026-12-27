(() => {
  if (document.getElementById('service-offline')) return;
  const box = document.createElement('dialog');
  box.id = 'service-offline';
  box.className = 'skill-dialog';
  box.innerHTML =
    '<h2>Local service stopped</h2><p>Interrupted requests will not be repeated. You can restart the service here.</p><button class="button primary" id="restart-service">Restart</button> <button class="button" id="copy-service-report">Copy diagnostic report</button><pre></pre>';
  const report = 'Skill-Desk · Local service stopped unexpectedly · Automatic restart unavailable';
  box.querySelector('pre').textContent = report;
  box.querySelector('#restart-service').onclick = () => {
    location.href = 'skilldesk://restart';
  };
  box.querySelector('#copy-service-report').onclick = async () => {
    try {
      await navigator.clipboard.writeText(report);
      box.querySelector('pre').textContent = 'Report copied';
    } catch {
      box.querySelector('pre').textContent = 'Select and copy this report manually.\n' + report;
    }
  };
  box.oncancel = (e) => e.preventDefault();
  document.body.append(box);
  box.showModal();
})();
