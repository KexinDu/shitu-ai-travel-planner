import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentHomePlan, destinationPhoto } from '../web/home.mjs';
import { journalFilename, journalSnapshot, printJournal } from '../web/journal.mjs';
import { qingdaoDemo } from '../web/qingdao-demo.mjs';
import { pricePlan } from '../web/planner.mjs';
import { curatedCase, datedTicketReminder, spotOrigin, stayStatus } from '../web/plan-presentation.mjs';

test('首页排除演示作为当前计划，保留真实计划的日期与状态', () => {
  const demo = { data: { demo: true }, updated: 55 };
  assert.equal(currentHomePlan([demo]), null);
  const finished = { data: {}, updated: 50, selected: {}, trip: { start: '2026-12-19', days: 3 } };
  const draft = { data: {}, updated: 40, screen: 1, trip: {}, conditionDraft: { start: '2026-12-20', days: '2' } };
  assert.deepEqual(currentHomePlan([demo, finished, draft]), {
    plan: draft, dates: '2026-12-20 至 2026-12-21', days: 2, state: '进行中',
  });
  assert.equal(currentHomePlan([demo, finished]).state, '已选方案');
});

test('精选案例须同时匹配 ID 和标识，规划来源仅依照明确记录', () => {
  const { id, data } = qingdaoDemo();
  assert.equal(curatedCase(id, data).title, '青岛 · 精选行程案例');
  assert.equal(curatedCase(id, { demo: true }), null);
  assert.equal(curatedCase('another-demo', data), null);
  const date = '2026-12-19';
  const spot = { id: data.outingDays[date][0] };
  assert.equal(spotOrigin(data, date, spot), '用户选择');
  assert.equal(spotOrigin(data, '2026-12-18', { ...spot, automatic: true }), '来源待确认');
  assert.equal(spotOrigin(data, '2026-12-18', { ...spot, systemSuggested: true }), '系统推荐');
  assert.equal(spotOrigin({}, date, { ...spot, source: 'https://example.com/' }), '其他已有来源');
  const stay = { hotel: data.hotelCandidates[0], checkIn: date, checkOut: '2026-12-20' };
  assert.equal(stayStatus(data, stay), '用户已选定');
  assert.equal(stayStatus({ hotelCandidates: data.hotelCandidates }, stay), '候选住宿');
  assert.equal(stayStatus({}, { ...stay, hotel: { ...stay.hotel, quote: {} } }), '住宿状态待确认');
  assert.match(datedTicketReminder({ state: 'verified', checkedAt: '2026-12-04', category: 'tickets' }), /重新确认/u);
});

test('首页照片跟随当前真实目的地，未知目的地使用品牌占位', () => {
  const demo = { data: { demo: true }, updated: 60, trip: { destination: '青岛' } };
  const beijing = { updated: 40, trip: { destination: '北京市 · 东城' } };
  const other = { updated: 30, trip: { destination: '北京路' } };
  const photo = destinationPhoto(currentHomePlan([demo, other, beijing]).plan.trip.destination);
  assert.equal(photo.city, '北京');
  assert.match(photo.local, /beijing/u);
  assert.match(photo.source, /Forbidden_City,_as_viewed_from_Jingshan/u);
  assert.equal(photo.credit, 'Picrazy2');
  assert.equal(destinationPhoto('山东省青岛市').city, '青岛');
  assert.equal(destinationPhoto('台州 · 温岭石塘').subject, '温岭石塘');
  assert.equal(destinationPhoto('浙江省杭州市').credit, '钉钉');
  assert.equal(destinationPhoto('Beijing, China'), photo);
  assert.equal(destinationPhoto(other.trip.destination), null);
  assert.equal(destinationPhoto(), null);
});

test('导出保留确认顺序、逐段住宿、币种和费用来源，不把待补充转换成零', () => {
  const { trip, data, plans } = qingdaoDemo();
  const original = plans.find(({ variant }) => variant === 'savings');
  const initial = journalSnapshot(trip, pricePlan(original, trip, data));
  const expense = { id: 'journal-test-fee', target: 'trip-meals', category: 'meals', currency: 'USD',
    name: '已核实餐饮', amount: 50, state: 'verified', unit: 'group', source: '验收收据', checkedAt: '2026-12-04' };
  const repriced = journalSnapshot(trip, pricePlan(original, trip, { ...data, expenses: [expense] }));
  assert.equal(repriced.dates, '2026-12-19 至 2026-12-21');
  assert.deepEqual(repriced.days[1].events.map(({ spot }) => spot.name), initial.days[1].events.map(({ spot }) => spot.name));
  assert.deepEqual(repriced.stays.map(({ checkIn, checkOut }) => [checkIn, checkOut]),
    [['2026-12-19', '2026-12-20'], ['2026-12-20', '2026-12-21']]);
  assert.equal(repriced.currencies.CNY.total, initial.currencies.CNY.total);
  assert.equal(repriced.currencies.USD.total, 50);
  assert.equal(repriced.pending, initial.pending - 1);
  const fee = repriced.fees.find(({ label }) => label === '餐饮').items[0];
  assert.equal(fee.source, '验收收据');
  assert.equal(fee.checkedAt, '2026-12-04');
  assert.equal(fee.state, 'verified');
  assert.ok(repriced.fees.some(({ items }) => items.some(({ amount, state }) => amount === null && state === 'missing')));
});

test('导出兼容缺少分晚字段的旧计划，并生成可用于保存的标题', () => {
  const trip = { destination: '青岛/老城?', start: '2026-12-19', travelers: 1, days: 3 };
  const legacy = journalSnapshot(trip, { lodging: { id: 'hotel', name: '住宿' } });
  assert.equal(legacy.stays[0].checkOut, '2026-12-21');
  assert.equal(legacy.dates, '2026-12-19 至 2026-12-21');
  assert.equal(Object.keys(legacy.currencies).length, 0);
  assert.equal(journalFilename(trip), '拾途 - 青岛 老城 - 2026-12-19 - 旅行手册');
});

test('导出预览使用手册名称，退出或打开失败后恢复按钮和页面标题', async () => {
  let afterPrint;
  const trigger = {};
  const status = {};
  const trip = { destination: '青岛', start: '2026-12-19' };
  globalThis.document = { title: '原页面' };
  globalThis.window = {
    addEventListener(_name, callback) { afterPrint = callback; },
    removeEventListener() { afterPrint = null; },
    print() { assert.equal(document.title, journalFilename(trip)); afterPrint(); },
  };
  try {
    const journal = { querySelectorAll: () => [] };
    await printJournal(journal, trip, trigger, status);
    assert.equal(document.title, '原页面');
    assert.equal(trigger.disabled, false);
    assert.match(status.textContent, /已关闭打印预览/u);
    window.print = () => { throw new Error('打印服务不可用'); };
    await printJournal(journal, trip, trigger, status);
    assert.equal(document.title, '原页面');
    assert.equal(trigger.disabled, false);
    assert.match(status.textContent, /无法打开打印预览/u);
  } finally {
    delete globalThis.document;
    delete globalThis.window;
  }
});
