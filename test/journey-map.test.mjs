import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server.mjs';
import { openJourneyMap } from '../open-journey-map.mjs';
import { journeyMap } from '../map-provider.mjs';
import { bindMapPaths, compareDay, dayTraversal, mapCoverage } from '../web/journey-route.mjs';
import { leafletCoordinates, sectionsMatchEndpoints } from '../web/journey-coordinates.mjs';
import { journeyPhoto } from '../web/journey-photos.mjs';
import { pointRequest } from '../web/journey-map.mjs';
import { placeRecords, reviewedPlace } from '../place-verification.mjs';

test('重复到访按当天站次读取对应路段，相邻同站不消耗后续路段', () => {
  const events = ['A', 'B', 'A', 'A', 'B'].map((id) => ({ spot: { id } }));
  const legs = [['hotel', 'A'], ['A', 'B'], ['B', 'A'], ['A', 'B'], ['B', 'A']]
    .map(([from, to], index) => ({ from, to, minutes: index + 1 }));
  const { arrivals, closing } = dayTraversal({ events, legs });
  assert.deepEqual(arrivals.map((leg) => leg?.minutes ?? null), [1, 2, 3, null, 4]);
  assert.equal(closing.minutes, 5);
});

test('双方案同序景点共享站次，重复到访及逐晚酒店独立标记', () => {
  const date = '2026-12-19';
  const checkout = '2026-12-21';
  const option = (label, names, hotelName) => {
    const hotel = { id: hotelName, name: hotelName };
    const events = names.map((name) => ({ spot: { id: name, name } }));
    return { label, plan: { days: [{ date, events, legs: [] }, { date: '2026-12-20', events: [], legs: [] },
      { date: checkout, events: [], legs: [] }], stays: [{ checkIn: date, checkOut: checkout, hotel }] } };
  };
  const options = [option('省钱优先', ['太清宫', '太清宫'], '青岛甲酒店'),
    option('体验优先', ['太清宫', '青山渔村'], '青岛乙酒店')];
  const model = compareDay(options, date, null, () => undefined);
  assert.deepEqual(model.points.map(({ kind, options }) => [kind, options]),
    [['stop', [0, 1]], ['stop', [0]], ['stay', [0]], ['stop', [1]], ['stay', [1]]]);
  assert.equal(model.sequences[0].stops[0].id, model.sequences[1].stops[0].id);
  assert.notEqual(model.sequences[0].stops[0].id, model.sequences[0].stops[1].id);
  assert.deepEqual(model.sequences[0].stops.map(({ number }) => number), ['01', '02']);
  assert.equal(pointRequest(model.points[2]).knownCity, '青岛');
  assert.equal(model.points[2].number, '');
  assert.equal(compareDay(options, '2026-12-20', null, () => undefined).points.length, 2);
  assert.equal(compareDay(options, checkout, null, () => undefined).points.length, 0);
  assert.deepEqual(mapCoverage(model, [{ id: model.points[0].id, status: 'verified' }], []).stops, [1, 3]);
  assert.ok(journeyPhoto('青岛', { name: '太清宫' })?.license);
  assert.equal(journeyPhoto('北京', { name: '太清宫' }), null);
});

test('崂山太清宫精确匹配，村口牌坊和驿站不能替代村落及山口', async () => {
  const points = [
    { id: '1', name: '太清宫' }, { id: '2', name: '青山渔村' }, { id: '3', name: '垭口' },
    { id: 'hotel', name: '维也纳国际酒店（青岛西海岸隐珠地铁站店）', address: '山东青岛黄岛区金晖路167号1栋' },
    { id: 'wrong', name: '青岛安缦仕酒店', address: '其他路199号' }, { id: 'unknown', name: '开海' },
  ];
  const result = await openJourneyMap({ city: '青岛', points, routes: [] }, () => assert.fail('点位不需要算路'));
  assert.deepEqual(result.points.map(({ status }) => status),
    ['verified', 'unverified', 'unverified', 'unverified', 'unverified', 'unverified']);
  assert.deepEqual(result.points[0].coordinates, [120.67167, 36.14026]);
  assert.match(result.points[3].reason, /入口坐标待核实/u);
});

