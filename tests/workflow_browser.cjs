'use strict';
const assert = require('node:assert/strict');

module.exports = async ({ page, checked, close }) => {
  await page.reload();
  await page.locator('#project-scope option').nth(1).waitFor({ state: 'attached' });
  async function add(id) {
    await page.locator('#add-skills-menu summary').click();
    await page.locator(id).click();
  }

  await checked('Draft text stays with its original workspace, agent and destination', async () => {
    await add('#create-skill');
    await page.locator('#skill-target').selectOption('claude');
    await page.locator('#skill-brief').fill('Personal idea');
    await close();
    await page.locator('#project-scope').selectOption({ index: 1 });
    await add('#create-skill');
    assert.equal(await page.locator('#skill-brief').inputValue(), '');
    await page.locator('#skill-brief').fill('Project idea');
    await close();
    await page.locator('#project-agent').selectOption('cursor');
    await add('#create-skill');
    assert.equal(await page.locator('#skill-brief').inputValue(), '');
    assert.equal(await page.locator('#skill-target').inputValue(), 'cursor');
    await close();
    await page.locator('#project-scope').selectOption('');
    await add('#create-skill');
    assert.equal(await page.locator('#skill-brief').inputValue(), 'Personal idea');
    assert.equal(await page.locator('#skill-target').inputValue(), 'claude');
    await close();
  });

  await checked('Unreadable imports keep pasted text and report a recoverable error', async () => {
    await add('#import-skill');
    await page.locator('#md-content').fill('Preserve my draft');
    await page.locator('#md-file').setInputFiles({
      name: 'broken.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from([0xff, 0xfe]),
    });
    await page.locator('#form-message').filter({ hasText: 'UTF-8' }).waitFor();
    assert.equal(await page.locator('#md-file').inputValue(), '');
    assert.equal(await page.locator('#md-content').inputValue(), 'Preserve my draft');
    await page.locator('#md-file').setInputFiles({
      name: 'ready.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('# Ready'),
    });
    await page.locator('#import-form button[type=submit]:enabled').waitFor();
    assert.equal(await page.locator('#md-content').inputValue(), '# Ready');
    await close();
  });

  await checked('A failed automatic description change keeps the confirmed choice', async () => {
    await page.locator('#library-settings').click();
    await page.locator('#auto-descriptions').waitFor();
    const states = await page.evaluate(async () => {
      const original = window.api;
      const input = document.querySelector('#auto-descriptions');
      const before = input.checked;
      try {
        window.api = (path, ...args) =>
          path === '/api/descriptions'
            ? Promise.reject(Error('Temporary preference error'))
            : original(path, ...args);
        input.click();
        await Promise.resolve();
        return [before, document.querySelector('#auto-descriptions').checked];
      } finally {
        window.api = original;
      }
    });
    assert.equal(states[0], states[1]);
    await close();
  });
  await checked('A background history sample restores its actual scope and timeframe', async () => {
    await page.locator('#project-scope').selectOption({ index: 1 });
    await page.locator('#project-agent').selectOption('codex');
    await page.locator('.sidebar [data-manage-tab="for-you"]').click();
    await page.locator('#usage-days').selectOption('30');
    await page.locator('#usage-scope').selectOption('project');
    await page.evaluate(async () => {
      const result = await api('/api/usage-preview', {
        project: projectSelection,
        target: 'codex',
        scope: 'all',
        days: 7,
      });
      showToolResult({ action: 'usage-deep-preview', result });
    });
    await page.locator('.history-coverage').waitFor();
    assert.equal(await page.locator('#usage-scope').inputValue(), 'all');
    assert.equal(await page.locator('#usage-days').inputValue(), '7');
    await page.locator('#discard-usage').click();
    await page.locator('.history-coverage').waitFor({ state: 'detached' });
    await page.locator('#project-scope').selectOption('');
  });

  await checked(
    'Saved history reopens with the right project and timeframe after launch',
    async () => {
      const { project, id } = await page.evaluate(async () => {
        const project = projectData[0].id;
        const sample = await api('/api/usage-preview', {
          target: 'codex',
          project,
          scope: 'all',
          days: 7,
        });
        const { saved } = await maintApi('sample-save', {
          preview: sample.preview,
          provider: sample.target,
          excerpts: sample.excerpts.map(({ id, text }) => ({ id, text })),
        });
        return { project, id: saved };
      });
      await page.reload();
      await page.locator('#maintenance').click();
      await page.locator('[data-maint-page="history"]').click();
      await page.locator('[data-sample-open="' + id + '"]').click();
      await page.locator('dialog.skill-dialog').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#project-scope').inputValue(), project);
      await page.locator('.history-coverage').waitFor();
      assert.equal(await page.locator('#usage-scope').inputValue(), 'all');
      assert.equal(await page.locator('#usage-days').inputValue(), '7');
      assert.equal(await page.locator('#usage-provider').inputValue(), 'codex');
      assert.match(await page.locator('.usage-review').innerText(), /Explicitly saved sample/);
      await page.locator('#discard-usage').click();
      await page.locator('.history-coverage').waitFor({ state: 'detached' });
      await page.locator('#project-scope').selectOption('');
    },
  );

  await checked(
    'Reconnect preserves Discover and its install destination without replaying actions',
    async () => {
      await page.locator('.sidebar [data-manage-tab="discover"]').click();
      const open = page.locator('[data-open-collection]').first();
      const id = await open.getAttribute('data-open-collection');
      await open.click();
      await page.locator('#collection-target').selectOption('cursor');
      await page.evaluate(() => window.rememberLibrary());
      await page.reload();
      await page.waitForFunction(
        () => view === 'manage' && manageTab === 'discover' && !!collectionData,
      );
      assert.equal(await page.evaluate(() => activeCollection), id);
      assert.equal(await page.locator('#collection-target').inputValue(), 'cursor');
      assert.equal(await page.locator('[data-collection-skill]:checked').count(), 0);
      await page.locator('[data-view=all]').click();
    },
  );

  await checked('A late layout preference keeps the recovered collection and target', async () => {
    await page.evaluate(() => select(skills.find(scopeMatches).id));
    await page.locator('.sidebar [data-manage-tab="discover"]').click();
    const collection = page.locator('[data-open-collection]').first();
    const id = await collection.getAttribute('data-open-collection');
    await collection.click();
    await page.locator('#collection-target').selectOption('cursor');
    await page.evaluate(() => window.rememberLibrary());
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const delayLayout = async (route) => {
      if (route.request().postDataJSON()?.keys?.includes('library.layout')) await gate;
      await route.continue();
    };
    await page.route('**/api/desk-preference', delayLayout);
    try {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => skills.length && document.querySelector('#collection-target'),
      );
      release();
      await page.locator('#sl-home:focus').waitFor();
      assert.equal(await page.evaluate(() => view), 'manage');
      assert.equal(await page.evaluate(() => activeCollection), id);
      assert.equal(await page.locator('#collection-target').inputValue(), 'cursor');
      assert.equal(await page.locator('[data-collection-skill]:checked').count(), 0);
      await page.locator('[data-view=all]').click();
    } finally {
      release();
      await page.unroute('**/api/desk-preference', delayLayout);
    }
  });

  await checked('An older catalog refresh cannot replace a newer snapshot', async () => {
    const visible = await page.evaluate(async () => {
      catalogEvents.close();
      const originalFetch = window.fetch;
      const originalApi = window.api;
      let release;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      let stale = true;
      try {
        window.fetch = async (path, ...args) => {
          if (path !== '/api/skills') return originalFetch(path, ...args);
          const status = stale ? 'Old snapshot' : 'New snapshot';
          if (stale) await gate;
          return {
            ok: true,
            json: async () => ({ descriptions: descriptionStatus, skills, status, errors: [] }),
          };
        };
        window.api = async (path, ...args) => {
          if (path !== '/api/manage') return originalApi(path, ...args);
          const marker = stale ? 'Old snapshot' : 'New snapshot';
          if (stale) await gate;
          return { ...manageData, marker };
        };
        const pending = Promise.all([syncCatalog(), loadManage(true)]);
        stale = false;
        await Promise.all([syncCatalog(), loadManage(true)]);
        release();
        await pending;
        return [document.querySelector('.sidebar footer').textContent, manageData.marker];
      } finally {
        release();
        window.api = originalApi;
        window.fetch = originalFetch;
      }
    });
    await page.reload();
    assert.deepEqual(visible, ['New snapshot', 'New snapshot']);
  });
};
