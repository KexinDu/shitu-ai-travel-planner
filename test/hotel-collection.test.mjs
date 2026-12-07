import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectedHotels, mergeSelectedLodgings, normalizeHotelCollection, normalizeManualLodging } from '../web/hotel-collection.mjs';
import { filterLodgingCandidates, matchesCollectedNight, planTrip } from '../web/planner.mjs';
import { defaultTrip, emptyData } from '../web/destinations.mjs';

test('携程按 ID 归并片段并保留最近住宿意向，同名不同 ID 不合并', () => {
  const source = 'https://hotels.ctrip.com/hotels/123.html';
  const first = normalizeHotelCollection({ hotelId: '123', name: '测试酒店', text: '位置', source: source + '?private=1', address: '测试地址' });
  const second = normalizeHotelCollection({ hotelId: '123', name: '测试酒店', text: '价格', source, firstNight: '2027-01-02' });
  const other = normalizeHotelCollection({ hotelId: '321', name: '测试酒店', text: '位置', source: source.replace('123','321') });
  assert.equal(normalizeHotelCollection({ ...first, source: source.replace('ctrip.com','fake.example') }), null);
  const result = collectedHotels([{ hotel: first, created: 1 }, { hotel: second, created: 2 }, { hotel: other, created: 3 }]);
  assert.equal(result.length, 2);
  assert.equal(result[0].source, source);
  assert.equal(result[0].address, '测试地址');
  assert.equal(result[0].lastNight, '2027-01-02');
  assert.deepEqual(result[0].texts, ['位置', '价格']);
});

test('逐晚候选换店使用分别匹配的总价，不拆分整段报价，计入换店交通', () => {
  const trip = { ...defaultTrip(), start: '2027-01-02', travelers: 2, days: 3, modes: ['taxi'] };
  const snapshot = (checkIn, checkOut, stayTotal) => ({ checkIn, checkOut, stayTotal, currency: 'CNY', taxIncluded: true, travelers: 2, rooms: 1 });
  const a = { id: 'a', name: 'A', type: 'hotel', snapshots: [snapshot('2027-01-02', '2027-01-03', 400)] };
  const b = { id: 'b', name: 'B', type: 'hotel', snapshots: [snapshot('2027-01-03', '2027-01-04', 500)] };
  const data = { ...emptyData(), hotelCandidates: [a, b], stayNights: { '2027-01-02': ['a'], '2027-01-03': ['b'] },
    routes: [{ from: 'a', to: 'b', mode: 'taxi', minutes: 25, fare: 30 }] };
  const [plan] = planTrip(trip, data, []);
  assert.deepEqual(plan.stays.map(({ hotel }) => hotel.id), ['a', 'b']);
  assert.equal(plan.budget.lodging, 900);
  assert.equal(plan.budget.transit, 30);
  assert.equal(plan.minutes, 25);
  a.snapshots = [snapshot('2027-01-02', '2027-01-04', 800)];
  assert.equal(planTrip(trip, data, [])[0].budget.lodging, null);
  data.stayNights['2027-01-03'] = ['a'];
  assert.equal(planTrip(trip, data, [])[0].budget.lodging, 800);
});


test('住宿偏好先筛选逐晚收藏，空晚标为待定而且仍可安排景点', () => {
  const trip = { ...defaultTrip(), start: '2027-01-02', travelers: 2, days: 3, stay: 'homestay-only' };
  const hotel = { id: 'hotel', name: '酒店', type: 'hotel', nightly: 150, capacity: 2 };
  const inns = ['民宿甲', '民宿乙'].map((name, index) => ({ id: 'inn-' + index, name, type: 'homestay', nightly: 200, capacity: 2 }));
  const stayNights = { '2027-01-02': [hotel.id, ...inns.map(({ id }) => id)], '2027-01-03': [] };
  const data = { ...emptyData(), nightlyStayMode: true, hotelCandidates: [hotel, ...inns], stayNights,
    lodgings: [hotel], activities: [{ id: 'park', name: '公园', duration: 30 }] };
  const plans = planTrip(trip, data, []);
  assert.equal(plans.length, 1);
  assert.equal(plans[0].stays[0].hotel.id, inns[0].id);
  for (const plan of plans) {
    assert.equal(plan.stays[1].hotel.name, '住宿待定');
    assert.equal(plan.budget.lodging, null);
    assert.equal(plan.violations.length, 0);
    assert.ok(plan.chosen.includes('park'));
  }
  assert.equal(planTrip({ ...trip, stay: 'any' }, data, [])[0].stays[0].hotel.id, hotel.id);
  assert.ok(stayNights['2027-01-02'].includes(hotel.id));
  const [unassigned] = planTrip(trip, { ...data, hotelCandidates: [hotel] }, []);
  assert.deepEqual(unassigned.stays.map(({ hotel }) => hotel.name), ['住宿待定', '住宿待定']);
});


