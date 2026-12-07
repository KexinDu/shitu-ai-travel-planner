import { qingdaoDemoId } from './qingdao-demo.mjs';

const curatedCases = {
  [qingdaoDemoId]: {
    title: '青岛 · 精选行程案例',
    subtitle: '精选行程案例',
    english: 'QINGDAO CURATED TRAVEL CASE',
    label: '预置规划案例',
    feature: '预算比较演示',
    description: '本案例基于人工筛选的景点、住宿及路线规划，用于展示拾途的费用管理与旅行方案比较能力。部分费用为演示估算，实际价格及预订状态以核实结果为准。',
  },
};

export function curatedCase(id, data) {
  return id === qingdaoDemoId && data?.qingdaoDemo === true ? curatedCases[id] : null;
}

export function planStatus(plan) {
  return plan.selected ? '已选方案' : plan.screen ? '进行中' : '草稿';
}

export function spotOrigin(data, date, spot) {
  if (Array.isArray(data?.outingDays?.[date]) && data.outingDays[date].includes(spot.id)) return '用户选择';
  if (spot.systemSuggested === true) return '系统推荐';
  return spot.source ? '其他已有来源' : '来源待确认';
}

export function stayStatus(data, { hotel, checkIn, checkOut }) {
  if (hotel.pending) return '住宿待定';
  if (hotel.systemSuggested === true) return '系统建议 · 待确认';
  const nights = Number.isFinite(Date.parse(checkIn)) ? (Date.parse(checkOut) - Date.parse(checkIn)) / 86400000 : 0;
  const choices = Object.entries(data?.stayNights || {}).filter(([date]) => date >= checkIn && date < checkOut)
    .map(([, ids]) => ids);
  const explicit = choices.filter((ids) => ids?.length === 1 && ids[0] === hotel.id).length;
  if (explicit) return explicit === nights ? '用户已选定' : '部分晚次由用户选定';
  if (choices.some((ids) => ids?.includes(hotel.id)) || data?.hotelCandidates?.some(({ id }) => id === hotel.id)) return '候选住宿';
  return '住宿状态待确认';
}

export function datedTicketReminder(item) {
  return item.state === 'verified' && item.checkedAt && item.category === 'tickets' ? '历史核实记录，出行前请重新确认价格。' : '';
}
