'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');

function originalTree(home) {
  return ['.agents', '.claude', 'ordinary'].flatMap((root) => {
    const base = path.join(home, root);
    return fs
      .readdirSync(base, { recursive: true })
      .sort()
      .map((name) => {
        const file = path.join(base, name);
        const info = fs.lstatSync(file);
        return [root, name, info.mtimeMs, info.isFile() ? fs.readFileSync(file) : null];
      });
  });
}

function addressOf(service) {
  return new Promise((resolve, reject) => {
    const lines = createInterface({ input: service.stdout });
    const timeout = setTimeout(() => reject(Error('Sleeves preview startup timed out.')), 30000);
    lines.on('line', (line) => {
      if (line.startsWith('Skill-Desk: ')) {
        clearTimeout(timeout);
        resolve(line.slice('Skill-Desk: '.length));
      }
    });
    lines.on('close', () => {
      clearTimeout(timeout);
      reject(Error('Sleeves preview exited before startup.'));
    });
  });
}

// Use a real preview service and a fresh home. Never inherit a developer's agent paths.
module.exports = async function sleevesCheck(browser, fixture, python, out) {
  const home = fs.mkdtempSync(path.join(fixture, 'sleeves-'));
  const account = 'synthetic-' + 'a1b2c3d4'.repeat(6);
  const synced = path.join(home, '.claude', 'skills', 'synced', account, 'motion-rules');
  const profile = path.join(home, '.skill-desk-personal-preview');
  const local = path.join(profile, '.claude', 'skills', 'motion-rules-copy');
  const localSkill = path.join(local, 'SKILL.md');
  const readLocal = () => fs.readFileSync(localSkill, 'utf8');
  const note = 'Keep focus visible during a transition.';
  const original =
    '# Motion rules\n\nReview transitions, timing and accessibility.\n\n- Respect reduced motion.\n';
  const metadata = 'metadata:\n  channel: desktop';
  fs.mkdirSync(path.join(home, 'ordinary'));
  fs.mkdirSync(synced, { recursive: true });
  fs.writeFileSync(
    path.join(synced, 'SKILL.md'),
    `---\nname: motion-rules\ndescription: Check motion before shipping.\n${metadata}\n---\n${original}`,
  );
  fs.writeFileSync(path.join(synced, 'notes.md'), note);
  for (let i = 0; i < 200; i++) {
    const name =
      ['release-notes', 'visual-design-rules'][i] || 'review-' + String(i).padStart(3, '0');
    const folder = path.join(home, '.agents', 'skills', name);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, 'SKILL.md'),
      `---\nname: ${name}\ndescription: Review an example.\n---\nCheck item ${i}.\n`,
    );
  }
  const before = originalTree(home);
  const service = spawn(
    python || 'python',
    [path.join(__dirname, '../scripts/personal_service.py'), '--desktop', '--port', '0'],
    {
      env: {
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
      },
      stdio: ['pipe', 'pipe', 'inherit'],
    },
  );
  const exited = once(service, 'exit');
  let page;
  try {
    const url = await addressOf(service);
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    const desktop = { width: 1344, height: 900 };
    const narrow = { width: 390, height: 844 };
    page = await browser.newPage({ viewport: desktop, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    const app = page.locator('#sl-app');
    const button = (name) => app.getByRole('button', { name, exact: true });
    const screenshot = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: path.join(out, 'sleeves-' + name + '.png'),
        animations: 'disabled',
      });
    };
    const fits = async () => {
      assert.ok(
        await page
          .locator('#sl-page')
          .evaluate(
            (stage) =>
              stage.scrollWidth <= stage.clientWidth + 1 &&
              document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        'The active screen should fit without horizontal scrolling.',
      );
    };

    await page.goto(url);
    const title = app.locator('.sl-title button');
    await title.filter({ hasText: 'Motion rules' }).waitFor();
    assert.match(await app.locator('.instance-banner').innerText(), /Local copy/);
    assert.equal(await app.locator('.sl-sleeve').count(), 3);
    assert.equal(await app.locator('.sl-index button').count(), 17);
    assert.match(
      await app.locator('.sl-index [aria-current]').getAttribute('aria-label'),
      /1 of 201$/,
    );
    const covers = await app
      .locator('.sl-print')
      .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).backgroundPosition));
    assert.equal(new Set(covers).size, 3, 'Different skill families should get distinct artwork.');
    await screenshot('covers');
    await page.keyboard.press('ArrowRight');
    assert.equal(await title.innerText(), 'Release notes');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await title.innerText(), 'Motion rules');
    await page.setViewportSize(narrow);
    await fits();
    await app.locator('[data-theme-toggle]').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await screenshot('light-compact');
    await app.locator('[data-theme-toggle]').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.setViewportSize(desktop);

    await page.keyboard.press('Control+k');
    const search = app.getByLabel('Search library', { exact: true });
    await search.fill('motion-rules');
    await search.press('Enter');
    const content = app.locator('.rr-content');
    await content.filter({ hasText: 'Respect reduced motion.' }).waitFor();
    assert.match(await app.locator('.rr-meta').innerText(), /Claude synced.*Read-only/i);
    assert.equal(await button('Edit skill').count(), 0);
    assert.ok(!(await app.innerText()).includes(account));
    await screenshot('details');
    await button('Files').click();
    await app.getByLabel('Skill file').selectOption('notes.md');
    await content.locator('pre').filter({ hasText: note }).waitFor();
    await button('Instructions').click();
    await button('Edit a copy').click();

    const body = app.getByLabel('Skill instructions', { exact: true });
    await body.waitFor();
    assert.equal(await app.locator('#ed-name').inputValue(), 'motion-rules-copy');
    assert.equal(await app.locator('#ed-target').inputValue(), 'claude');
    assert.equal(await body.inputValue(), original);
    await button('Split view').click();
    const first = original + '- Test **keyboard navigation** before release.\n';
    await body.fill(first);
    await app.locator('.ed-reading strong').filter({ hasText: 'keyboard navigation' }).waitFor();
    await app.locator('.ed-status').filter({ hasText: 'Local draft saved' }).waitFor();
    await screenshot('split-editor');
    await page.setViewportSize(narrow);
    // matchMedia dispatches its change event on the next rendering update.
    await app.locator('[data-ed-view="Split view"][hidden]').waitFor({ state: 'attached' });
    assert.equal(await button('Split view').isVisible(), false);
    assert.equal(await button('Write').getAttribute('aria-pressed'), 'true');
    assert.equal(await body.inputValue(), first);
    await button('Preview').click();
    assert.equal(await app.locator('.ed-reading strong').innerText(), 'keyboard navigation');
    await fits();
    await screenshot('preview-compact');
    await page.setViewportSize(desktop);
    await button('Split view').waitFor();
    await app.locator('#sl-back').click();
    await button('Edit a copy').click();
    assert.equal(await body.inputValue(), first);
    assert.ok(!fs.existsSync(local), 'Autosaving a draft must not install a skill.');
    await button('Review changes').click();
    await app.locator('.ed-code .ins').filter({ hasText: 'keyboard navigation' }).waitFor();
    assert.ok(!fs.existsSync(local), 'Review must not install the new copy.');
    await screenshot('review');
    await button('Save local copy').click();
    await content.filter({ hasText: 'keyboard navigation' }).waitFor();
    const installed = readLocal();
    assert.ok(installed.includes(first) && installed.includes(metadata));
    assert.equal(fs.readFileSync(path.join(local, 'notes.md'), 'utf8'), note);
    assert.deepEqual(originalTree(home), before);

    await button('Edit skill').click();
    assert.equal(await body.inputValue(), first);
    const second = first + '- Keep related movements in sync.\n';
    await body.fill(second);
    await page.keyboard.press('Control+s');
    await app.locator('#ed-reviewed').waitFor();
    assert.ok(await button('Save changes').isDisabled());
    assert.equal(readLocal(), installed);
    await app.locator('#ed-reviewed').check();
    await button('Save changes').click();
    await content.filter({ hasText: 'Keep related movements in sync.' }).waitFor();
    assert.ok(readLocal().includes(second));
    assert.equal(fs.readFileSync(path.join(local, 'notes.md'), 'utf8'), note);
    await button('History').click();
    const rollback = app.locator('.rr-history [data-rollback-token]');
    await rollback.waitFor();
    await screenshot('history');
    await rollback.click();
    await page.locator('#compare-replacement').click();
    await page.locator('#confirm-replacement').waitFor();
    assert.ok(await page.locator('#replace-skill').isDisabled());
    assert.ok(
      readLocal().includes(second),
      'Rollback review must leave the current version unchanged.',
    );
    await page.locator('#confirm-replacement').check();
    await page.locator('#replace-skill').click();
    await page.locator('#replace-skill').waitFor({ state: 'hidden' });
    assert.equal(readLocal(), installed);
    await rollback.nth(1).waitFor();
    await button('Instructions').click();
    await content.filter({ hasText: 'keyboard navigation' }).waitFor();
    assert.ok(!(await content.innerText()).includes('Keep related movements in sync.'));
    assert.deepEqual(errors, []);
  } catch (error) {
    if (page) {
      await page.screenshot({ path: path.join(out, 'sleeves-failure.png') }).catch(() => {});
      console.error('Sleeves preview:', (await page.locator('body').innerText()).slice(0, 1200));
    }
    throw error;
  } finally {
    if (page) await page.close();
    service.stdin.end();
    const timer = setTimeout(() => service.kill(), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(timer);
    }
    assert.deepEqual(originalTree(home), before);
  }
};
