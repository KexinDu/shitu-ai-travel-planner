import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultTrip, emptyData, examples } from '../web/destinations.mjs';
import { expenseKey, normalizeExpenses, reassociateTicketExpense, ticketDateMismatches } from '../web/expenses.mjs';
import { chooseStrategies, planTrip, pricePlan } from '../web/planner.mjs';

const trip = { ...defaultTrip(), start: '2026-12-19', days: 3, travelers: 3 };
const fee = (fields = {}) => ({ id: 'fee', name: '补充费用', currency: 'CNY', category: 'lodging', unit: 'group',
  state: 'user', amount: 100, ...fields });

test('逐晚覆盖整段报价时保留原价记录，其他晚待补，不重复计算', () => {
  const snapshot = { room: '双床房', checkIn: '2026-12-19', checkOut: '2026-12-21', travelers: 3,
    rooms: 2, stayTotal: 600, currency: 'CNY', taxIncluded: true };
  const hotel = { id: 'sample-hotel', name: '测试酒店', capacity: 2, type: 'hotel', snapshot };
  const data = { ...emptyData(), lodgings: [hotel] };
  const [base] = planTrip(trip, data, []);
  assert.equal(base.total, 600);
  const record = fee({ target: expenseKey('lodging', '2026-12-19', '2026-12-20', hotel.id, snapshot.room), unit: 'roomNight' });
  const revised = pricePlan(base, trip, { ...data, expenses: normalizeExpenses([record]) });
  assert.equal(revised.total, 200);
  assert.equal(revised.budget.lodging, null);
  const rows = revised.expenses.items.filter(({ category }) => category === 'lodging');
  assert.deepEqual(rows.map(({ amount }) => amount), [200, null]);
  assert.equal(rows[0].packageOriginal.amount, 600);
  assert.equal(pricePlan(base, trip, { ...data, expenses: normalizeExpenses([{ ...record, deleted: true }]) }).total, 600);
});

test('整段手动补价覆盖原报价，部分金额和不同币种分别汇总', () => {
  const oneNight = { ...trip, days: 2 };
  const data = { ...emptyData(), lodgings: [{ id: 'hotel', name: '测试酒店', nightly: 150, capacity: 2, type: 'hotel' }] };
  const [plan] = planTrip(oneNight, data, []);
  const key = plan.expenses.items.find((item) => item.category === 'lodging').key;
  const expenses = normalizeExpenses([fee({ target: key, amount: 140, unit: 'roomNight' }),
    fee({ id: 'outbound', category: 'roundTrip', currency: 'USD', amount: 20, unit: 'person' })]);
  const updated = pricePlan(plan, oneNight, { ...data, expenses });
  assert.equal(updated.expenses.currencies.CNY.total, 280);
  assert.equal(updated.expenses.currencies.USD.total, 60);
  assert.ok(updated.expenses.pending > 0);
  assert.equal(updated.expenses.items.find((item) => item.category === 'lodging').original.amount, 300);
  assert.deepEqual(planTrip(trip, emptyData(), [])[0].expenses.currencies, {});
});

test('一笔全程餐饮修改可在两条候选中按同一规则重新计价', () => {
  const data = examples.taizhou;
  const plans = planTrip({ ...trip, days: 2, meals: 10 }, data, data.clips);
  const changed = { ...data, expenses: normalizeExpenses([fee({ target: 'trip-meals', category: 'meals', amount: 20, unit: 'personDay' })]) };
  for (const plan of plans) {
    const revised = pricePlan(plan, { ...trip, days: 2, meals: 10 }, changed);
    assert.equal(revised.total - plan.total, 60);
    assert.deepEqual(revised.days, plan.days);
  }
});