test('地点库完整保留坐标系与证据，只有六处已核实 WGS84 地点可用于开放地图', async () => {
  const verified = placeRecords.filter(({ verificationStatus }) => verificationStatus === 'verified');
  const references = placeRecords.filter(({ verificationStatus }) => verificationStatus === 'reference');
  assert.equal(verified.length, 6);
  assert.equal(references.length, 15);
  assert.ok(references.every(({ coordinateSystem, source }) => coordinateSystem === 'GCJ-02' && source));
  assert.notEqual(references.find(({ name }) => name === '青山村').id, references.find(({ name }) => name === '青山渔村牌坊').id);
  assert.notEqual(references.find(({ name }) => name === '花石楼').id, verified.find(({ name }) => name === '八大关').id);
  const pending = ['青山村', '青山渔村牌坊', '青山渔村', '崂山垭口', '劈柴院锅贴', '开海', '开海·石老人店', '青岛安缦仕酒店'];
  const points = [...verified.map(({ name }) => name), ...pending].map((name, id) => ({ id, name }));
  const result = await openJourneyMap({ city: '山东省青岛市', points, routes: [
    { key: 'unverified-endpoint', from: 0, to: 6, mode: '步行' },
  ] }, () => assert.fail('参考坐标不能作为算路端点'));
  assert.deepEqual(result.points.slice(0, 6).map(({ coordinates }) => coordinates), [
    [120.67167, 36.14026], [120.34583, 36.05343], [120.34523, 36.04994],
    [120.36114, 36.05028], [120.34198, 36.07897], [120.369344, 36.169314],
  ]);
  assert.ok(result.points.slice(6).every(({ status, reason, coordinates }) => status === 'unverified' && reason && !coordinates));
  assert.equal(result.paths.length, 0);
  assert.ok(reviewedPlace('青岛', { name: '八大关景区' }).place);
  assert.ok(reviewedPlace('青岛', { name: '八大关', address: '青岛市黄岛区八大关景区' }).reason);
  assert.ok(reviewedPlace('青岛', { name: '青岛北站', address: '青岛市李沧区青岛北站地铁站' }).reason);
  assert.ok(reviewedPlace('青岛', { name: '太清宫', kind: 'stay' }).reason);
  assert.equal(reviewedPlace('北京', { name: '太清宫' }), null);
});

test('地图接口排除跨城和模糊首条，只返回真实上游提供的独立路段', async (t) => {
  const queries = [];
  const fake = async (url) => {
    queries.push(url);
    if (url.pathname.endsWith('place/text')) {
      const name = url.searchParams.get('keywords');
      const candidate = { id: name, name, location: name === '测试景点甲' ? '120.38,36.07' : '120.39,36.08',
        cityname: '青岛市', adname: '崂山区', address: '王哥庄街道', typecode: '110201' };
      return Response.json({ status: '1', pois: [{ ...candidate, name: '同名的错误结果' },
        ...(name === '模糊餐馆' ? [] : [candidate])] });
    }
    assert.equal(url.pathname, '/v5/direction/walking');
    assert.equal(url.searchParams.get('show_fields'), 'polyline');
    return Response.json({ status: '1', route: { paths: [{ steps: [
      { polyline: '120.38,36.07;120.381,36.072' }, {}, { polyline: '120.386,36.076;120.39,36.08' },
    ] }] } });
  };
  const server = createApp({ AMAP_KEY: 'mock-key' }, fake);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/journey-map', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      city: '青岛', points: [
        { id: '1', name: '测试景点甲' }, { id: '2', name: '测试景点乙' }, { id: '3', name: '模糊餐馆' },
        { id: '4', name: '北京酒店', knownCity: '北京' },
      ], routes: [
        { key: 'A', from: '1', to: '2', mode: '步行' },
        { key: 'B', from: '1', to: '3', mode: '步行' },
        { key: 'C', from: '4', to: '1', mode: '步行' },
      ],
    }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.points.map(({ status }) => status), ['verified', 'verified', 'unverified', 'other-city']);
  assert.deepEqual(result.paths, [
    { key: 'A', from: '1', to: '2', crs: 'GCJ-02', sections: [[[120.38, 36.07], [120.381, 36.072]], [[120.386, 36.076], [120.39, 36.08]]] },
    { key: 'B', from: '1', to: '3', crs: 'GCJ-02', sections: [] }, { key: 'C', from: '4', to: '1', crs: 'GCJ-02', sections: [] },
  ]);
  assert.equal(queries.length, 4);
});

