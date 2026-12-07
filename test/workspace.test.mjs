import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';
import { createWorkspaceStore } from '../workspace-store.mjs';
import { captureImage } from '../extension/media.mjs';
import { qingdaoDemo } from '../web/qingdao-demo.mjs';
import { chooseStrategies, pricePlan } from '../web/planner.mjs';

const sample = (id, source = 'https://www.xiaohongshu.com/explore/0123456789abcdef01234567') => ({ id, type: 'post', text: '看海', source });
const plan = (id, links = []) => ({ id, name: id, screen: 2, trip: { travelers: 3, destination: '青岛', start: '2026-12-12', budget: 990 },
  data: { activities: [], lodgings: [], routes: [] }, links, plans: [{ total: 900 }], selected: { total: 900 }, conditionDraft: { travelers: '5' } });
async function withDirectory(run) {
  const directory = await mkdtemp(join(tmpdir(), 'shitu-test-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}
async function listen(dir) {
  const server = createApp({ WORKSPACE_DIR: dir });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const base = 'http://127.0.0.1:' + server.address().port;
  return { base, close: () => new Promise((resolve) => server.close(resolve)) };
}
const originExt = 'chrome-extension://' + 'a'.repeat(32);
function request(base, path, method = 'GET', payload = {}, origin = base, token) {
  return fetch(base + path, { method,
    headers: { Origin: origin, ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }) },
    ...(method === 'GET' ? {} : { body: JSON.stringify(payload) }) });
}

test('旧计划兼容保存，费用来源、核实状态和修改历史可重新读取', () => withDirectory(async (dir) => {
  const store = createWorkspaceStore(dir);
  const saved = await store.saveTrip(plan('old-plan'));
  assert.equal(saved.data.expenses, undefined);
  const original = { id: 'fee-1', target: 'transit:station', name: '到酒店的车费', category: 'transit',
    unit: 'group', currency: 'CNY', amount: 40, state: 'user', updatedAt: 1 };
  const edited = { ...original, amount: 36, state: 'verified', source: '打车收据', checkedAt: '2026-12-04', updatedAt: 2, history: [original] };
  const savedAgain = await store.saveTrip({ ...saved, data: { ...saved.data, expenses: [edited] } }, saved.id);
  assert.equal(savedAgain.trip.budget, 990);
  const { trips: [reloaded] } = await createWorkspaceStore(dir).snapshot();
  assert.equal(reloaded.data.expenses[0].source, '打车收据');
  assert.equal(reloaded.data.expenses[0].checkedAt, '2026-12-04');
  assert.equal(reloaded.data.expenses[0].state, 'verified');
  assert.equal(reloaded.data.expenses[0].history[0].amount, 40);
  await assert.rejects(store.saveTrip({ ...reloaded, data: { ...reloaded.data, expenses: [edited, { ...edited, id: 'duplicate' }] } },
    reloaded.id), /只能有一条/u);
}));

test('青岛预算演示固定标识幂等，与已有青岛计划隔离', () => withDirectory(async (dir) => {
  const store = createWorkspaceStore(dir);
  const original = await store.saveTrip(plan('qingdao-original'));
  const seed = qingdaoDemo();
  const first = await store.saveTrip(seed);
  const edited = await store.saveTrip({ ...first, name: '编辑过的演示' }, first.id);
  const repeated = await store.saveTrip(seed);
  assert.equal(repeated.revision, edited.revision);
  assert.equal(repeated.name, '编辑过的演示');
  const { trips } = await createWorkspaceStore(dir).snapshot();
  assert.equal(trips.length, 2);
  assert.deepEqual(trips.find(({ id }) => id === original.id), original);
  const priced = first.plans.map((candidate) => pricePlan(candidate, first.trip, first.data));
  assert.deepEqual(chooseStrategies(priced, first.sampleClips).options.map(({ label }) => label), ['行程备选', '行程备选']);
  assert.ok(priced.every((candidate) => candidate.expenses.currencies.CNY.verified === 27 && candidate.expenses.pending > 0));
}));

test('本机来源限制、单次配对、幂等写入、服务重启后保留素材及配对', () => withDirectory(async (dir) => {
  let local = await listen(dir);
  try {
    const { base } = local;
    assert.equal((await request(base, '/api/workspace', 'GET', {}, 'https://elsewhere.example')).status, 403);
    assert.equal((await request(base, '/api/materials', 'POST', sample('clip1'), originExt)).status, 403);
    const { code } = await (await request(base, '/api/workspace/pair', 'POST')).json();
    const { token } = await (await request(base, '/api/workspace/pair', 'POST', { code }, originExt)).json();
    assert.ok(token);
    assert.equal((await request(base, '/api/workspace/pair', 'POST', { code }, originExt)).status, 403);
    assert.equal((await request(base, '/api/materials', 'POST', sample('clip1'), 'chrome-extension://' + 'b'.repeat(32), token)).status, 403);
    const input = { material: sample('clip1'), operationId: 'op-1' };
    const send = () => request(base, '/api/materials', 'POST', input, originExt, token).then((res) => res.json());
    const replies = await Promise.all([send(), send()]);
    assert.equal(replies.filter((item) => item.duplicate).length, 1);
    const imageBytes = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yX1YAAAAASUVORK5CYII=';
    const imageUrl = 'https://pic.xhscdn.com/photo-1';
    const image = { ...sample('original'), type: 'image', text: '', imageKind: 'original-file',
      image: 'data:image/png;base64,' + imageBytes, originalUrl: imageUrl };
    assert.equal((await request(base, '/api/materials', 'POST', image, originExt, token)).status, 200);
    const file = await request(base, '/api/materials/original/image');
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'image/png');
    assert.equal(Buffer.from(await file.arrayBuffer()).toString('base64'), imageBytes);
    await local.close();
    local = await listen(dir);
    const snapshot = await (await request(local.base, '/api/workspace')).json();
    assert.equal(snapshot.materials.length, 2);
    assert.equal((await request(local.base, '/api/materials', 'POST', sample('clip2'), originExt, token)).status, 200);
  } finally { await local.close(); }
}));

