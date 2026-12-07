export const workspaceUrl = 'http://127.0.0.1:4174';
const key = (id) => 'workbench-clip:' + id;
let syncing;

export async function requestWorkspace(path, input, token, method = 'POST') {
  let reply;
  try {
    reply = await fetch(workspaceUrl + path, {
      method, signal: AbortSignal.timeout(12000), headers: {
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}),
      }, ...(method === 'POST' ? { body: JSON.stringify(input) } : {}),
    });
  } catch (cause) {
    throw new Error('无法连接本机 4174 工作台。请确认新版服务已启动。', { cause });
  }
  const result = await reply.json().catch(() => ({}));
  if (path.startsWith('/api/workspace/') && [404, 405].includes(reply.status)) {
    throw Object.assign(new Error('4174 正在运行旧版服务。请重启 Node 后再配对。'), { status: reply.status });
  }
  if (!reply.ok) throw Object.assign(new Error(result.error || '工作台服务暂不可用'), { status: reply.status, code: result.code });
  return result;
}

export async function recordCapture(clip, update = false) {
  const id = clip.id || crypto.randomUUID();
  const item = { id, text: '', reasons: [], created: Date.now(), ...clip, sync: 'pending', update, operationId: crypto.randomUUID() };
  await chrome.storage.local.set({ [key(id)]: item, ...(update || ['hotel-quote', 'hotel-collection'].includes(clip.type) ? {} : { latestClip: id }), captureError: '' });
  void flush();
  return item;
}

export async function pairWorkspace(code) {
  const result = await requestWorkspace('/api/workspace/pair', { code });
  if (!/^[a-f0-9]{64}$/u.test(result.token || '')) throw new Error('工作台未返回有效的配对凭证');
  await chrome.storage.local.set({ workspaceToken: result.token, workspaceConnection: 'connected', syncError: '' });
  void flush();
}

export async function checkConnection() {
  const { workspaceToken, workspaceConnection } = await chrome.storage.local.get(['workspaceToken', 'workspaceConnection']);
  if (!workspaceToken) return false;
  try {
    const result = await requestWorkspace('/api/workspace/connection', undefined, workspaceToken, 'GET');
    if (result.connected !== true) throw new Error('工作台未确认连接');
    await chrome.storage.local.set({ workspaceConnection: 'connected',
      ...(['offline', 'blocked', 'invalid'].includes(workspaceConnection) ? { syncError: '' } : {}) });
    return true;
  } catch (error) {
    await chrome.storage.local.set({ workspaceConnection: error.code === 'PAIRING_INVALID' ? 'invalid' : error.status === 403 ? 'blocked' : 'offline', syncError: error.message });
    return false;
  }
}

export async function refreshConnection() {
  if (await checkConnection()) await flush();
}

async function importOld(storage, token) {
  const legacy = Object.entries(storage).filter(([name]) => name.startsWith('clip:')).map(([, item]) => item);
  if (!legacy.length && !storage['trip-state']) return;
  let source = storage.workspaceLegacyId;
  if (!source) {
    source = crypto.randomUUID();
    await chrome.storage.local.set({ workspaceLegacyId: source });
  }
  const counts = { success: 0, duplicate: 0, failed: 0 };
  function tally(result) { for (const field of Object.keys(counts)) counts[field] += result[field]; }
  for (const clip of legacy) tally(await requestWorkspace('/api/workspace/import', { importId: source + '-' + clip.id, materials: [clip] }, token));
  const old = storage['trip-state'];
  if (old?.trip?.destination) {
    const links = legacy.filter((clip) => clip.placeId || clip.required).map((clip) =>
      ({ materialId: clip.id, placeId: clip.placeId, required: clip.required }));
    tally(await requestWorkspace('/api/workspace/import', { importId: source + '-trip', trip: {
      ...old, name: old.trip.destination, plans: old.selected ? [old.selected] : [], screen: old.selected ? 3 : 1, links,
    } }, token));
  }
  await chrome.storage.local.set({ workspaceLegacyImported: !counts.failed, workspaceImportStats: counts });
}

export function flush() {
  if (syncing) return syncing;
  syncing = (async () => {
    const storage = await chrome.storage.local.get(null);
    const token = storage.workspaceToken;
    if (!token) return;
    let importError;
    if (!storage.workspaceLegacyImported) {
      try { await importOld(storage, token); }
      catch (error) { importError = error.message; }
    }
    const batch = Object.entries(storage).filter(([name, item]) => name.startsWith('workbench-clip:') && item.sync === 'pending');
    for (const [name, item] of batch) {
      let result;
      let failure;
      try {
        result = await requestWorkspace('/api/materials', { material: item, update: item.update, operationId: item.operationId }, token);
      } catch (error) {
        if (![400, 413, 415].includes(error.status)) throw error;
        failure = error.message;
      }
      const current = (await chrome.storage.local.get(name))[name];
      if (current?.operationId !== item.operationId) continue;
      await chrome.storage.local.set({ [name]: { ...item, sync: failure ? 'failed' : result.material?.deleted ? 'removed' : 'synced',
        syncFailure: failure || '', remoteId: result?.material?.id } });
    }
    await chrome.storage.local.set({ syncError: importError ? '旧素材导入待重试：' + importError : '' });
  })().catch(async (error) => {
    await chrome.storage.local.set({ syncError: error.message,
      workspaceConnection: error.code === 'PAIRING_INVALID' ? 'invalid' : error.status === 403 ? 'blocked' : 'offline' }).catch(() => {});
  }).finally(() => { syncing = null; });
  return syncing;
}

export async function listCaptures() {
  const storage = await chrome.storage.local.get(null);
  const entries = Object.entries(storage).filter(([name,item]) =>
    (name.startsWith('workbench-clip:') || (name.startsWith('clip:') && !storage[key(item.id)])) && item.sync !== 'removed');
  const seen = new Set();
  return entries.map(([, item]) => item).sort((a, b) => b.created - a.created).filter((item) => {
    let imageIdentity = '';
    if (item.type === 'image') {
      try {
        const note = new URL(item.source);
        const media = new URL(item.originalUrl || item.imageUrl);
        const noteId = /^\/(?:explore|discovery\/item)\/([a-f0-9]{24})\/?$/iu.exec(note.pathname)?.[1];
        const stable = /\/(notes_pre_post|notes)\/([a-z0-9_-]{20,})(?:!|$)/iu.exec(media.pathname);
        if (noteId && stable && /(?:^|\.)xhscdn\.com$/iu.test(media.hostname)) imageIdentity = noteId + '/' + stable[1] + '/' + stable[2];
      } catch {}
    }
    const identity = imageIdentity || item.remoteId || item.id;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}
