// The desktop service's origin changes on restart. Keep settings with the local
// helper, outside the installed library, including a revision for stale windows.
const deskStore = (() => {
  const revisions = new Map();
  const send = (message) => api('/api/desk-preference', message);
  async function read(keys) {
    const rows = await send({ op: 'read', keys });
    return rows.map(({ value = null, revision = 0 }, i) => {
      revisions.set(keys[i], revision);
      return value;
    });
  }
  async function save(op, key, value) {
    if (!revisions.has(key)) await read([key]);
    const result = await send({ op, key, value, revision: revisions.get(key) });
    revisions.set(key, result.revision);
  }
  return {
    get: async (key) => (await read([key]))[0],
    read,
    set: (key, value) => save('set', key, value),
    remove: (key) => save('remove', key),
  };
})();
