import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';

const extension = 'chrome-extension://' + 'a'.repeat(32);
const port = Number(process.env.WORKSPACE_TEST_PORT || 0);

async function start(folder) {
  const server = createApp({ WORKSPACE_DIR: folder });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  return { base, close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())) };
}

test('真实 HTTP 验证工作台、配对码错误及过期、连接和同步，服务重启后保留资料', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'travel-151-'));
  let running;
  const now = Date.now;
  let offset = 0;
  t.mock.method(Date, 'now', () => now() + offset);
  try {
    running = await start(folder);
    const actualFetch = fetch;
    let token;
    function call(path, { method = 'GET', body, origin = running.base, auth = false } = {}) {
      return actualFetch(running.base + path, { method, headers: {
        Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(auth ? { Authorization: 'Bearer ' + token } : {}),
      }, ...(body ? { body: JSON.stringify(body) } : {}) });
    }
    async function code() {
      const response = await call('/api/workspace/pair', { method: 'POST', body: {} });
      assert.equal(response.status, 200);
      const { code: value } = await response.json();
      assert.match(value, /^[A-F0-9]{12}$/u);
      return value;
    }
    const pair = (value) => call('/api/workspace/pair', { method: 'POST', body: { code: value }, origin: extension });
    const page = await actualFetch(running.base);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /旅行工作台/u);
    const workspace = await call('/api/workspace');
    assert.equal(workspace.status, 200);
    assert.equal(workspace.headers.get('X-Travel-Workspace'), '1.5.2');
    assert.deepEqual(await workspace.json(), { materials: [], trips: [] });
    assert.equal((await pair('NOT-A-PAIR')).status, 403);
    const expired = await code();
    offset = 5 * 60_000 + 1;
    assert.equal((await pair(expired)).status, 403);
    const valid = await code();
    const accepted = await pair(valid);
    assert.equal(accepted.status, 200);
    ({ token } = await accepted.json());
    assert.match(token, /^[0-9a-f]{64}$/u);
    assert.equal((await pair(valid)).status, 403);
    const firstToken = token;
    const second = await pair(await code());
    assert.equal(second.status, 200);
    const { token: secondToken } = await second.json();
    assert.notEqual(firstToken, secondToken);
    const check = (origin, auth) => call('/api/workspace/connection', { origin, auth });
    assert.equal((await check(extension, false)).status, 403);
    const mismatchedToken = await check('chrome-extension://' + 'b'.repeat(32), true);
    assert.equal(mismatchedToken.status, 403);
    assert.equal((await mismatchedToken.json()).code, 'PAIRING_INVALID');
    assert.equal((await check('https://third-party.example', true)).status, 403);
    assert.deepEqual(await (await check(extension, true)).json(), { connected: true, version: '1.5.2' });
    token = secondToken;
    assert.equal((await check(extension, true)).status, 200);
    token = firstToken;
    const preflight = await actualFetch(running.base + '/api/workspace/connection', { method: 'OPTIONS', headers: {
      Origin: extension, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization',
    } });
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get('access-control-allow-methods'), /GET/u);
    const send = () => call('/api/materials', { origin: extension, auth: true, method: 'POST', body: { operationId: 'retry-same',
      material: { id: 'v151-material', type: 'post', text: '测试收藏', source: 'https://www.xiaohongshu.com/explore/1123456789abcdef01234567' } } });
    const wrote = await send();
    assert.equal(wrote.status, 200);
    assert.equal((await wrote.json()).duplicate, false);
    const trip = await call('/api/trips', { method: 'POST', body: { id: 'v151-trip', name: '测试计划',
      trip: { travelers: 3 }, data: {}, plans: [], screen: 0, links: [{ materialId: 'v151-material' }] } });
    assert.equal(trip.status, 200);
    const quote = { hotel: '测试酒店', room: '双人房', checkIn: '2027-01-02', checkOut: '2027-01-03',
      travelers: 2, rooms: 1, stayTotal: 650, currency: 'CNY', taxIncluded: true, at: 1 };
    const saveQuote = (id) => call('/api/materials', { origin: extension, auth: true, method: 'POST',
      body: { operationId: id, material: { id, type: 'hotel-quote', quote, source: 'https://hotels.example/room?account=private' } } });
    assert.equal((await saveQuote('quote-one')).status, 200);
    assert.equal((await (await saveQuote('quote-one')).json()).duplicate, true);
    assert.equal((await (await saveQuote('quote-two')).json()).duplicate, false);
    const hotel = { hotelId: '123', name: '测试酒店', text: '酒店位置', source: 'https://hotels.ctrip.com/hotels/123.html?private=1' };
    const sendHotel = () => call('/api/materials', { origin: extension, auth: true, method: 'POST',
      body: { operationId: 'test-hotel', material: { id: 'test-hotel', type: 'hotel-collection', text: hotel.text, hotel } } });
    assert.equal((await sendHotel()).status, 200);
    assert.equal((await (await sendHotel()).json()).duplicate, true);
    const manualHotel = await call('/api/materials', { method: 'POST', body: { id: 'manual-hotel', type: 'lodging-collection',
      text: '自己写的住宿', hotel: { name: '测试民宿', type: 'homestay', text: '自己写的住宿', stayDay: 2 } } });
    assert.equal(manualHotel.status, 200);
    const manualSpot = await call('/api/materials', { method: 'POST', body: {
      id: 'manual-spot', type: 'post', text: '自填景点', spotName: '自填公园',
    } });
    assert.equal(manualSpot.status, 200);
    const orderedRoute = ['第二海水浴场', '八大关', '天主教堂'];
    const routeUpdate = await call('/api/materials/v151-material', { method: 'PATCH',
      body: { routeSpots: [...orderedRoute, '八大关'] } });
    assert.equal(routeUpdate.status, 200);
    const calendar = () => call('/api/workspace/trip-nights', { origin: extension, auth: true });
    assert.equal((await call('/api/workspace/trip-nights', { origin: extension })).status, 403);
    assert.deepEqual(await (await calendar()).json(), { nights: [] });
    await running.close();
    const stopped = running;
    running = undefined;
    await assert.rejects(actualFetch(stopped.base + '/api/workspace'));
    running = await start(folder);
    token = secondToken;
    assert.equal((await check(extension, true)).status, 200);
    token = firstToken;
    const retried = await send();
    assert.equal((await retried.json()).duplicate, true);
    const saved = await (await call('/api/workspace')).json();
    assert.equal(saved.materials.length, 6);
    assert.equal(saved.materials.find((item) => item.id === 'manual-hotel').hotel.stayDay, 2);
    assert.equal(saved.materials.find((item) => item.id === 'manual-spot').spotName, '自填公园');
    assert.deepEqual(saved.materials.find((item) => item.id === 'v151-material').routeSpots, orderedRoute);
    assert.equal(saved.materials.find((item) => item.id === 'test-hotel').hotel.source, 'https://hotels.ctrip.com/hotels/123.html');
    const savedQuote = saved.materials.find((item) => item.id === 'quote-one');
    assert.deepEqual(savedQuote.quote, { ...quote, cancellation: '' });
    assert.equal(savedQuote.source, 'https://hotels.example/room');
    assert.equal(saved.trips[0].trip.travelers, 3);
    assert.equal(saved.trips[0].links[0].materialId, 'v151-material');
  } finally {
    if (running) await running.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('一次删除住宿卡片的多条收藏，只解除对应的旅行关联', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'travel-remove-lodging-'));
  const running = await start(folder);
  const call = (path, method = 'GET', body, origin = running.base) => fetch(running.base + path, {
    method, headers: { Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  try {
    const ids = ['hotel-name', 'hotel-room'];
    for (const id of ids) {
      const hotel = { name: '测试住宿', type: 'hotel', text: id };
      assert.equal((await call('/api/materials', 'POST', { id, text: id, type: 'lodging-collection', hotel })).status, 200);
    }
    assert.equal((await call('/api/materials', 'POST', { id: 'spot', type: 'post', text: '测试景点' })).status, 200);
    assert.equal((await call('/api/trips', 'POST', { id: 'linked-trip', name: '测试行程', trip: {}, data: {},
      plans: [], screen: 0, links: [...ids, 'spot'].map((materialId) => ({ materialId })) })).status, 200);
    assert.equal((await call('/api/materials', 'DELETE', { ids }, extension)).status, 403);
    assert.equal((await call('/api/materials', 'DELETE', { ids: [...ids, null] })).status, 400);
    const before = await (await call('/api/workspace')).json();
    assert.equal(before.materials.length, 3);
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.equal((await call('/api/materials', 'DELETE', { ids })).status, 200);
    }
    const after = await (await call('/api/workspace')).json();
    assert.deepEqual(after.materials.map((item) => item.id), ['spot']);
    assert.equal(after.trips[0].id, 'linked-trip');
    assert.deepEqual(after.trips[0].links.map((link) => link.materialId), ['spot']);
    assert.equal(after.trips[0].revision, before.trips[0].revision + 1);
  } finally {
    await running.close();
    await rm(folder, { recursive: true, force: true });
  }
});