test('两种策略保留已锁定的酒店、房型和景点顺序，依据真实候选区分通勤', () => {
  const current = { ...trip, days: 2, arrival: '09:00', departure: '20:00', meals: 20 };
  const locked = { id: 'locked', name: '已确认酒店', type: 'hotel', capacity: 2, roomOptions: ['双床房'] };
  const backup = { id: 'backup', name: '备选旅馆', type: 'hotel', nightly: 10, capacity: 2 };
  const activities = [{ id: 'a', name: '甲', ticket: 20, duration: 40 }, { id: 'b', name: '乙', ticket: 5, duration: 40 }];
  const clips = [{ placeId: 'a', required: true }, { placeId: 'b' }];
  const routes = [['station', 'b'], ['b', 'a'], ['a', 'locked'], ['locked', 'station']].flatMap(([from, to]) =>
    [{ from, to, mode: 'transit', minutes: 40, fare: 2, source: '公交票价和时刻表' },
      { from, to, mode: 'taxi', minutes: 10, fare: 36, source: '平台行程估价' }]);
  const data = { ...emptyData(), activities, terminal: { id: 'station', name: '车站' }, routes, compareStrategies: true,
    orderedOutings: true, nightlyStayMode: true, hotelCandidates: [locked, backup],
    stayNights: { [trip.start]: [locked.id] }, stayRooms: { [trip.start]: { [locked.id]: '双床房' } },
    flexibleNights: { [trip.start]: true }, outingDays: { [trip.start]: ['b', 'a'] } };
  const plans = planTrip(current, data, clips);
  const result = chooseStrategies(plans, clips);
  assert.deepEqual(result.options.map(({ label }) => label), ['省钱优先', '体验优先']);
  assert.equal(result.totalComparable, false);
  assert.match(result.options[0].recommendation, /当地交通.*公交票价/u);
  assert.match(result.options[1].recommendation, /通勤少.*分钟/u);
  const unverifiedTime = plans.map((plan) => ({ ...plan, minutes: null }));
  assert.deepEqual(chooseStrategies(unverifiedTime, clips).options.map(({ label }) => label), ['省钱优先', '行程备选']);
  for (const { plan } of result.options) {
    assert.deepEqual(plan.days[0].events.map(({ spot }) => spot.id), ['b', 'a']);
    assert.equal(plan.stays[0].hotel.id, locked.id);
    assert.equal(plan.stays[0].hotel.chosenRoom, '双床房');
  }
  assert.ok(result.options[0].plan.minutes > result.options[1].plan.minutes);
  const foreign = normalizeExpenses([fee({ id: 'foreign', category: 'roundTrip', currency: 'USD', amount: 10 })]);
  const multiCurrency = chooseStrategies(plans.map((plan) => pricePlan(plan, current, { ...data, expenses: foreign })), clips);
  assert.equal(multiCurrency.options.length, 2);
  assert.equal(multiCurrency.totalComparable, false);
  assert.ok(multiCurrency.options.every(({ plan }) => plan.expenses.currencies.USD.total === 10));
  assert.equal(chooseStrategies(planTrip({ ...current, modes: ['transit'] }, data, clips), clips).options.length, 1);
  const conflict = planTrip(current, { ...data, activities: activities.map((spot) => spot.id === 'a' ? { ...spot, status: 'closed' } : spot) }, clips);
  assert.ok(conflict.every(({ violations }) => violations.some((v) => v.includes('必去景点'))));
});

test('费用改期逐笔确认，保留零元、原日期、记录 ID 和历史，并阻止冲突覆盖', () => {
  const [from, to, placeId] = ['2026-12-21', '2026-12-20', 'museum'];
  const original = fee({ id: 'original', category: 'tickets', name: from + ' · 门票', amount: 0, source: '人工记录',
    target: expenseKey('tickets', from, placeId), updatedAt: 1, history: [] });
  const target = fee({ id: 'occupied', category: 'tickets', name: to + ' · 门票', amount: 60, source: '售票页面',
    target: expenseKey('tickets', to, placeId), updatedAt: 2, history: [] });
  const plans = [{ days: [{ date: to, events: [{ spot: { id: placeId, name: '博物馆' } }] }] }];
  const records = normalizeExpenses([original, target]);
  const [reviewed] = ticketDateMismatches(records, plans);
  assert.equal(reviewed.conflict.id, target.id);
  assert.throws(() => reassociateTicketExpense(records, plans, reviewed), /先选择/u);
  assert.throws(() => reassociateTicketExpense(records.map((e) => ({ ...e, updatedAt: 3 })), plans, reviewed, true), /已变化/u);
  const saved = normalizeExpenses(reassociateTicketExpense(records, plans, reviewed, true, 123));
  assert.deepEqual(saved.map(({ id, deleted, amount }) => [id, deleted, amount]), [['original', false, 0], ['occupied', true, 60]]);
  assert.equal(saved[0].target, target.target);
  assert.equal(saved[0].originalTarget, original.target);
  assert.equal(saved[0].history[0].target, original.target);
  assert.equal(saved[0].history[0].reassociatedAt, 123);
  assert.equal(saved[1].history[0].supersededBy, original.id);
  assert.equal(ticketDateMismatches(saved, plans).length, 0);
  const repeated = [{ days: [...plans[0].days, { ...plans[0].days[0], date: '2026-12-19' }] }];
  assert.equal(ticketDateMismatches([original], repeated).length, 0);
});
