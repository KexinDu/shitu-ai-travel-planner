import { defaultTrip, emptyData } from './destinations.mjs';
import { planTrip } from './planner.mjs';

export const qingdaoDemoId = 'demo-qingdao-budget-v080';

export function qingdaoDemo() {
  const itinerary = {
    '2026-12-19': ['太清宫', '青山渔村', '垭口'],
    '2026-12-20': ['柴劈院锅贴', '八大关', '第二海水浴场', '开海', '第三海水浴场', '青岛啤酒博物馆', '青岛北站'],
    '2026-12-21': ['开海', '第三海水浴场'],
  };
  const routeSpots = ['太清广场', '太清宫', '垭口', '青山渔村'];
  const spotId = (name) => 'collected-spot:' + name;
  const activities = [...new Set([...Object.values(itinerary).flat(), ...routeSpots])].map((name) => ({
    id: spotId(name), name, duration: name === '青岛啤酒博物馆' ? 55 : 30,
    ...(name === '太清宫' ? { ticket: 27, ticketState: 'verified', ticketSource: '崂山景区微官网公开单独门票，每人一张，其他景区费用待核',
      ticketSourceUrl: 'https://qdlaoshan.cn/Wap-Index-jinginfo-jid-372.html', ticketCheckedAt: '2026-12-04' } : {}),
  }));
  const hotel = { id: 'ctrip-134185825', name: '青岛安缦仕酒店', type: 'hotel', capacity: 2,
    roomOptions: ['高级大床房'], nightly: 260 };
  const alternative = { id: 'ctrip-108834132', name: '维也纳国际酒店(青岛西海岸隐珠地铁站店)', type: 'hotel', capacity: 2,
    roomOptions: ['标准大床房（地暖）', '高级双床房（地暖）'], nightly: 220 };
  const routes = [];
  const seen = new Set();
  for (const [day, sequence] of Object.values(itinerary).entries()) {
    const points = [day < 2 ? hotel.id : alternative.id, ...sequence.map(spotId), day === 0 ? hotel.id : alternative.id];
    for (let index = 1; index < points.length; index++) {
      const [from, to] = [points[index - 1], points[index]];
      const key = [from, to].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const accommodationLeg = from.startsWith('ctrip-') || to.startsWith('ctrip-');
      const source = '演示估算 · 固定路段和车价假设，未查询实际交通';
      routes.push({ from, to, mode: 'transit', minutes: accommodationLeg ? 32 : 20, fare: accommodationLeg ? 6 : 3, symmetric: true, source },
        { from, to, mode: 'taxi', minutes: accommodationLeg ? 19 : 12, fare: accommodationLeg ? 36 : 18, symmetric: true, source });
    }
  }
  const sampleClips = activities.map((spot, index) => ({ id: 'qingdao-demo-spot-' + index, type: 'post',
    text: spot.name, spotName: spot.name, placeId: spot.id, reasons: [], required: false }));
  sampleClips.push({ id: 'qingdao-demo-reference-route', type: 'post', text: routeSpots.join(' → '), routeSpots, reasons: [], required: false });
  const trip = { ...defaultTrip(), destination: '青岛', start: '2026-12-19', days: 3, travelers: 1, experienceFocus: 'time' };
  const data = { ...emptyData(), name: '青岛', demo: true, qingdaoDemo: true, compareStrategies: true, orderedOutings: true,
    onlySelectedCollections: true, nightlyStayMode: true, activities, hotelCandidates: [hotel, alternative], routes,
    stayNights: { '2026-12-19': [hotel.id], '2026-12-20': [alternative.id] },
    outingDays: Object.fromEntries(Object.entries(itinerary).map(([date, names]) => [date, names.map(spotId)])) };
  const plans = planTrip(trip, data, sampleClips).map(({ expenses, ...plan }) => plan);
  return { id: qingdaoDemoId, name: '青岛 · 预算比较演示', trip, data, sampleClips, plans, links: [], screen: 2, unlocked: 2 };
}
