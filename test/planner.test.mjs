import { test } from 'node:test';
import assert from 'node:assert/strict';
import { examples, defaultTrip, emptyData, shoppingIdeas } from '../web/destinations.mjs';
import { chooseStrategies, dateAt, planTrip, pricePlan, replanTrip, timeMinutes } from '../web/planner.mjs';
import { stayStatus } from '../web/plan-presentation.mjs';

const trip = { ...defaultTrip(), destination: '临时目的地', start: '2026-12-05',
  departure: '18:00', budget: 2000, meals: 60, roundTrip: 80 };

test('未选住宿和空白日可生成不同草案，缺价和耗时不阻断展示', () => {
  const current = { ...trip, days: 3, meals: null, budget: null, experienceFocus: 'time', modes: ['transit'] };
  const next = dateAt(current.start, 1);
  const end = dateAt(current.start, 2);
  const activities = [
    { id: 'a', name: '景点甲', duration: 45, ticket: 27 },
    { id: 'b', name: '景点乙', duration: 45 },
    { id: 'c', name: '景点丙', duration: 45, source: 'https://example.test/place' },
  ];
  const inns = [{ id: 'x', name: '客栈甲', type: 'homestay', priceHint: '¥100', roomOptions: ['大床房'] },
    { id: 'y', name: '客栈乙', type: 'homestay', priceHint: '¥200' }];
  const clips = [{ placeId: 'a', required: true }, { placeId: 'b' }];
  const data = { ...emptyData(), activities, compareStrategies: true, orderedOutings: true, nightlyStayMode: true,
    hotelCandidates: inns, stayNights: { [current.start]: [], [next]: [] },
    outingDays: { [current.start]: ['a'], [next]: ['b'], [end]: [] } };
  const plans = planTrip(current, data, clips);
  const shown = chooseStrategies(plans, clips, current.experienceFocus);
  assert.deepEqual(shown.options.map(({ label }) => label), ['住宿备选', '住宿备选']);
  const shuffled = chooseStrategies(planTrip(current, { ...data, hotelCandidates: [...inns].reverse() }, clips).reverse(), clips, current.experienceFocus);
  assert.deepEqual(shuffled.options.map(({ label, plan }) => [label, plan.lodging.id]),
    shown.options.map(({ label, plan }) => [label, plan.lodging.id]));
  assert.equal(shown.priceAdvantagePending, true);
  assert.equal(shown.totalComparable, false);
  assert.notDeepEqual(shown.options[0].plan.stays.map(({ hotel }) => hotel.id), shown.options[1].plan.stays.map(({ hotel }) => hotel.id));
  for (const { plan } of shown.options) {
    assert.equal(plan.days[0].events[0].spot.id, 'a');
    assert.equal(plan.days[2].events[0].spot.id, 'c');
    assert.equal(plan.days[2].events[0].spot.systemSuggested, true);
    assert.equal(plan.minutes, null);
    assert.equal(plan.expenses.items.find((item) => item.category === 'lodging').amount, null);
    assert.equal(plan.expenses.items.find((item) => item.category === 'tickets').amount, 27);
    assert.ok(plan.stays.every((stay) => stayStatus(data, stay) === '系统建议 · 待确认'));
  }
  assert.deepEqual(data.stayNights, { [current.start]: [], [next]: [] });
  assert.equal(chooseStrategies(planTrip(current, { ...data, hotelCandidates: [inns[0]] }, clips), clips).options.length, 1);
  const fallback = planTrip(current, { ...data, outingDays: {}, stayNights: {}, hotelCandidates: [], lodgings: inns }, []);
  assert.equal(chooseStrategies(fallback, []).options.length, 2);
  assert.ok(fallback[0].days.some(({ events }) => events.some(({ spot }) => spot.systemSuggested)));
});

