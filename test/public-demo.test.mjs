import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../demo/worker.mjs';
import { qingdaoDemoId } from '../web/qingdao-demo.mjs';
import { sectionsMatchEndpoints } from '../web/journey-coordinates.mjs';

const call = (path, options) => worker.fetch(new Request('https://shitu.example' + path, options), {
  ASSETS: { fetch: async () => new Response('demo assets') },
});

test('公开 Demo 每次提供独立预置案例，工作台、模型及写入接口不公开', async () => {
  const response = await call('/api/demo');
  assert.equal(response.status, 200);
  const { plan } = await response.json();
  assert.equal(plan.id, qingdaoDemoId);
  assert.equal(plan.screen, 2);
  assert.equal(plan.links.length, 0);
  assert.ok(plan.plans.length);
  const method = 'POST';
  for (const path of ['/api/demo', '/api/trips', '/api/workspace/pair', '/api/analyze', '/api/destination']) {
    assert.equal((await call(path, { method })).status, 404);
  }
  assert.equal((await call('/api/workspace')).status, 404);
  assert.equal((await call('/api/demo', { headers: { Origin: 'https://different.example' } })).status, 403);
  plan.trip.destination = '访客测试';
  assert.equal((await (await call('/api/demo')).json()).plan.trip.destination, '青岛');
});

test('公开地图核实点位并只返回已登记的实测道路，不伪造未核实端点', async () => {
  const points = [{ id: 'a', name: '青岛啤酒博物馆' }, { id: 'b', name: '青岛北站' }, { id: 'c', name: '开海' }];
  const routes = [{ key: 'road', from: 'a', to: 'b', mode: '打车' }, { key: 'unknown', from: 'b', to: 'c', mode: '打车' },
    { key: 'bus', from: 'a', to: 'b', mode: '公交' }];
  const response = await call('/api/journey-map', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ city: '青岛', points, routes }) });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(result.points.map(({ status }) => status), ['verified', 'verified', 'unverified']);
  assert.deepEqual(result.paths.map(({ key }) => key), ['road']);
  assert.ok(sectionsMatchEndpoints(result.paths[0].sections, result.points[0].coordinates, result.points[1].coordinates, 180));
  const oversize = await call('/api/journey-map', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: ' '.repeat(33000) });
  assert.equal(oversize.status, 413);
});
