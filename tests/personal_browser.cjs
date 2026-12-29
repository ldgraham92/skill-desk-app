'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');

const instructions = (name) =>
  `---\nname: ${name}\ndescription: Help with a local task.\n---\nCheck a matching example.\n`;

// Run the actual desktop entry point, once with skills and once with no library.
module.exports = async function personalCheck(browser, fixture, python) {
  for (const seeded of [true, false]) {
    const home = fs.mkdtempSync(path.join(fixture, 'personal-'));
    const env = {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      XDG_DATA_HOME: path.join(home, '.local', 'share'),
      XDG_CACHE_HOME: path.join(home, '.cache'),
      SKILL_DESK_HOME: path.join(home, 'ordinary'),
    };
    for (const key of ['SKILL_DESK_ROOT', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME'])
      delete env[key];
    if (seeded) {
      for (const [folder, name] of [
        ['.agents', 'branch-helper'],
        ['.claude', 'quality-notes'],
        [path.join('garden', '.agents'), 'garden-check'],
      ]) {
        const source = path.join(home, folder, 'skills', name);
        fs.mkdirSync(source, { recursive: true });
        fs.writeFileSync(path.join(source, 'SKILL.md'), instructions(name));
      }
      fs.mkdirSync(path.join(home, '.agents/skills/branch-helper/.cache'));
      fs.mkdirSync(path.join(home, '.agents/skills/unreadable/SKILL.md'), { recursive: true });
      fs.mkdirSync(path.join(home, 'garden/.git'));
      fs.mkdirSync(env.SKILL_DESK_HOME);
      fs.writeFileSync(
        path.join(env.SKILL_DESK_HOME, 'projects.json'),
        JSON.stringify([
          { name: 'Garden', path: path.join(home, 'garden') },
          { name: 'Unavailable', path: path.join(home, 'missing') },
        ]),
      );
    }
    const originals = () => {
      const result = {};
      for (const root of [
        '.agents',
        '.claude',
        '.codex',
        '.cursor',
        '.config',
        'ordinary',
        'garden',
      ]) {
        const folder = path.join(home, root);
        if (!fs.existsSync(folder)) continue;
        result[root] = fs
          .readdirSync(folder, { recursive: true })
          .sort()
          .map((name) => {
            const file = path.join(folder, name);
            return [name, fs.statSync(file).isFile() ? fs.readFileSync(file) : null];
          });
      }
      return result;
    };
    const before = originals();
    const service = spawn(
      python || 'python',
      [path.join(__dirname, '../scripts/personal_service.py'), '--desktop', '--port', '0'],
      { env, stdio: ['pipe', 'pipe', 'inherit'] },
    );
    const exited = once(service, 'exit');
    let page;
    try {
      const lines = createInterface({ input: service.stdout });
      const address = await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(Error('Personal preview startup timed out.')),
          15000,
        );
        lines.on('line', (line) => {
          if (line.startsWith('Skill-Desk: ')) {
            clearTimeout(timeout);
            resolve(line.slice('Skill-Desk: '.length));
          }
        });
        lines.on('close', () => {
          clearTimeout(timeout);
          reject(Error('Personal preview exited before startup.'));
        });
      });
      assert.match(address, /^http:\/\/127\.0\.0\.1:\d+$/);
      page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(address);
    await page.locator('#sl-picker').click();
    await page.locator('#sl-classic-link').click();
    await page.locator('.shell').waitFor();
      if (seeded)
        await page.locator('#desk-summary').filter({ hasText: '2 skills · 2 copies' }).waitFor();
      else await page.locator('#first-import').waitFor();
      assert.equal(await page.locator('dialog[open]').count(), 0);
      const banner = await page.locator('.instance-banner').innerText();
      assert.match(
        banner,
        /Local copy · Edits stay here\. Originals unchanged\. Agents disconnected\./,
      );
      assert.doesNotMatch(banner, /sample/i);
      assert.deepEqual(
        await page.locator('.skill-row .row-name').allTextContents(),
        seeded ? ['Branch helper', 'Quality notes'] : [],
      );
      assert.equal(await page.locator('#snapshot-summary [role="img"]').count(), seeded ? 1 : 0);
      await page.locator('#snapshot-summary').click();
      const dialog = page.locator('#dialog-body');
      assert.deepEqual(
        await dialog.locator('.snapshot-counts dd').allTextContents(),
        seeded ? ['3', '1', '1', '1', '1'] : ['0', '0', '0', '0', '0'],
      );
      assert.match(await dialog.innerText(), /~\/\.skill-desk-personal-preview/);
      assert.match(await dialog.innerText(), /no active connection/);
      await page.locator('#close-dialog').click();
      if (seeded) {
        await page.locator('#project-scope').selectOption({ label: 'Garden' });
        await page.locator('.skill-row').filter({ hasText: 'Garden check' }).waitFor();
        assert.equal(await page.locator('.skill-row').count(), 1);
        await page.locator('#project-scope').selectOption('');
        const branch = page.locator('.skill-row').filter({ hasText: 'Branch helper' });
        await branch.click();
        await page.locator('#save').click();
        await page.locator('#save[aria-pressed="true"]').waitFor();
        await page.locator('#change-art').click();
        await page.locator('#art-file').setInputFiles({
          name: 'custom.svg',
          mimeType: 'image/svg+xml',
          buffer: Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><circle cx="15" cy="15" r="10" fill="orange"/></svg>',
          ),
        });
        await page.locator('#art-preview img').waitFor();
        await page.locator('#art-save').click();
        await page.locator('#change-art img').waitFor();
        await page.reload();
        await branch.click();
        await page.locator('#save[aria-pressed="true"]').waitFor();
        await page.locator('#change-art img').waitFor();
        await page.locator('#add-skills-menu summary').click();
        await page.locator('#create-skill').click();
        assert.match(await dialog.innerText(), /disconnected/);
        assert.doesNotMatch(await dialog.innerText(), /sample/i);
        await page.locator('#preview-import').click();
        await page.locator('#md-content').waitFor();
      } else {
        assert.equal(await page.locator('#example-skill').count(), 0);
        assert.doesNotMatch(
          await page.locator('#content').innerText(),
          /Code review|sample library/i,
        );
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          true,
        );
        await page.locator('#first-import').click();
        await page.locator('#md-content').fill(instructions('preview-only'));
        await page.locator('#import-form button[type="submit"]').click();
        await page.locator('#install-draft').waitFor();
        assert.equal(await page.locator('#revise-draft').count(), 0);
        await page.locator('#install-draft').click();
        await page.locator('[data-first-step]').waitFor();
        assert.equal(await page.locator('#dialog-title').innerText(), 'Installed in preview');
        await page.locator('#close-dialog').click();
        await page.locator('.skill-row').filter({ hasText: 'Preview only' }).waitFor();
      }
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
    }
    assert.deepEqual(originals(), before);
  }
};
