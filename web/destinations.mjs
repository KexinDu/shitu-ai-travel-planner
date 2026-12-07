function note(id, type, text, placeId, source = '', extras = {}) {
  return { id, type, text, placeId, source, reasons: [], required: false, ...extras };
}

function sampleRoutes(terminal, lodgings, activities, baseTimes) {
  const names = [terminal.id, ...lodgings.map((lodging) => lodging.id), ...activities.map((spot) => spot.id)];
  const routes = [];
  for (let left = 0; left < names.length; left += 1) {
    for (let right = left + 1; right < names.length; right += 1) {
      const distance = Math.abs(baseTimes[left] - baseTimes[right]);
      routes.push(
        { from: names[left], to: names[right], mode: 'transit', minutes: distance + 8, fare: distance < 22 ? 2 : 5, symmetric: true, source: '演示估算' },
        { from: names[left], to: names[right], mode: 'taxi', minutes: Math.ceil(distance * 0.65) + 5, fare: 10 + Math.floor(distance / 2), symmetric: true, source: '演示估算' },
      );
    }
  }
  return routes;
}

function fixture(name, terminal, lodgings, activities, baseTimes, clips) {
  return { name, demo: true, terminal, lodgings, activities, routes: sampleRoutes(terminal, lodgings, activities, baseTimes), clips };
}

export const examples = {
  taizhou: fixture('台州 · 温岭石塘', { id: 'wenling-station', name: '温岭站' }, [
    { id: 'stone-stay', name: '海边石屋民宿（示例）', type: 'homestay', nightly: 320, capacity: 2 },
    { id: 'town-stay', name: '镇上酒店（示例）', type: 'hotel', nightly: 240, capacity: 2 },
  ], [
    { id: 'golden-beach', name: '石塘金沙滩', duration: 85, ticket: 0, status: 'unknown', opens: '09:00', closes: '17:00', evidence: [
      { subject: '位置', fact: '官方报道提到温岭市石塘镇金沙滩', source: 'https://fad.zj.gov.cn/art/2025/6/16/art_1321180_58907310.html', date: '2025-06-16' },
      { subject: '临时开放', fact: '曾因风浪临时闭园，目标出行日需要另行核实', source: 'https://www.wlxww.com/mszx/202608/t20260812_7619340.html', date: '2026-08-12' },
    ] },
    { id: 'coast-path', name: '滨海绿道', duration: 80, ticket: 0, status: 'unknown' },
    { id: 'stone-village', name: '石塘石屋村落', duration: 70, ticket: 0, status: 'unknown' },
    { id: 'town-cafe', name: '镇上观景咖啡馆（示例）', duration: 65, ticket: 35, status: 'unknown', opens: '10:00', closes: '18:30' },
    { id: 'harbour', name: '渔港散步（示例）', duration: 55, ticket: 0, status: 'unknown' },
  ], [0, 42, 20, 49, 45, 40, 22, 36], [
    note('tz-1', 'post', '午后在石屋露台喝茶，慢慢等海面变色。', 'stone-village'),
    note('tz-2', 'comment', '没车的话我会把海边步道留在下午，先确认回去还有车。', 'coast-path'),
    note('tz-3', 'image-text', '金沙滩这次想从靠海一侧的入口进去，先查开放。', 'golden-beach'),
  ]),
  hangzhou: fixture('杭州 · 西湖周边', { id: 'hangzhou-east', name: '杭州东站' }, [
    { id: 'lake-stay', name: '湖边民宿（示例）', type: 'homestay', nightly: 390, capacity: 2 },
    { id: 'metro-stay', name: '地铁站附近酒店（示例）', type: 'hotel', nightly: 300, capacity: 3 },
  ], [
    { id: 'west-lake', name: '西湖湖滨', duration: 80, ticket: 0, status: 'unknown' },
    { id: 'silk', name: '中国丝绸博物馆', duration: 95, ticket: 0, status: 'unknown', opens: '10:00', closes: '16:30' },
    { id: 'hefang', name: '河坊街', duration: 65, ticket: 0, status: 'unknown' },
    { id: 'botanical', name: '杭州植物园', duration: 100, ticket: 15, status: 'unknown', opens: '09:00', closes: '17:00' },
    { id: 'tea', name: '吴山茶歇（示例）', duration: 55, ticket: 35, status: 'unknown' },
  ], [0, 33, 14, 37, 44, 30, 50, 33], [
    note('hz-1', 'post', '西湖边留一段不赶时间的散步。', 'west-lake'),
    note('hz-2', 'comment', '丝绸博物馆适合留出整段时间，临走前看看是否要预约。', 'silk'),
  ]),
};

export const clipTypes = { post: '笔记正文', comment: '评论文字', image: '笔记图片', 'image-text': '图中文字', 'hotel-quote': '酒店报价', 'hotel-collection': '携程酒店', 'lodging-collection': '手动住宿' };

export function defaultTrip() {
  return { destination: '', start: '', days: 2, travelers: 1, arrival: '12:00', departure: '', earliest: '10:00',
    stay: 'any', budget: null, budgetKind: 'hard', priority: 'both', rhythm: 'easy',
    modes: ['transit', 'walk', 'taxi'], meals: null, roundTrip: null };
}

export function emptyData() {
  return { name: '', locations: [], terminal: null, lodgings: [], activities: [], routes: [], demo: false };
}

export function shoppingIdeas(trip, plan, clips) {
  const names = plan.days.flatMap((day) => day.events.map((event) => event.spot.name));
  const context = [trip.destination, ...names, ...clips.flatMap((clip) => [clip.text, ...clip.reasons])].join(' ');
  const ideas = [];
  if (/海边|沙滩|海滩|看海|渔港/u.test(context)) ideas.push({ name: '防水收纳袋', reason: '把海边活动时需要防潮的小物集中收纳', query: '海边旅行 防水收纳袋' });
  if (/拍照|摄影|机位|夜拍/u.test(context)) ideas.push({ name: '便携补光灯', reason: '适合你的拍照计划，按实际设备选择', query: '旅行拍照 便携补光灯' });
  if (/徒步|绿道|步道|爬山/u.test(context)) ideas.push({ name: '便携水壶', reason: '行程包含步道活动，可以按现有装备准备', query: '短途徒步 便携水壶' });
  if (!ideas.length) ideas.push({ name: '轻便日用包', reason: '可收纳日间行程需要随身携带的物品', query: '周末旅行 轻便日用包' });
  return ideas;
}