test('计划分离、状态恢复、取消关联与删除计划保留素材、删除素材保留结果', () => withDirectory(async (dir) => {
  const store = createWorkspaceStore(dir);
  await store.material(sample('m1'));
  const first = await store.saveTrip(plan('A', [{ materialId: 'm1', placeId: 'place-a', required: true }]));
  await store.saveTrip(plan('B', [{ materialId: 'm1', placeId: 'place-b' }]));
  await assert.rejects(store.saveTrip({ ...first, revision: 0 }, first.id), { status: 409 });
  const data = await createWorkspaceStore(dir).snapshot();
  assert.equal(data.trips[0].trip.travelers, 3);
  assert.equal(data.trips[0].conditionDraft.travelers, '5');
  assert.equal(data.trips[0].screen, 2);
  assert.equal(data.trips[0].plans[0].total, 900);
  assert.equal(data.trips[0].selected.total, 900);
  assert.deepEqual(data.trips.map((item) => item.links[0].placeId), ['place-a', 'place-b']);
  await store.saveTrip({ ...first, links: [] }, first.id);
  await store.removeTrip('A');
  assert.equal((await store.snapshot()).materials.length, 1);
  await store.removeMaterial('m1');
  const after = await createWorkspaceStore(dir).snapshot();
  assert.equal(after.materials.length, 0);
  assert.deepEqual(after.trips[0].links, []);
  await store.material(sample('m1'));
  assert.equal((await store.snapshot()).materials.length, 0);
}));

test('复制导入保留备份、同源去重不混淆不同来源、同笔记多图独立', () => withDirectory(async (dir) => {
  const store = createWorkspaceStore(dir);
  const payload = { importId: 'old-1', materials: [sample('a'), sample('b'), sample('c', 'https://www.xiaohongshu.com/explore/1123456789abcdef01234567')], trip: plan('old') };
  assert.deepEqual(await store.importLegacy(payload), { success: 3, duplicate: 1, failed: 0 });
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'backups', 'old-1.json'), 'utf8')), payload);
  assert.deepEqual(await store.importLegacy(payload), { success: 0, duplicate: 4, failed: 0 });
  const photo = { ...sample('image-a'), type: 'image', text: '', imageUrl: 'https://pic.xhscdn.com/id1', imageKind: 'unavailable', imageKey: 'id1' };
  await store.material(photo);
  await store.material({ ...photo, id: 'image-b', imageKey: 'id2' });
  await store.material({ ...photo, id: 'image-a-again' });
  await store.material({ ...photo, id: 'legacy-crop', imageKey: 'crop', imageKind: '', image: 'data:image/jpeg;base64,YQ==' });
  const { materials } = await store.snapshot();
  assert.equal(materials.filter((item) => item.type === 'image').length, 3);
  assert.equal(materials.find((item) => item.id === 'legacy-crop').imageKind, 'crop');
  await assert.rejects(store.material({ ...photo, imageKind: 'original-file' }));
}));

test('图片抓取失败区分已知原图链接和预览来源，且拒绝非图片域名', async () => {
  const missing = async () => Response.json({}, { status: 404 });
  const preview = 'https://sns-webpic-qc.xhscdn.com/abc!view';
  const original = 'https://sns-webpic-qc.xhscdn.com/abc';
  assert.equal((await captureImage({ imageUrl: preview }, missing)).imageKind, 'unavailable');
  assert.equal((await captureImage({ imageUrl: preview, originalUrl: original }, missing)).imageKind, 'original-link');
  const result = await captureImage({ originalUrl: 'https://outside.example/image' }, () => assert.fail('不应请求第三方'));
  assert.equal(result.imageUrl, '');
});

test('小红书图片 CDN 签名变化不重复，历史重复记录及其引用可读取', () => withDirectory(async (dir) => {
  const store = createWorkspaceStore(dir);
  const note = 'https://www.xiaohongshu.com/explore/0123456789abcdef01234567';
  const original = { type: 'image', source: note, id: 'first', imageKind: 'preview-link',
    imageUrl: 'https://pic.xhscdn.com/20260101/signature-a/notes_pre_post/1040g3k831repsbou1e005pieo4oholhtijsr3o0!a' };
  const changed = { ...original, id: 'latest', imageUrl: original.imageUrl.replace('signature-a', 'signature-b').replace('!a', '!b') };
  await store.material(original);
  assert.equal((await store.material(changed)).duplicate, true);
  assert.equal((await store.snapshot()).materials.length, 1);
  const sameFileOtherNote = { ...changed, id: 'third', source: note.replace('0123456789abcdef01234567', '1123456789abcdef01234567') };
  assert.equal((await store.material(sameFileOtherNote)).duplicate, false);
  await store.saveTrip(plan('legacy-image', [{ materialId: 'first' }]));
  const file = join(dir, 'workspace.json');
  const db = JSON.parse(await readFile(file, 'utf8'));
  db.materials.push({ ...db.materials[0], id: 'older-duplicate', captureIds: ['older-duplicate'], imageUrl: changed.imageUrl });
  db.trips[0].links[0].materialId = 'older-duplicate';
  await writeFile(file, JSON.stringify(db));
  const visible = await store.snapshot();
  assert.equal(visible.materials.length, 2);
  assert.equal(visible.trips[0].links[0].materialId, 'first');
  assert.equal(JSON.parse(await readFile(file, 'utf8')).materials.length, 3);
}));
