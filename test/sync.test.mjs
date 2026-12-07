import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordCapture, flush, checkConnection } from '../extension/sync.mjs';

test('工作台离线时持久化队列，网络恢复后保留同一操作标识自动重试', async (t) => {
  const memory = { workspaceToken: 'test', workspaceLegacyImported: true };
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    const input = JSON.parse(request.body);
    captures.push(input);
    if (offline) throw Error('connect refused');
    return Response.json({ material: { id: input.material.id } });
  });
  const captures = [];
  let offline = true;
  globalThis.chrome = { storage: { local: {
    async get(key) { return key == null ? structuredClone(memory) : { [key]: structuredClone(memory[key]) }; },
    async set(value) { Object.assign(memory, structuredClone(value)); },
  } } };
  try {
    await recordCapture({ id: 'segment', text: '测试评论', type: 'comment' });
    await flush();
    assert.equal(memory['workbench-clip:segment'].sync, 'pending');
    assert.match(memory.syncError, /无法连接本机 4174/u);
    offline = false;
    await flush();
    assert.equal(memory['workbench-clip:segment'].sync, 'synced');
    assert.equal(captures.length, 2);
    assert.equal(captures[0].operationId, captures[1].operationId);
    await flush();
    assert.equal(captures.length, 2);
  } finally { delete globalThis.chrome; }
});

test('服务停机和访问限制保留授权，只有明确的凭证失效才要求重新配对', async (t) => {
  const token = 'a'.repeat(64);
  const state = { workspaceToken: token, workspaceConnection: 'connected' };
  let outcome = 'offline';
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    assert.equal(request.headers.Authorization, 'Bearer ' + token);
    if (outcome === 'offline') throw new Error('connection refused');
    if (outcome === 'blocked') return Response.json({ error: '来源受限' }, { status: 403 });
    if (outcome === 'invalid') return Response.json({ code: 'PAIRING_INVALID' }, { status: 403 });
    return Response.json({ connected: true });
  });
  globalThis.chrome = { storage: { local: {
    async get(keys) { return Object.fromEntries(keys.map((key) => [key, state[key]])); },
    async set(update) { Object.assign(state, update); },
  } } };
  try {
    for (const value of ['offline', 'blocked', 'connected', 'invalid']) {
      outcome = value;
      assert.equal(await checkConnection(), value === 'connected');
      assert.equal(state.workspaceConnection, value);
      assert.equal(state.workspaceToken, token);
    }
  } finally { delete globalThis.chrome; }
});
