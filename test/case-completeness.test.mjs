import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCaseCompleteness } from '../web/case-completeness.mjs';
import { planTrip, pricePlan, chooseStrategies } from '../web/planner.mjs';
import { qingdaoDemo } from '../web/qingdao-demo.mjs';

test('检查报告区分无候选、待定候选和已选缺价，并从实际费用计算分类', () => {
  const { trip, data, sampleClips } = qingdaoDemo();
  data.stayNights[trip.start] = [];
  data.stayRooms = { '2026-12-20': { [data.hotelCandidates[1].id]: '标准大床房（地暖）' } };
  const plans = planTrip(trip, data, sampleClips).map((plan) => pricePlan(plan, trip, data));
  const comparison = chooseStrategies(plans, sampleClips, trip.experienceFocus);
  const report = checkCaseCompleteness(trip, data, comparison);
  assert.equal(report.nights[0].chosen, undefined);
  assert.equal(report.nights[0].candidates.length, 2);
  assert.equal(report.nights[0].candidates[0].hotel.nightly, 260);
  assert.equal(report.nights[0].candidates[0].quote, undefined);
  assert.equal(report.nights[1].chosen.room, '标准大床房（地暖）');
  assert.equal(report.selectedLodgingMissing, 1);
  assert.equal(report.quotesToVerify, 1);
  assert.equal(report.missing, comparison.options[0].plan.expenses.pending);
  assert.equal(report.categories.length, 5);
  assert.equal(report.categories.find(({ key }) => key === 'transit').rows.filter((item) => report.transit.has(item.key)).length,
    report.transit.size);
  const empty = checkCaseCompleteness(trip, { ...data, hotelCandidates: [] }, { options: [] });
  assert.deepEqual(empty.nights[0].candidates, []);
  assert.equal(empty.plan, undefined);
});

test('首晚系统估算仅绑定对应酒店与晚次，有比较资格的候选才计入报价核实', () => {
  const { trip, data, sampleClips } = qingdaoDemo();
  data.stayNights[trip.start] = [];
  data.flexibleNights = { [trip.start]: true };
  const hotel = data.hotelCandidates[1];
  data.stayRooms = { '2026-12-20': { [hotel.id]: '标准大床房（地暖）' } };
  const scan = () => {
    const plans = planTrip(trip, data, sampleClips).map((plan) => pricePlan(plan, trip, data));
    return checkCaseCompleteness(trip, data, chooseStrategies(plans, sampleClips, trip.experienceFocus), plans);
  };
  const report = scan();
  const first = report.nights[0].candidates.find((candidate) => candidate.hotel.id === hotel.id);
  const second = report.nights[1].chosen;
  assert.equal(first.fee.amount, 220);
  assert.equal(first.fee.state, 'system');
  assert.deepEqual(JSON.parse(first.fee.key).slice(1, 4), ['2026-12-19', '2026-12-20', hotel.id]);
  assert.equal(first.quote, undefined);
  assert.equal(second.fee.amount, null);
  assert.equal(second.fee.rooms, 1);
  assert.equal(report.selectedLodgingMissing, 1);
  assert.equal(report.quotesToVerify, 3);

  hotel.snapshot = { hotel: hotel.name, room: '标准大床房（地暖）', checkIn: '2026-12-20', checkOut: '2026-12-21',
    travelers: 1, rooms: 1, stayTotal: 230, currency: 'CNY', taxIncluded: true, at: 1796330000000 };
  assert.equal(scan().quotesToVerify, 3);
  Object.assign(hotel.snapshot, { breakfast: false, cancellation: '限时可取消', url: 'https://example.com/quote' });
  assert.equal(scan().quotesToVerify, 2);
});