test('锁定住宿和房型无替换，报价按晚和人数过滤，修改费用保留路线', () => {
  const current = { ...trip, days: 3, travelers: 2, budget: null };
  const next = dateAt(current.start, 1);
  const end = dateAt(current.start, 2);
  const snapshot = { room: '双床房', checkIn: next, checkOut: end, travelers: 2, rooms: 1, currency: 'CNY', taxIncluded: true, stayTotal: 260 };
  const hotel = { id: 'x', name: '已选酒店', type: 'hotel', capacity: 2, roomOptions: ['双床房'] };
  const open = { id: 'y', name: '候选酒店', type: 'hotel', capacity: 2, snapshots: [{ ...snapshot, travelers: 1 }, snapshot] };
  const unavailable = { id: 'z', name: '无房酒店', type: 'hotel', availableRooms: 0 };
  const data = { ...emptyData(), compareStrategies: true, nightlyStayMode: true, hotelCandidates: [hotel, open, unavailable],
    stayNights: { [current.start]: [hotel.id] }, stayRooms: { [current.start]: { [hotel.id]: '双床房' } } };
  const plans = planTrip(current, data, []);
  for (const plan of plans) {
    assert.equal(plan.stays[0].hotel.id, hotel.id);
    assert.equal(plan.stays[0].hotel.chosenRoom, '双床房');
    assert.equal(plan.stays[0].hotel.systemSuggested, undefined);
    assert.ok(plan.stays.every(({ hotel: stay }) => stay.id !== unavailable.id));
  }
  const quoted = plans.find(({ stays }) => stays.some(({ hotel: stay }) => stay.id === open.id));
  assert.equal(quoted.expenses.items.find((item) => item.amount === 260).category, 'lodging');
  const expense = { id: 'meals', category: 'meals', name: '餐费估算', target: '', currency: 'CNY',
    amount: 39, unit: 'group', state: 'user' };
  const repriced = pricePlan(quoted, current, { ...data, expenses: [expense] });
  assert.equal(repriced.total - quoted.total, 39);
  assert.deepEqual(repriced.days, quoted.days);
  assert.deepEqual(repriced.stays, quoted.stays);
});

test('有各自适用的住宿报价时只标记有证据的价格优势，缺一方报价则保留中性', () => {
  const current = { ...trip, days: 2, budget: null };
  const quote = { checkIn: current.start, checkOut: dateAt(current.start, 1), room: '标准房',
    travelers: current.travelers, rooms: 1, taxIncluded: true, currency: 'CNY', at: 1760000000000 };
  const hotel = (id, stayTotal) => ({ id, name: id, type: 'hotel', capacity: 2, snapshots: stayTotal == null ? [] :
    [{ ...quote, stayTotal, url: 'https://example.test/hotels/' + id }] });
  const data = { ...emptyData(), compareStrategies: true, nightlyStayMode: true, hotelCandidates: [hotel('a', 360), hotel('b', 300)] };
  const result = chooseStrategies(planTrip(current, data, []), []);
  assert.deepEqual(result.options.map(({ plan, label }) => [plan.lodging.id, label]), [['b', '省钱优先'], ['a', '住宿备选']]);
  assert.match(result.options[0].recommendation, /住宿费用较低/u);
  assert.deepEqual(result.options.map(({ plan }) => plan.expenses.items.find(({ category }) => category === 'lodging').amount), [300, 360]);
  const partial = chooseStrategies(planTrip(current, { ...data, hotelCandidates: [hotel('b', 300), hotel('a', null)] }, []), []);
  assert.deepEqual(partial.options.map(({ label }) => label), ['住宿备选', '住宿备选']);
});

test('人数改变房间数以及全团按人计费', () => {
  const sample = examples.taizhou;
  const forPeople = (travelers) => planTrip({ ...trip, travelers }, sample, sample.clips).find((item) => item.lodging.id === 'stone-stay');
  const two = forPeople(2);
  const three = forPeople(3);
  assert.equal(two.rooms, 1);
  assert.equal(three.rooms, 2);
  assert.equal(two.budget.lodging, 320);
  assert.equal(three.budget.lodging, 640);
  assert.equal(three.budget.meals - two.budget.meals, 120);
  assert.equal(three.budget.roundTrip, 240);
  assert.ok(three.budget.transit > two.budget.transit);
});

