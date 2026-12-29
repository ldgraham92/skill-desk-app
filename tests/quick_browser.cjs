'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');

module.exports = async function quickChecks({ page, checked, fixture, close, out }) {
  const row = page.locator('[data-skill="context-edit"].skill-row');
  const dialog = page.locator('dialog.skill-dialog');
  const waitClosed = () => dialog.waitFor({ state: 'hidden' });
  async function activate(selector) {
    const button = page.locator(selector);
    await button.waitFor({ state: 'attached' });
    const menus = button.locator('xpath=ancestor::details[not(@open)]');
    while (await menus.count()) await menus.first().locator(':scope > summary').click();
    await button.click();
  }
  const file = fixture + '/skills/context-edit/SKILL.md';
  const original = fs.readFileSync(file);
  const setClipboard = () =>
    page.evaluate(() => {
      // Keep test prompts out of the operating system clipboard.
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.lastQuickCopy = text;
          },
        },
      });
    });

  await checked(
    'Agent guidance keeps the invocation even when the author left it out',
    async () => {
      // The synthetic author returns "Try this" with no skill prefix.
      await page.locator('.skill-row[data-skill="new-example"]').click();
      await page.locator('#use-agent').selectOption('cursor');
      const command = '/new-example Try this';
      assert.equal(await page.locator('#exact-command').textContent(), command);
      await setClipboard();
      await page.keyboard.press('Control+k');
      await page.locator('#quick-query').fill('new-example');
      await page.locator('#quick-option-0').waitFor();
      assert.equal(await page.locator('#quick-command').textContent(), command);
      await page.keyboard.press('Enter');
      await waitClosed();
      assert.equal(await page.evaluate(() => window.lastQuickCopy), command);
      assert.equal(
        await page.evaluate(() =>
          skillPrompt({ name: 'example', prompt: 'Try $example. See /example.md.' }, 'cursor'),
        ),
        'Try /example. See /example.md.',
      );
    },
  );

  await checked('Filtering by agent keeps the selected copy first in the switcher', async () => {
    const codex = page.locator('[data-agent-filter="codex"]');
    await codex.click();
    await page.locator('.skill-row[data-skill="browser-example"]').click();
    await page.locator('[data-location^="library-"]').click();
    const folder = await page.locator('[data-location][aria-pressed=true]').getAttribute('title');
    assert.ok(folder.endsWith('/.codex/skills/browser-example'));
    await page.keyboard.press('Control+k');
    await page.locator('#quick-query').fill('browser-example');
    await page.locator('#quick-option-0').waitFor();
    assert.equal(await page.locator('#quick-option-0 small').getAttribute('title'), folder);
    await close();
    await codex.click();
  });

  await checked(
    'Quick switcher chooses an agent from the keyboard and copies the exact preview',
    async () => {
      await row.click();
      await setClipboard();
      await page.keyboard.press('Control+k');
      await page.locator('#quick-query').waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.id), 'quick-query');
      await page.keyboard.type('context-edit');
      await page.locator('#quick-option-0').waitFor();
      assert.match(await page.locator('#quick-command').textContent(), /\$context-edit/);
      await page.keyboard.press('ArrowDown');
      assert.match(await page.locator('#quick-command').textContent(), /\/context-edit/);
      const text = await page.locator('#quick-command').textContent();
      await page.keyboard.press('Enter');
      await waitClosed();
      assert.equal(await page.evaluate(() => window.lastQuickCopy), text);
      assert.equal(await row.getAttribute('aria-pressed'), 'true');
      await page.locator('#use-agent').selectOption('cursor');
      const exact = await page.locator('#exact-command').textContent();
      await page.keyboard.press('Control+k');
      await page.locator('#quick-query').fill('context-edit');
      await page.locator('#quick-option-0').filter({ hasText: 'Cursor' }).waitFor();
      assert.equal(await page.locator('#quick-command').textContent(), exact);
      await page.keyboard.press('Enter');
      await waitClosed();
      assert.equal(await page.evaluate(() => window.lastQuickCopy), exact);
    },
  );

  await checked(
    'Local templates survive reopening, follow the selected agent and forget entered values',
    async () => {
      await activate('#prompt-template');
      const edit = page.locator('#quick-text');
      await edit.fill('Missing invocation {{branch}}');
      assert.equal(await edit.evaluate((input) => input.validity.valid), false);
      await edit.fill('{{skill}} Review {{branch}} for {{focus area}}. Repeat {{branch}}.');
      await page.locator('#quick-template [type=submit]').click();
      await waitClosed();
      // Reproduce a fast preference read while the last renderer script is in flight.
      await page.route(
        '**/sync.js',
        async (route) => {
          await page.waitForFunction(() => !!window.QuickSkills);
          await page.evaluate(() => window.dispatchEvent(new CustomEvent('skilldesk-templates')));
          await route.continue();
        },
        { times: 1 },
      );
      await page.reload();
      await row.click();
      await setClipboard();
      const viewport = page.viewportSize();
      await page.setViewportSize({ width: 390, height: 844 });
      // This is also the handler invoked by the Tauri tray item.
      await page.evaluate(() => window.QuickSkills.open());
      await page.locator('#quick-agent').selectOption('cursor');
      await page.locator('#quick-query').fill('context-edit');
      await page.locator('#quick-copy').filter({ hasText: 'Fill in prompt' }).waitFor();
      assert.equal(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1), true);
      await page.screenshot({ path: out + '/quick-mobile.png' });
      await page.keyboard.press('Enter');
      await page.locator('#quick-value-0').waitFor();
      assert.equal(await page.locator('#quick-fill input').count(), 2);
      const requests = [];
      const collect = (request) => requests.push(request.postData() || '');
      page.on('request', collect);
      try {
        await page.locator('#quick-value-0').fill('temporary-input');
        await page.locator('#quick-value-1').fill('<em>exact</em>');
        assert.equal(await page.locator('#quick-fill pre em').count(), 0);
        await page.keyboard.press('Enter');
        await waitClosed();
        assert.equal(
          await page.evaluate(() => window.lastQuickCopy),
          '/context-edit Review temporary-input for <em>exact</em>. Repeat temporary-input.',
        );
        await page.locator('#quick-fill').waitFor({ state: 'detached' });
        await page.setViewportSize(viewport);
        await activate('#prompt-template');
        assert.doesNotMatch(await edit.inputValue(), /temporary-input/);
        await page.locator('#quick-default').click();
        await waitClosed();
        assert.ok(requests.every((body) => !body.includes('temporary-input')));
      } finally {
        page.off('request', collect);
        await page.evaluate(() => {
          delete navigator.clipboard;
          delete window.lastQuickCopy;
        });
      }
      assert.deepEqual(fs.readFileSync(file), original);
    },
  );

  await checked(
    'Paste and drop populate review forms, preserving the installation point',
    async () => {
      await page.evaluate(() => {
        const data = new DataTransfer();
        data.setData('text/plain', 'https://github.com/fixture/skills');
        document.body.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        );
      });
      assert.equal(
        await page.locator('#repo-url').inputValue(),
        'https://github.com/fixture/skills',
      );
      assert.equal(await page.locator('#import-mode').inputValue(), 'github');
      await close();
      await page.evaluate(() => {
        const data = new DataTransfer();
        data.items.add(new File(['# Sample Markdown'], 'sample.md', { type: 'text/markdown' }));
        document.body.dispatchEvent(
          new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
        );
      });
      assert.equal(await page.locator('#md-content').inputValue(), '# Sample Markdown');
      await close();
      // A second drop must not erase unfinished form input.
      await page.evaluate(() => {
        const data = new DataTransfer();
        data.items.add(new File(['# Other Markdown'], 'other.md', { type: 'text/markdown' }));
        document.body.dispatchEvent(
          new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
        );
      });
      await page.locator('#quick-keep').click();
      assert.equal(await page.locator('#md-content').inputValue(), '# Sample Markdown');
      await close();

      await activate('#drop-import');
      await page.locator('#quick-folder').setInputFiles(fixture + '/skills/context-edit');
      await page.locator('#quick-package').waitFor();
      assert.match(await page.locator('.quick-files').textContent(), /notes\.md/);
      const target = fixture + '/.cursor/skills/context-edit';
      await page.locator('#package-target').selectOption('cursor');
      await page.locator('#quick-package [type=submit]').click();
      await page.locator('#install-package').waitFor();
      assert.match(await page.locator('#package-candidates').textContent(), /notes\.md/);
      assert.ok((await page.locator('#dialog-body').textContent()).includes('/.cursor/skills'));
      assert.equal(fs.existsSync(target), false);
      await page.locator('#discard-draft').click();
      await waitClosed();
      assert.equal(fs.existsSync(target), false);
      assert.deepEqual(fs.readFileSync(file), original);
      // Build an authentic ZIP with the same disposable helper used by the app.
      const zip = await page.evaluate(async () => {
        const result = await api('/api/package-export', { ids: ['context-edit'] });
        return (await api('/api/package-save', { export: result.export })).path;
      });
      assert.ok(zip.startsWith(fixture + '/Downloads/'));
      await page.evaluate((contents) => {
        const bytes = Uint8Array.from(atob(contents), (c) => c.charCodeAt(0));
        const data = new DataTransfer();
        data.items.add(new File([bytes], 'sample.skilldesk.zip', { type: 'application/zip' }));
        document.body.dispatchEvent(
          new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
        );
      }, fs.readFileSync(zip).toString('base64'));
      await page.locator('#quick-package [type=submit]').click();
      await page.locator('#install-package').waitFor();
      assert.equal(await page.locator('[name=package-candidate]').isDisabled(), true);
      assert.equal(await page.locator('#install-package').isDisabled(), true);
      await page.locator('#discard-draft').click();
      await waitClosed();
      assert.deepEqual(fs.readFileSync(file), original);
      await page.locator('[data-view="all"]').click();
    },
  );
};
