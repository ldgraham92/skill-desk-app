'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// The chooser, archive, and final installation review run against the local fixture.
// Stand in for discovery and peer traffic so no listener or multicast is started.
module.exports = async ({ page, checked, fixture, close, out }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  const find = (selector) => page.locator(selector);
  const click = (selector) => find(selector).click();
  await find('#search').fill('context-edit');
  await click('.skill-row[data-skill="context-edit"]');
  const calls = [],
    sent = [],
    decisions = [];
  let session, archive, qrImage;
  const address = '127.0.0.1:53317';
  const peers = ['Den', 'Study'].map((alias, i) => ({
    id: 'device-' + i,
    alias,
    ip: i ? '127.0.0.1' : '127.0.0.2',
    code: 'ABC 000' + i,
  }));
  const intercept = async (route) => {
    const request = route.request();
    const op = new URL(request.url()).pathname.split('/').at(-1);
    const body = request.postDataJSON();
    calls.push(op);
    if (op === 'nearby-start')
      session = {
        mode: body.mode,
        active: true,
        phase: 'ready',
        alias: 'Desk 1',
        code: 'DEF 0033',
        pin: '123456',
        addresses: [address],
        peers,
        progress: 0,
      };
    if (op === 'nearby-stop') session = { active: false };
    if (op === 'nearby-send') {
      sent.push(body);
      session.phase = 'sent';
    }
    if (op === 'nearby-probe') session.selectedPeer = peers[1].id;
    if (op === 'nearby-decide') {
      decisions.push(body);
      session.phase = body.accept ? 'received' : 'ready';
      session.incoming = null;
    }
    if (op === 'nearby-preview') {
      const response = await route.fetch({
        url: new URL('/api/package-preview', request.url()).href,
        postData: { ...body, data: archive.toString('base64') },
      });
      session = { active: false };
      return route.fulfill({ response });
    }
    await route.fulfill({ json: session });
  };
  await page.route('**/api/nearby-*', intercept);
  try {
    await checked(
      'Share skills keeps the selected copy and offers a reviewed ZIP fallback',
      async () => {
        await click('#share-skills');
        await find('#share-receive').waitFor();
        await find('dialog.skill-dialog').screenshot({ path: path.join(out, 'share-skills.png') });
        await click('#share-save');
        assert.equal(await find('[name=package-skill]:checked').count(), 1);
        assert.equal(await find('[name=package-skill]:checked').inputValue(), 'context-edit');
        await click('#package-select-none');
        assert.ok(await find('#prepare-export').isDisabled());
        await find('#package-search').fill('context-edit');
        await click('#package-select-all');
        assert.equal(await find('[name=package-skill]:checked').count(), 1);
        await click('#prepare-export');
        await find('.share-manifest').filter({ hasText: 'notes.md' }).waitFor();
        assert.equal(await find('#nearby-send-export').count(), 0);
        const saving = page.waitForResponse((r) => r.url().endsWith('/api/package-save'));
        await click('#download-package');
        const saved = await (await saving).json();
        assert.equal(path.dirname(saved.path), path.join(fixture, 'Downloads'));
        archive = fs.readFileSync(saved.path);
        await find('#form-message').filter({ hasText: 'Saved to' }).waitFor();
        await close();
        await click('#share-skills');
        await click('#share-import');
        await find('#package-file').waitFor();
        await close();
        assert.deepEqual(calls, []);
      },
    );
    await checked('Receiving requires approval and a separate installation review', async () => {
      await page.evaluate(() => {
        window.receiverEvents = [];
        document.addEventListener('skilldesk-receiver-address', (e) =>
          window.receiverEvents.push(e.detail),
        );
      });
      await click('#share-skills');
      await click('#share-receive');
      await find('#nearby-receiver-address').waitFor();
      assert.equal(await find('#nearby-receiver-address').getAttribute('data-address'), address);
      await click('#nearby-address-qr summary');
      const source = await find('#nearby-qr').getAttribute('src');
      assert.match(source, /^data:image\/gif;base64,/);
      qrImage = Buffer.from(source.split(',')[1], 'base64');
      await find('dialog.skill-dialog').screenshot({ path: path.join(out, 'share-receiver.png') });
      session.phase = 'offered';
      session.incoming = {
        id: 'test-offer',
        alias: 'Desk 2',
        ip: '192.0.2.9',
        size: archive.length,
      };
      await find('#nearby-accept').waitFor();
      assert.deepEqual(await page.evaluate(() => window.receiverEvents), [
        { address, addresses: [address] },
      ]);
      assert.equal(await find('#install-package').count(), 0);
      assert.equal(await find('#nearby-address-qr details').evaluate((el) => el.open), true);
      await click('#nearby-accept');
      await find('#nearby-preview').waitFor();
      assert.deepEqual(decisions, [{ id: 'test-offer', accept: true }]);
      assert.equal(calls.includes('nearby-preview'), false);
      assert.equal(await find('#install-package').count(), 0);
      await find('#nearby-target').selectOption('cursor');
      await click('#nearby-preview');
      await find('#install-package').waitFor();
      assert.match(await find('#dialog-body').innerText(), /context-edit/);
      await click('#discard-draft');
      await find('dialog.skill-dialog').waitFor({ state: 'hidden' });
      assert.ok(!fs.existsSync(path.join(fixture, '.cursor', 'skills', 'context-edit')));
      calls.length = 0;
    });
    await checked(
      'A reviewed package can reach two desktops with separate confirmations',
      async () => {
        await click('#share-skills');
        await click('#share-send');
        await click('#prepare-export');
        await click('#change-package');
        assert.equal(await find('[name=package-skill]:checked').inputValue(), 'context-edit');
        await click('#prepare-export');
        await find('#nearby-send-export').waitFor();
        assert.deepEqual(calls, []);
        await click('#nearby-send-export');
        for (const [i, peer] of peers.entries()) {
          await find('#nearby-peer').waitFor();
          assert.equal(await find('#nearby-peer').inputValue(), '');
          assert.equal(await find('#nearby-pin').inputValue(), '');
          assert.equal(await find('#nearby-confirm').isChecked(), false);
          if (i === 0) await find('#nearby-peer').selectOption(peer.id);
          else {
            await click('.nearby-manual summary');
            const file = find('#nearby-qr-file');
            const status = find('#nearby-read-qr [role="status"]');
            await file.setInputFiles({
              name: 'invalid.gif',
              mimeType: 'image/gif',
              buffer: Buffer.from('invalid'),
            });
            await status.filter({ hasText: 'Could not read' }).waitFor();
            assert.equal(await find('#nearby-address').inputValue(), '');
            await file.setInputFiles({
              name: 'receiver.gif',
              mimeType: 'image/gif',
              buffer: qrImage,
            });
            await status.filter({ hasText: 'Address filled in' }).waitFor();
            // Decoding the generated GIF accepts only a raw IPv4:port payload.
            assert.equal(await find('#nearby-address').inputValue(), address);
            assert.equal(calls.includes('nearby-probe'), false);
            assert.equal(await find('#nearby-pin').inputValue(), '');
            assert.equal(await find('#nearby-confirm').isChecked(), false);
            assert.ok(await find('#nearby-send').isDisabled());
            assert.equal(sent.length, 1);
            await find('dialog.skill-dialog').screenshot({
              path: path.join(out, 'share-sender.png'),
            });
            await click('#nearby-probe');
          }
          await find('#nearby-peer-code').filter({ hasText: peer.code }).waitFor();
          assert.ok(await find('#nearby-send').isDisabled());
          await find('#nearby-confirm').check();
          await find('#nearby-pin').fill('12345');
          assert.ok(await find('#nearby-send').isDisabled());
          await find('#nearby-pin').fill('12345' + i);
          await click('#nearby-send');
          await find('#nearby-send-again').waitFor();
          if (i === 0) await click('#nearby-send-again');
        }
        assert.equal(sent.length, 2);
        assert.ok(sent[0].export);
        assert.equal(sent[1].export, sent[0].export);
        assert.deepEqual(
          sent.map((s) => [s.peer, s.pin, s.confirmed]),
          [
            ['device-0', '123450', true],
            ['device-1', '123451', true],
          ],
        );
        assert.equal(calls.filter((op) => op === 'nearby-start').length, 2);
        await click('#nearby-stop');
        await page.waitForFunction(() => !nearbyView);
        await page.evaluate(() => nearbyStop);
        assert.equal(calls.filter((op) => op === 'nearby-stop').length, 2);
      },
    );
  } finally {
    await page.reload();
    await page.unroute('**/api/nearby-*', intercept);
  }
};
