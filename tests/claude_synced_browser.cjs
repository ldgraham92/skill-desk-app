'use strict';

const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');

const examples = {
  'color-guide': 'Check the contrast of text and icons against their backgrounds.',
  'design-notes': 'Record the decisions behind a screen and the tradeoffs considered.',
  'document-polish': 'Review structure, headings and examples before publication.',
  'feedback-checklist': 'Turn feedback into a short list of changes to verify.',
  'motion-rules': 'Review transitions, timing and reduced-motion preferences.',
  'spelling-review': 'Check spelling and consistency across the interface.',
};

module.exports = async function claudeSyncedCheck(browser, fixture, python, out) {
  const home = fs.mkdtempSync(path.join(fixture, 'claude-synced-'));
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    SKILL_DESK_HOME: path.join(home, 'ordinary'),
    SKILL_DESK_NO_AUTHOR: '1',
    SKILL_DESK_LOOPBACK_ONLY: '1',
    PYTHONUTF8: '1',
    PYTHONDONTWRITEBYTECODE: '1',
  };
  const script = path.join(__dirname, '../scripts/personal_service.py');
  const executable = python || 'python';
  // Establish an existing, empty profile before Claude makes any skills available.
  const first = spawnSync(executable, [script, '--once'], {
    env,
    encoding: 'utf8',
    timeout: 15000,
  });
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(JSON.parse(first.stdout).skills, []);
  assert.ok(fs.existsSync(path.join(home, '.skill-desk-personal-preview', 'snapshot.json')));

  const claude = path.join(home, '.claude');
  const account = 'synthetic-' + 'a1b2c3d4'.repeat(6);
  const group = path.join(claude, 'skills', 'synced', account);
  const instruction = 'Check the reduced-motion setting before adding a transition.';
  for (const [name, description] of Object.entries(examples)) {
    const folder = path.join(group, name);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${description}\n---\n${name === 'motion-rules' ? instruction : description}\n`,
    );
  }
  fs.writeFileSync(
    path.join(group, 'motion-rules', 'notes.md'),
    'Keep focus visible during motion.',
  );
  const originals = () =>
    fs
      .readdirSync(claude, { recursive: true })
      .sort()
      .map((name) => {
        const file = path.join(claude, name);
        const info = fs.lstatSync(file);
        return [name, info.mtimeMs, info.isFile() ? fs.readFileSync(file) : null];
      });
  const before = originals();
  const service = spawn(executable, [script, '--desktop', '--port', '0'], {
    env,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = once(service, 'exit');
  let page;
  try {
    const lines = createInterface({ input: service.stdout });
    const url = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Personal preview startup timed out.')), 15000);
      lines.on('line', (line) => {
        if (!line.startsWith('Skill-Desk: ')) return;
        clearTimeout(timeout);
        resolve(line.slice('Skill-Desk: '.length));
      });
      lines.on('close', () => {
        clearTimeout(timeout);
        reject(Error('Personal preview exited before startup.'));
      });
    });
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(url);
    await page.locator('#sl-picker').click();
    await page.locator('#sl-classic-link').click();
    await page.locator('.shell').waitFor();
    const rows = page.locator('.skill-row');
    await rows.nth(5).waitFor();
    assert.equal(await rows.count(), 6);
    assert.deepEqual(
      (await rows.locator('.row-name').allTextContents()).map((s) => s.toLowerCase()).sort(),
      Object.keys(examples)
        .map((s) => s.replaceAll('-', ' '))
        .sort(),
    );
    await rows.filter({ hasText: 'Motion rules' }).click();
    const detail = page.locator('.detail');
    await detail.locator('#intro').filter({ hasText: instruction }).waitFor();
    assert.match(await detail.innerText(), /Claude synced/i);
    assert.match(await detail.innerText(), /read-only/i);
    assert.equal(await detail.locator('[data-context-edit], [data-remove]').count(), 0);
    assert.ok(!(await detail.innerText()).includes(account));
    await page.screenshot({ path: path.join(out, 'claude-synced.png'), animations: 'disabled' });
    await detail.locator('.panel-tabs [data-panel="Files"]').click();
    await detail.locator('.file-text').filter({ hasText: instruction }).waitFor();
    assert.equal(await detail.locator('#desk-file').inputValue(), 'SKILL.md');
    await detail.locator('#desk-file').selectOption('notes.md');
    await detail
      .locator('.file-text')
      .filter({ hasText: 'Keep focus visible during motion.' })
      .waitFor();
    await page.locator('#snapshot-summary').click();
    const summary = await page.locator('#dialog-body').innerText();
    assert.match(summary, /Claude synced\s*·\s*6 read-only/i);
    await page.locator('#snapshot-import-claude').click();
    async function reviewExport(text) {
      await page.locator('#claude-files').setInputFiles({
        name: 'SKILL.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from(
          `---\nname: manual-example\ndescription: An editable copy of an exported skill.\n---\n${text}\n`,
        ),
      });
      await page.locator('#claude-import-form [type=submit]').click();
    }
    await reviewExport('First instruction.');
    await page.locator('[name=package-candidate]').check();
    await page.locator('#install-package').click();
    await page.locator('#dialog-title').filter({ hasText: 'Installed in preview' }).waitFor();
    await page.locator('#close-dialog').click();
    await rows.filter({ hasText: 'Manual example' }).click();
    await page.locator('#skill-actions').click();
    await detail.locator('[data-maint-provenance]').click();
    await page.locator('[data-claude-refresh]').click();
    await reviewExport('Revised instruction.');
    await page.locator('#maint-prepare-update').click();
    await page.locator('#compare-replacement').click();
    const installed = path.join(
      home,
      '.skill-desk-personal-preview',
      '.claude',
      'skills',
      'manual-example',
      'SKILL.md',
    );
    assert.match(fs.readFileSync(installed, 'utf8'), /First instruction/);
    assert.ok(await page.locator('#replace-skill').isDisabled());
    await page.locator('#confirm-replacement').check();
    await page.locator('#replace-skill').click();
    await page.locator('#replace-skill').waitFor({ state: 'hidden' });
    assert.match(fs.readFileSync(installed, 'utf8'), /Revised instruction/);
    assert.deepEqual(errors, []);
  } finally {
    if (page) await page.close();
    service.stdin.end();
    const kill = setTimeout(() => service.kill(), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(kill);
    }
    assert.deepEqual(originals(), before);
  }
};