test('杭州三人时，两种房间容量产生不同报价', () => {
  const sample = examples.hangzhou;
  const plans = planTrip({ ...trip, travelers: 3 }, sample, sample.clips);
  assert.equal(plans.find((item) => item.lodging.id === 'lake-stay').budget.lodging, 780);
  assert.equal(plans.find((item) => item.lodging.id === 'metro-stay').budget.lodging, 300);
});

test('预算区间跨上限，与已知费用超上限分别处理', () => {
  const sample = structuredClone(examples.taizhou);
  sample.lodgings[0].nightlyMax = 900;
  const find = (budget) => planTrip({ ...trip, budget }, sample, sample.clips).find((item) => item.lodging.id === 'stone-stay');
  assert.ok(find(800).issues.some((issue) => issue.includes('可能超预算')));
  assert.ok(find(200).violations.some((issue) => issue.includes('超过预算硬上限')));
});

test('模拟关闭只调整受影响日期，保留返程和两天总额', () => {
  const sample = examples.hangzhou;
  const original = planTrip(trip, sample, sample.clips)[0];
  const day = original.days[1];
  assert.ok(day.events.length);
  const closed = day.events[0].spot.id;
  const draft = replanTrip(trip, sample, sample.clips, original, closed);
  assert.deepEqual(draft.days[0], original.days[0]);
  assert.equal(draft.rooms, original.rooms);
  assert.equal(draft.budget.roundTrip, original.budget.roundTrip);
  assert.equal(draft.chosen.includes(closed), false);
  assert.ok(draft.days[1].terminalArrival <= timeMinutes(trip.departure) - 30);
  assert.equal(original.chosen.includes(closed), true);
});

test('没有台州或杭州示例数据也可以规划，未知费用和交通明确提示', () => {
  const data = { ...emptyData(),
    lodgings: [{ id: 'stay', name: '临时民宿', capacity: 2, type: 'homestay', nightly: 200 }],
    activities: [{ id: 'park', name: '社区公园', duration: 40, ticket: null, status: 'unknown' }],
  };
  const [result] = planTrip({ ...trip, travelers: 4 }, data, []);
  assert.deepEqual(result.chosen, ['park']);
  assert.equal(result.rooms, 2);
  assert.equal(result.minutes, null);
  assert.equal(result.budget.tickets, null);
  assert.ok(result.issues.some((issue) => issue.includes('返程地点')));
  assert.ok(result.issues.some((issue) => issue.includes('部分费用待核实')));
  assert.equal(shoppingIdeas(trip, result, [])[0].name, '轻便日用包');
});

test('打车费用按车辆数，容量不足的住宿被标为冲突', () => {
  const data = { ...emptyData(), terminal: { id: 'rail' },
    lodgings: [{ id: 'stay', name: '住处', capacity: 2, availableRooms: 2, type: 'hotel', nightly: 200 }],
    activities: [{ id: 'park', name: '公园', duration: 40, ticket: 0 }],
    routes: [
      { from: 'rail', to: 'park', mode: 'taxi', fare: 20, minutes: 15, symmetric: true },
      { from: 'park', to: 'stay', mode: 'taxi', fare: 20, minutes: 15, symmetric: true },
      { from: 'stay', to: 'rail', mode: 'taxi', fare: 20, minutes: 15, symmetric: true },
    ],
  };
  const [result] = planTrip({ ...trip, travelers: 5, modes: ['taxi'] }, data, []);
  assert.equal(result.budget.transit, 120);
  assert.ok(result.violations.some((value) => value.includes('可用房间数')));
});
