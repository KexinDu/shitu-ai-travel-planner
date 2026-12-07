import { load, save, listClips } from './storage.mjs';

export const publicDemo = document.querySelector('meta[name="shitu-public-demo"]')?.content === 'true';
export const workbenchOnline = !publicDemo && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const localKey = publicDemo ? 'shitu-public-demo-v1' : 'workbench-v1';

async function call(path, method = 'GET', input) {
  let reply;
  try {
    reply = await fetch(path, { method, signal: AbortSignal.timeout(14000),
      ...(method === 'GET' ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input || {}) }) });
  } catch {
    throw new Error('无法连接本机工作台。请启动 4174 服务并刷新。');
  }
  const result = await reply.json().catch(() => ({}));
  if (!reply.headers.get('X-Travel-Workspace') && [404, 405].includes(reply.status)) {
    throw new Error('当前本机进程缺少新版工作台接口。请在原窗口停止旧服务，再运行 node server.mjs 并刷新。');
  }
  if (!reply.ok) throw new Error(result.error || '本地工作台服务不可用');
  return result;
}
async function local() { return load(localKey, { materials: [], trips: [] }); }

export async function getWorkspace() {
  return workbenchOnline ? call('/api/workspace') : local();
}

export async function getPublicDemo() {
  if (!publicDemo) throw new Error('当前页面不是公开演示。');
  const { plan } = await call('/api/demo');
  if (!plan?.id || !Array.isArray(plan.plans)) throw new Error('演示案例不可用。');
  return plan;
}
export async function putTrip(plan) {
  if (workbenchOnline) return plan.revision ?
    call('/api/trips/' + encodeURIComponent(plan.id), 'PATCH', plan) : call('/api/trips', 'POST', plan);
  const db = await local();
  const existing = db.trips.find((item) => item.id === plan.id);
  if (!plan.revision && existing) return existing;
  const updated = { ...plan, created: plan.created || Date.now(), updated: Date.now(), revision: (plan.revision || 0) + 1 };
  db.trips = [...db.trips.filter((item) => item.id !== plan.id), updated];
  await save(localKey, db);
  return updated;
}
export async function deleteTrip(id) {
  if (workbenchOnline) return call('/api/trips/' + encodeURIComponent(id), 'DELETE');
  const db = await local();
  db.trips = db.trips.filter((item) => item.id !== id);
  await save(localKey, db);
}
export async function putMaterial(item, edit = false) {
  if (workbenchOnline) {
    if (edit) return call('/api/materials/' + encodeURIComponent(item.id), 'PATCH', {
      reasons: item.reasons, customReason: item.customReason, spotName: item.spotName, routeSpots: item.routeSpots, text: item.text, source: item.source, sourceNeedsReview: item.sourceNeedsReview,
    });
    const { material } = await call('/api/materials', 'POST', item);
    return material;
  }
  const db = await local();
  db.materials = [...db.materials.filter((clip) => clip.id !== item.id), item];
  await save(localKey, db);
  return item;
}
export async function deleteMaterial(id) {
  if (workbenchOnline) return call('/api/materials/' + encodeURIComponent(id), 'DELETE');
  return deleteMaterials([id]);
}
export async function deleteMaterials(ids) {
  if (workbenchOnline) return call('/api/materials', 'DELETE', { ids });
  const removed = new Set(ids);
  const db = await local();
  db.materials = db.materials.filter((item) => !removed.has(item.id));
  db.trips = db.trips.map((trip) => ({ ...trip, links: trip.links.filter((link) => !removed.has(link.materialId)) }));
  await save(localKey, db);
}
export async function pairingCode() { return call('/api/workspace/pair', 'POST'); }

export async function oldData() {
  const materials = await listClips();
  const trip = await load('trip-state', null);
  if (!materials.length && !trip?.trip?.destination) return null;
  let importId = await load('workbench-legacy-id', '');
  if (!importId) {
    importId = crypto.randomUUID();
    await save('workbench-legacy-id', importId);
  }
  return { version: 1, importId, materials, trip };
}
export async function importOldWeb(raw) {
  if (!raw || raw.version !== 1 || !/^[a-f0-9-]{36}$/iu.test(raw.importId || '') || !Array.isArray(raw.materials)) throw new Error('旧数据备份文件格式无效');
  const old = raw.trip;
  const plan = old?.trip?.destination ? { ...old, name: old.trip.destination, plans: old.selected ? [old.selected] : [],
    screen: old.selected ? 3 : 1, unlocked: old.selected ? 3 : 1,
    links: raw.materials.filter((clip) => clip.placeId || clip.required).map((clip) =>
      ({ materialId: clip.id, placeId: clip.placeId, required: clip.required })) } : null;
  const count = { success: 0, duplicate: 0, failed: 0 };
  if (workbenchOnline) {
    for (const [index, clip] of raw.materials.entries()) {
      try {
        const stats = await call('/api/workspace/import', 'POST', { importId: raw.importId + '-clip-' + index, materials: [clip] });
        for (const field of Object.keys(count)) count[field] += stats[field];
      } catch { count.failed++; }
    }
    if (plan) {
      try {
        const stats = await call('/api/workspace/import', 'POST', { importId: raw.importId + '-trip', trip: plan });
        for (const field of Object.keys(count)) count[field] += stats[field];
      } catch { count.failed++; }
    }
  } else {
    const db = await local();
    await save('workbench-backup-' + raw.importId, raw);
    for (const clip of raw.materials) {
      if (db.materials.some((item) => item.id === clip.id)) count.duplicate++;
      else { db.materials.push(clip); count.success++; }
    }
    if (plan) {
      const id = 'legacy-' + raw.importId;
      if (db.trips.some((item) => item.id === id)) count.duplicate++;
      else { db.trips.push({ ...plan, id, revision: 1, created: Date.now(), updated: Date.now() }); count.success++; }
    }
    await save(localKey, db);
  }
  return count;
}
