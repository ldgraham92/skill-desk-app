// QR images only carry an address. They never trigger a network request or approve a peer.
import encodeQR from './qr/index.js';
import decodeQR from './qr/decode.js';

function receiverAddress(text) {
  if (
    typeof text !== 'string' ||
    text.length > 21 ||
    !/^\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}$/.test(text)
  )
    return false;
  const [host, port] = text.split(':');
  const parts = host.split('.');
  if (
    parts.some((p) => Number(p) > 255 || String(Number(p)) !== p) ||
    Number(port) < 1 ||
    Number(port) > 65535
  )
    return false;
  const [a, b] = parts.map(Number);
  return (
    a === 10 ||
    a === 127 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254)
  );
}

document.addEventListener('skilldesk-receiver-address', ({ detail }) => {
  const host = document.querySelector('#nearby-address-qr');
  const addresses = detail.addresses.filter(receiverAddress);
  if (!host || !addresses.length) return;
  host.innerHTML = `<details class="nearby-manual">
    <summary>Show address QR code</summary>
    <p class="manage-note">This code contains only the network address. Keep your PIN and security code private.</p>
    <select aria-label="Address for QR code"></select>
    <p><img id="nearby-qr" alt="Receiver address QR code"></p>
    <button class="button" type="button">Copy address</button>
    <span role="status"></span></details>`;
  const select = host.querySelector('select');
  for (const address of addresses) select.add(new Option(address, address));
  if (addresses.length === 1) select.hidden = true;
  const result = host.querySelector('[role="status"]');
  const paint = () => {
    result.textContent = '';
    host.querySelector('img').src = encodeQR(select.value, 'data-url', { scale: 5, border: 4 });
  };
  select.onchange = paint;
  paint();
  host.querySelector('button').onclick = async () => {
    const address = select.value;
    try {
      await navigator.clipboard.writeText(address);
      if (address === select.value) result.textContent = 'Address copied';
    } catch {
      result.textContent = 'Select the address above and copy it manually.';
    }
  };
});

async function readImage(file) {
  if (!file || file.size > 5000000 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type))
    throw Error('Choose a PNG, JPEG, WebP or GIF up to 5 MB.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const address = decodeQR(context.getImageData(0, 0, canvas.width, canvas.height));
    if (receiverAddress(address)) return address;
  } catch {
    throw Error('Could not read the QR code. Crop the picture to the code or enter the address.');
  } finally {
    bitmap?.close();
  }
  throw Error('Choose a Skill-Desk receiver address QR code.');
}

document.addEventListener('skilldesk-nearby-send', () => {
  const host = document.querySelector('#nearby-read-qr');
  if (!host) return;
  host.innerHTML = `<label for="nearby-qr-file">Or choose a QR image</label>
    <input type="file" id="nearby-qr-file" accept="image/png,image/jpeg,image/webp,image/gif">
    <p class="manage-note" role="status">You can paste a screenshot of the receiver’s QR code here. Images stay on this computer.</p>`;
  const status = host.querySelector('[role="status"]');
  const input = host.querySelector('input');
  const field = document.querySelector('#nearby-address');
  let revision = 0;
  field.addEventListener('input', () => {
    revision++;
    status.textContent = '';
  });
  async function read(file) {
    const current = ++revision;
    status.textContent = 'Reading QR image…';
    try {
      const address = await readImage(file);
      if (!host.isConnected || current !== revision) return;
      field.value = address;
      field.focus();
      status.textContent = 'Address filled in. Check it, then choose Find device.';
    } catch (error) {
      if (current === revision) status.textContent = error.message;
    }
  }
  input.onchange = () => {
    const file = input.files[0];
    input.value = '';
    if (file) read(file);
  };
  host.closest('details').addEventListener('paste', (event) => {
    const file = event.clipboardData?.files[0];
    if (!file) return;
    event.preventDefault();
    read(file);
  });
});