test('同一家酒店逐晚选择不同房型，各晚只使用对应房型的报价', () => {
  const trip = { ...defaultTrip(), start: '2027-01-02', travelers: 2, days: 3 };
  const quote = (room, checkIn, checkOut, stayTotal) => ({ room, checkIn, checkOut, stayTotal, currency: 'CNY', taxIncluded: true, travelers: 2, rooms: 1 });
  const hotel = { id: 'a', name: '测试酒店', type: 'hotel', roomOptions: ['大床房', '双床房'],
    snapshots: [quote('双床房', '2027-01-02', '2027-01-03', 200), quote('大床房', '2027-01-02', '2027-01-03', 340),
      quote('双床房', '2027-01-03', '2027-01-04', 410)] };
  const data = { ...emptyData(), nightlyStayMode: true, hotelCandidates: [hotel],
    stayNights: { '2027-01-02': ['a'], '2027-01-03': ['a'] },
    stayRooms: { '2027-01-02': { a: '大床房' }, '2027-01-03': { a: '双床房' } } };
  const [plan] = planTrip(trip, data, []);
  assert.deepEqual(plan.stays.map((stay) => stay.hotel.chosenRoom), ['大床房', '双床房']);
  assert.equal(plan.budget.lodging, 750);
  data.stayRooms['2027-01-03'].a = '大床房';
  assert.equal(planTrip(trip, data, [])[0].budget.lodging, null);
});


test('规划使用勾选关联的景点，未勾选时明确标记系统补充', () => {
  const trip = { ...defaultTrip(), start: '2027-01-02', days: 1 };
  const data = { ...emptyData(), onlySelectedCollections: true,
    activities: [{ id: 'park-a', name: '公园甲', duration: 30 }, { id: 'park-b', name: '公园乙', duration: 30 }] };
  const [chosen] = planTrip(trip, data, [{ placeId: 'park-b' }]);
  assert.deepEqual(chosen.chosen, ['park-b']);
  assert.equal(chosen.days[0].events[0].spot.systemSuggested, undefined);
  const [suggested] = planTrip(trip, data, []);
  assert.ok(suggested.days[0].events.length);
  assert.ok(suggested.days[0].events.every(({ spot }) => spot.systemSuggested));
});


test('每晚候选只来自首轮勾选，未勾选民宿不能因偏好而加入', () => {
  const trip = { ...defaultTrip(), start: '2027-01-02', travelers: 2, days: 2, stay: 'homestay-only' };
  const selectedHotel = { id: 'chosen', name: '已勾酒店', type: 'hotel' };
  const unselectedInn = { id: 'unselected', name: '未勾民宿', type: 'homestay', nightly: 180, capacity: 2 };
  const data = { ...emptyData(), nightlyStayMode: true, hotelCandidates: [selectedHotel], lodgings: [unselectedInn],
    stayNights: { '2027-01-02': [selectedHotel.id, unselectedInn.id] } };
  const [filtered] = planTrip(trip, data, []);
  assert.equal(filtered.stays[0].hotel.name, '住宿待定');
  const [allTypes] = planTrip({ ...trip, stay: 'any' }, data, []);
  assert.equal(allTypes.stays[0].hotel.id, selectedHotel.id);
});


