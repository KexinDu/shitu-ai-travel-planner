import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { emptyData, defaultTrip } from '../web/destinations.mjs';
import { discoverPlaces } from '../web/venue-search.mjs';
import { planTrip } from '../web/planner.mjs';
import { tripPartnerQuotes } from '../hotel-provider.mjs';
import { createApp } from '../server.mjs';

const trip = { ...defaultTrip(), destination: '青岛', start: '2026-12-05', travelers: 3 };
const criteria = { checkIn: trip.start, checkOut: '2026-12-06', travelers: 3 };
const config = { TRIP_AID: '100', TRIP_SID: '200', TRIP_USER_KEY: 'test-key', TRIP_ICODE: 'fixture',
  TRIP_HOTEL_IDS: '{"qingdao-shangrila":321}' };
const room = (capacity, total) => ({ RoomInfo: { MaxOccupancy: capacity, RoomName: '家庭房' },
  RoomRates: { Currency: 'CNY', TotalPrice: total, TotalTaxFee: 70 }, BookURL: 'https://www.trip.com/hotels/' });

test('不填候选即可用青岛真实地点生成草案，未知房型和报价保持待核实', async () => {
  const data = await discoverPlaces('', trip, emptyData());
  assert.equal(data.activities[0].name, '八大关风景区');
  assert.ok(data.activities[1].photo.source.includes('commons.wikimedia.org'));
  assert.ok(data.lodgings[0].source.includes('shangri-la.com'));
  const [plan] = planTrip(trip, data, []);
  assert.equal(plan.rooms, null);
  assert.equal(plan.budget.lodging, null);
  assert.ok(plan.chosen.length);
});

test('无目的地数据或服务故障时仍能生成可核实草案', async () => {
  const custom = { ...trip, destination: '无内置资料的目的地' };
  const data = await discoverPlaces('https://api.example', custom, emptyData(), async () => { throw new Error('network'); });
  assert.ok(data.discovery.some((issue) => issue.includes('暂不可用')));
  const [plan] = planTrip(custom, data, []);
  assert.equal(plan.lodging.pending, true);
  assert.equal(plan.days.length, 2);
});

test('携程请求按正式参数签名，排除容纳不下全团的单间', async () => {
  const data = await discoverPlaces('', trip, emptyData());
  const quote = await tripPartnerQuotes(config, criteria, data.lodgings, async (url, settings) => {
    assert.equal(url.hostname, 'openservice.ctrip.com');
    const uuid = url.searchParams.get('uuid');
    const expected = createHash('sha256').update('aid=100&sid=200&userkey=test-key&icode=fixture&uuid=' + uuid).digest('hex');
    assert.equal(url.searchParams.get('token'), expected);
    const payload = JSON.parse(settings.body);
    assert.equal(payload.Adults, 3);
    assert.equal(payload.CheckOuttime, '2026-12-06');
    assert.deepEqual(payload.HotelIDs, [321]);
    return Response.json({ ResponseStatus: { Ack: 'Success' }, DataResponse: { Hotel: [
      { HotelID: 321, Hotel_Availability: 'Available', SubRoom: [room(2, 350), room(3, 520)] },
    ] } });
  });
  assert.equal(quote.quotes[0].stayTotal, 520);
  assert.equal(quote.quotes[0].tax, 70);
  data.lodgings[0].quote = quote.quotes[0];
  data.lodgings[0].capacity = 3;
  const choose = (value) => planTrip(value, data, []).find((plan) => plan.lodging.id === 'qingdao-shangrila');
  assert.equal(choose(trip).budget.lodging, 520);
  assert.equal(choose({ ...trip, travelers: 4 }).budget.lodging, null);
});

test('通用目的地接口使用高德筛选真实候选且不自行填入价格', async () => {
  const server = createApp({ AMAP_KEY: 'fixture' }, async (url) => {
    assert.equal(url.searchParams.get('region'), '苏州');
    const lodging = url.searchParams.get('types') === '100000';
    return Response.json({ status: '1', pois: [{ id: lodging ? 'hotel' : 'park', name: lodging ? '一家酒店' : '一个园林', location: '120,31' }] });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/destination', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...criteria, destination: '苏州', needs: { activities: true, lodging: true } }) });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.activities[0].name, '一个园林');
    assert.equal(result.lodgings[0].nightly, null);
    assert.ok(result.issues.some((issue) => issue.includes('合作凭证未配置')));
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
