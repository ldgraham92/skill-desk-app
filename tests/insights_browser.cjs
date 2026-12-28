const assert = require('node:assert/strict');
const fs = require('node:fs');

// Exercise the live service through actual controls in the disposable browser
// fixture. The only disk edits here simulate a user changing a skill externally.
module.exports = async ({ page, checked, fixture, close, out }) => {
  const select = async (id) =>
    page
      .locator('.skill-row[data-skill="' + id + '"]')
      .first()
      .click();
  async function open(tool) {
    const action = page.locator('button[data-insight="' + tool + '"]').first();
    await action.waitFor({ state: 'attached' });
    const parent = action.locator('xpath=ancestor::details[not(@open)]');
    while (await parent.count()) {
      await parent.first().locator(':scope > summary').press('Enter');
    }
    await action.press('Enter');
    await page.locator('dialog[open] .insights').waitFor();
  }
  const mobile = async (name) => {
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page
        .locator('dialog[open].skill-dialog')
        .evaluate((box) => box.scrollWidth <= box.clientWidth + 1),
    );
    await page.screenshot({ path: out + '/' + name + '-mobile.png', animations: 'disabled' });
    await page.setViewportSize(viewport);
  };
  await checked(
    'Agent visibility explains compatibility, conflicts and skipped copies',
    async () => {
      await open('visibility');
      await page.locator('#visibility-results h3').waitFor();
      await page.locator('#visibility-agent').selectOption('codex');
      assert.match(await page.locator('#visibility-results').innerText(), /Name conflict/);
      await page.locator('#visibility-agent').selectOption('claude');
      assert.match(await page.locator('#visibility-rule').innerText(), /direct children/);
      assert.match(await page.locator('#visibility-results').innerText(), /Skipped copies · [1-9]/);
      await page.locator('#visibility-agent').selectOption('cursor');
      assert.match(await page.locator('#visibility-rule').innerText(), /ten levels/);
      assert.equal(await page.locator('#visibility-results em').count(), 0);
      await page.locator('#visibility-search').fill('browser-example');
      assert.equal(await page.locator('#visibility-results > ul > li').count(), 2);
      await mobile('agent-visibility');
      await close();
    },
  );
  await checked('Description examples are local, explicit, persistent and escaped', async () => {
    await select('context-edit');
    await open('test');
    const positive = 'Edit drafts <em>carefully</em>';
    await page.locator('#test-positive').fill(positive);
    await page.locator('#test-negative').fill('Edit drafts');
    await page.locator('#test-run').click();
    const results = page.locator('#test-results li');
    assert.equal(await results.count(), 2);
    assert.match(await results.nth(1).innerText(), /Review/);
    assert.match(await results.first().innerText(), /<em>carefully<\/em>/);
    assert.equal(await page.locator('#test-results em').count(), 0);
    await close();
    await open('test');
    await page.locator('#test-positive:enabled').waitFor();
    assert.equal(await page.locator('#test-positive').inputValue(), '');
    await page.locator('#test-positive').fill(positive);
    await page.locator('#test-save').click();
    await page.locator('#test-message').filter({ hasText: 'saved' }).waitFor();
    await close();
    await open('test');
    await page.locator('#test-positive:enabled').waitFor();
    assert.equal(await page.locator('#test-positive').inputValue(), positive);
    await page.locator('#test-positive').fill('');
    await page.locator('#test-save').click();
    await page.locator('#test-message').filter({ hasText: 'cleared' }).waitFor();
    await close();
  });
  await checked(
    'Kits omit local paths and distinguish missing, changed and matching revisions',
    async () => {
      await open('kit');
      const download = page.waitForEvent('download');
      await page.locator('#kit-download').click();
      const text = fs.readFileSync(await (await download).path(), 'utf8');
      assert.ok(!text.includes(fixture));
      assert.ok(!text.includes('Local instructions.'));
      const kit = JSON.parse(text);
      assert.equal(
        kit.copies.find((row) => row.name === 'review-example').origin.commit,
        'fixture-two',
      );
      const copy = kit.copies.find((row) => row.name === 'context-edit');
      copy.fingerprint = '0'.repeat(64);
      kit.copies.push({ ...copy, name: 'missing-from-kit' });
      const preview = () =>
        page.locator('#kit-file').setInputFiles({
          name: 'kit.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(kit)),
        });
      await preview();
      await page.locator('#kit-preview h3').waitFor();
      assert.match(
        await page.locator('#kit-preview h3').innerText(),
        /1 missing · 1 different · [1-9]/,
      );
      copy.name = '<img src=x>';
      await preview();
      await page.locator('#form-message').filter({ hasText: 'Invalid kit' }).waitFor();
      assert.equal(await page.locator('#kit-preview img').count(), 0);
      assert.ok(!fs.existsSync(fixture + '/skills/missing-from-kit'));
      await close();
    },
  );
  await checked(
    'Intentional marks apply only to the reviewed pair and expire after edits',
    async () => {
      const paths = [
        '/skills/browser-example/SKILL.md',
        '/.codex/skills/browser-example/SKILL.md',
      ].map((p) => fixture + p);
      const originals = paths.map((p) => fs.readFileSync(p));
      await select('browser-example');
      await open('difference');
      await page.locator('#mark-difference').click();
      await page.locator('#mark-difference').filter({ hasText: 'Remove mark' }).waitFor();
      await close();
      function reviewed() {
        return page.evaluate(() =>
          SkillInsights.intentional(
            manageData.installed.find((row) => row.id === 'browser-example'),
          ),
        );
      }
      assert.equal(await reviewed(), true);
      assert.deepEqual(
        paths.map((p) => fs.readFileSync(p)),
        originals,
      );
      await open('difference');
      fs.appendFileSync(paths[1], '\nTemporary change.');
      try {
        await page.locator('#mark-difference').click();
        await page.locator('#form-message').filter({ hasText: 'A copy changed' }).waitFor();
        await close();
        await page.evaluate(() => loadManage());
        assert.equal(await reviewed(), false);
      } finally {
        fs.writeFileSync(paths[1], originals[1]);
      }
    },
  );
  await checked(
    'Inbox groups broken links and update results, remembers dismissals, and reopens changed files',
    async () => {
      const file = fixture + '/skills/context-edit/SKILL.md',
        original = fs.readFileSync(file);
      const issue = page.locator('#inbox-list li').filter({ hasText: 'missing-from-inbox.md' });
      fs.appendFileSync(file, '\n[Read](missing-from-inbox.md)');
      try {
        await open('inbox');
        await issue.waitFor();
        assert.match(await page.locator('#inbox-list').innerText(), /Local changes/);
        assert.match(await page.locator('#inbox-list').innerText(), /Update checks/);
        await page.locator('#inbox-filter').selectOption({ label: 'Files needing attention' });
        await page.locator('#inbox-search').fill('missing-from-inbox');
        assert.equal(await page.locator('#inbox-list li').count(), 1);
        await issue.locator('[data-dismiss-insight]').click();
        await issue.waitFor({ state: 'detached' });
        await close();
        await open('inbox');
        await page.locator('#inbox-list h3').first().waitFor();
        assert.equal(await issue.count(), 0);
        await close();
        fs.appendFileSync(file, '\nEdited again.');
        await open('inbox');
        await issue.waitFor();
        await close();
      } finally {
        fs.writeFileSync(file, original);
      }
    },
  );
};