test('高德搜索不能将待核实地点升级，也不能用同名异地结果替换登记地点', async () => {
  const queries = [];
  const query = async (_path, { keywords }) => {
    queries.push(keywords);
    return { pois: [{ id: 'amap-place', name: keywords, location: '120.68,36.12',
      cityname: '青岛市', adname: '崂山区', address: '崂山景区', typecode: '110201' }] };
  };
  const points = ['开海', '青山渔村', '垭口', '青岛安缦仕酒店', '太清宫'].map((name, index) => ({ id: String(index), name }));
  const result = await journeyMap({ city: '青岛', points, routes: [] }, { AMAP_KEY: 'test' }, query);
  assert.deepEqual(queries, ['太清宫']);
  assert.ok(result.points.every(({ status, coordinates }) => status === 'unverified' && !coordinates));
  assert.match(result.points.at(-1).reason, /记录|地点资料/u);
});

test('开放地图使用有出处的坐标，公交留空，驾车读取 OSRM 实际折线字段', async () => {
  const calls = [];
  const line = [[120.34198, 36.07897], [120.352, 36.11], [120.369344, 36.169314]];
  const response = await openJourneyMap({
    city: '青岛', points: [{ id: 'museum', name: '青岛啤酒博物馆' }, { id: 'station', name: '青岛北站' },
      { id: 'unknown', name: '开海' }, { id: 'other', name: '青岛北站', knownCity: '北京' }],
    routes: [{ key: 'taxi', from: 'museum', to: 'station', mode: '打车' },
      { key: 'bus', from: 'museum', to: 'station', mode: '公交' },
      { key: 'unknown', from: 'unknown', to: 'museum', mode: '步行' }],
  }, async (url) => {
    calls.push(url);
    return Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: line } }] });
  });
  assert.equal(response.provider, 'osm');
  assert.deepEqual(response.points.map(({ status }) => status), ['verified', 'verified', 'unverified', 'other-city']);
  assert.match(response.points[0].source, /openstreetmap\.org\/way\//u);
  assert.deepEqual(response.paths, [{ key: 'taxi', from: 'museum', to: 'station', crs: 'WGS84', sections: [line] }]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].pathname, /^\/routed-car\/route\//u);
});

test('Leaflet 只接收 WGS84 并且仅交换轴顺序，旧道路与反向道路不匹配', () => {
  const a = [120.34198, 36.07897], b = [120.37167, 36.16917];
  assert.deepEqual(leafletCoordinates(a, 'WGS84'), [36.07897, 120.34198]);
  assert.throws(() => leafletCoordinates(a, 'GCJ-02'), /WGS84/u);
  assert.throws(() => leafletCoordinates([36.07897, 120.34198], 'WGS84'), /WGS84/u);
  assert.equal(sectionsMatchEndpoints([[a, b]], a, b, 180), true);
  assert.equal(sectionsMatchEndpoints([[b, a]], a, b, 180), false);
  const routes = [{ key: 'day-1', from: 'station-1', to: 'station-2' }];
  const resolved = { paths: [{ key: 'day-1', from: 'station-1', to: 'station-2', crs: 'WGS84', sections: [[a, b]] }] };
  const points = routes.flatMap(({ from, to }) => [from, to]).map((id) => ({ id, status: 'verified' }));
  assert.equal(bindMapPaths(routes, resolved, 'WGS84', points).length, 1);
  assert.deepEqual(bindMapPaths([{ ...routes[0], to: 'station-3' }], resolved, 'WGS84', points), []);
  assert.deepEqual(bindMapPaths(routes, resolved, 'WGS84', points.slice(0, 1)), []);
});

test('已登记的青岛攻略照片使用可读取本地 JPEG，并保留各照片署名和许可', async () => {
  for (const name of ['太清宫', '第二海水浴场', '青岛啤酒博物馆', '第三海水浴场', '青岛北站', '八大关']) {
    const photo = journeyPhoto('青岛', { name });
    assert.ok(photo.credit && photo.source && photo.license);
    const contents = await readFile(new URL('../web/' + photo.src.slice(2), import.meta.url));
    assert.equal(contents.readUInt16BE(0), 0xffd8);
    assert.equal(contents.readUInt16BE(contents.length - 2), 0xffd9);
  }
});