test('按用户逐日点击顺序安排，只在没有勾选的日期补充景点', () => {
  const trip = { ...defaultTrip(), days: 2, start: '2027-01-02', rhythm: 'easy' };
  const activities = ['甲', '乙', '丙', '丁'].map((name, index) => ({ id: String(index), name, duration: 40 }));
  const [plan] = planTrip(trip, { ...emptyData(), activities, orderedOutings: true, nightlyStayMode: true,
    outingDays: { '2027-01-02': ['2', '0', '1'], '2027-01-03': [] } },
  [{ placeId: '0' }, { placeId: '1' }, { placeId: '2' }]);
  assert.deepEqual(plan.days[0].events.map(({ spot }) => spot.id), ['2', '0', '1']);
  assert.deepEqual(plan.days[1].events.map(({ spot }) => spot.id), ['3']);
  assert.equal(plan.days[1].events[0].spot.systemSuggested, true);
});


test('收藏日期只影响提示，住宿需逐晚手动选择，同一家可连住', () => {
  const trip = { ...defaultTrip(), start: '2026-12-19', days: 4 };
  const dated = { id: 'dated', name: '指定日期住宿', type: 'hotel', firstNight: '2026-12-19', lastNight: '2026-12-20' };
  const relative = { id: 'relative', name: '指定第三晚住宿', type: 'homestay', stayDay: 3 };
  const flexible = { id: 'flexible', name: '未指定日期住宿', type: 'hotel', stayIntents: [] };
  const data = { ...emptyData(), nightlyStayMode: true, hotelCandidates: [dated, relative, flexible] };
  assert.equal(matchesCollectedNight(dated, trip, '2026-12-19'), true);
  assert.equal(matchesCollectedNight(dated, trip, '2026-12-20'), false);
  assert.equal(matchesCollectedNight(relative, trip, '2026-12-21'), true);
  const [defaults] = planTrip(trip, data, []);
  assert.deepEqual(defaults.stays.map(({ hotel }) => hotel.id), Array(3).fill('stay-undecided'));
  assert.equal(defaults.stays[0].checkOut, '2026-12-20');
  data.stayNights = { '2026-12-19': ['dated'], '2026-12-20': ['dated'], '2026-12-21': ['relative'] };
  const [custom] = planTrip(trip, data, []);
  assert.deepEqual(custom.stays.map(({ hotel, checkIn, checkOut }) => [hotel.id, checkIn, checkOut]), [
    ['dated', '2026-12-19', '2026-12-21'],
    ['relative', '2026-12-21', '2026-12-22'],
  ]);
  data.stayNights['2026-12-20'] = ['flexible'];
  assert.equal(planTrip(trip, data, [])[0].stays[1].hotel.id, 'flexible');
});

test('逐晚候选读取已勾选的携程和手写住宿，旧候选只补充同 ID 资料', () => {
  const hotel = normalizeHotelCollection({ hotelId: '123', name: '测试酒店', text: '住宿',
    source: 'https://hotels.ctrip.com/hotels/123.html' });
  const inn = normalizeManualLodging({ name: '没有民宿字样的住处', type: 'homestay' });
  const linked = collectedHotels([{ hotel, created: 1 }, { hotel: inn, created: 2 }]);
  const stored = [{ id: 'ctrip-123', name: hotel.name, type: 'hotel', nightly: 220, roomOptions: ['标准大床房'] },
    { id: 'not-selected', name: '未勾选住宿', type: 'hotel' }];
  const candidateIds = (items) => items.map(({ id }) => id);
  assert.equal(mergeSelectedLodgings(linked, []).length, 2);
  const pool = mergeSelectedLodgings(linked, stored);
  assert.equal(pool[0].nightly, 220);
  assert.deepEqual(pool[0].roomOptions, ['标准大床房']);
  assert.deepEqual(candidateIds(filterLodgingCandidates(pool, 'any')), candidateIds(linked));
  assert.deepEqual(candidateIds(filterLodgingCandidates(pool, 'hotel-only')), [linked[0].id]);
  assert.deepEqual(candidateIds(filterLodgingCandidates(pool, 'homestay-only')), [linked[1].id]);
  assert.deepEqual(mergeSelectedLodgings([], stored), []);
});
