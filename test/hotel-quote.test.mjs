import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHotelText, normalizeHotelQuote, matchingHotelSnapshot } from '../web/hotel-quote.mjs';
import { planTrip } from '../web/planner.mjs';
import { defaultTrip, emptyData } from '../web/destinations.mjs';

test('识别含税总价，排除每晚起价', () => {
  assert.equal(parseHotelText('每晚 ¥499 起').stayTotal, '');
  assert.deepEqual(parseHotelText('2027-01-02 至 2027-01-03，2人，2间，含税总价 ¥1,098.50'),
    { checkIn: '2027-01-02', checkOut: '2027-01-03', travelers: '2', rooms: '2', stayTotal: '1098.50' });
});

test('多房按全团总价计入，换日期、人数或税费未知时不计价', () => {
  const trip = { ...defaultTrip(), start: '2027-01-02', travelers: 4, days: 2 };
  const snapshot = normalizeHotelQuote({ hotel: '测试酒店', room: '双人房', at: 1, checkIn: trip.start,
    checkOut: '2027-01-03', travelers: 4, rooms: 2, stayTotal: 900, currency: 'CNY', taxIncluded: true });
  const lodging = { id: 'hotel-test', name: '测试酒店', type: 'hotel', snapshot };
  const data = { ...emptyData(), lodgings: [lodging] };
  const [plan] = planTrip(trip, data, []);
  assert.equal(plan.budget.lodging, 900);
  assert.equal(plan.rooms, 2);
  assert.equal(planTrip({ ...trip, travelers: 3 }, data, [])[0].budget.lodging, null);
  assert.equal(planTrip({ ...trip, start: '2027-01-04' }, data, [])[0].budget.lodging, null);
  assert.equal(matchingHotelSnapshot({ ...lodging, snapshot: { ...snapshot, taxIncluded: false } }, trip, snapshot.checkOut), null);
});
