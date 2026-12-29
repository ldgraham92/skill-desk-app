'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');

// Use a fresh profile so this check also exercises the preview entry point.
module.exports = async function previewCheck(browser, fixture, python) {
  const home = fs.mkdtempSync(path.join(fixture, 'preview-'));
  const ordinary = path.join(home, 'ordinary');
  const service = spawn(
    python || 'python',
    [path.join(__dirname, '../scripts/preview_service.py'), '--desktop', '--port', '0'],
    {
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        SKILL_DESK_HOME: ordinary,
        SKILL_DESK_ROOT: ordinary,
      },
      stdio: ['pipe', 'pipe', 'inherit'],
    },
  );
  const exited = once(service, 'exit');
  let page;
  try {
    const lines = createInterface({ input: service.stdout });
    const address = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Trial helper startup timed out.')), 15000);
      lines.on('line', (line) => {
        if (line.startsWith('Skill-Desk: ')) {
          clearTimeout(timeout);
          resolve(line);
        }
      });
      lines.on('close', () => {
        clearTimeout(timeout);
        reject(Error('The trial helper exited before startup.'));
      });
    });
    const line = await address;
    assert.match(line, /^Skill-Desk: http:\/\/127\.0\.0\.1:\d+$/);
    page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(line.slice('Skill-Desk: '.length));
    await page.locator('.instance-banner').filter({ hasText: 'Local agents disabled' }).waitFor();
    await page.locator('#sl-app .sl-main').waitFor();
    if (await page.locator('#walkthrough-skip').isVisible())
      await page.locator('#walkthrough-skip').click();
    await page.locator('#sl-picker').click();
    await page.locator('#sl-classic-link').click();
    await page.locator('.shell').waitFor();
    await page.locator('#desk-summary').filter({ hasText: '11 skills · 12 copies' }).waitFor();
    await page.locator('.skill-row[data-skill="code-review"]').click();
    await page.locator('[data-compare-copies]').click();
    await page.locator('#copy-comparison-result').filter({ hasText: 'diverged' }).waitFor();
    await page.locator('#close-dialog').click();
    await page.locator('#add-skills-menu summary').click();
    await page.locator('#create-skill').click();
    await page.locator('#dialog-body').filter({ hasText: 'disconnected' }).waitFor();
    assert.equal(await page.locator('#import-skill').count(), 1);
    await page.getByRole('button', { name: 'Import a skill', exact: true }).click();
    await page.locator('#md-content').waitFor();
    assert.deepEqual(errors, []);
    assert.equal(fs.existsSync(ordinary), false);
  } finally {
    if (page) await page.close();
    service.stdin.end();
    const kill = setTimeout(() => service.kill(), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(kill);
    }
  }
};
