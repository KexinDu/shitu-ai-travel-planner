import { matchingHotelSnapshot } from './hotel-quote.mjs';
import { expenseCategories, expenseKey, summarizeExpenses } from './expenses.mjs';

export const travelModes = { transit: '公交', walk: '步行', taxi: '打车', drive: '自驾' };
export const rhythms = { easy: '宽松', balanced: '适中', full: '紧凑' };

export function timeMinutes(value) {
  const [hours, minutes] = (value || '').split(':').map(Number);
  return Number.isFinite(minutes) ? hours * 60 + minutes : null;
}

export function clock(minutes) {
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

export function dateAt(start, offset) {
  const date = new Date(start + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function roomCount(lodging, travelers) {
  return Number.isInteger(lodging.capacity) && lodging.capacity > 0 ? Math.ceil(travelers / lodging.capacity) : null;
}

function route(from, to, trip, data, lodging) {
  if (from === 'stay-undecided' || to === 'stay-undecided') return { mode: '交通待核实', minutes: null, cost: null };
  if (from === to) return { mode: '步行', minutes: 0, cost: 0 };
  const available = data.routes.filter((leg) => ((leg.from === from && leg.to === to) || (leg.symmetric && leg.from === to && leg.to === from)) && trip.modes.includes(leg.mode));
  const sorted = [...available].sort((a, b) =>
    (trip.routing === 'experience' ? (a.minutes ?? Infinity) - (b.minutes ?? Infinity) : 0) ||
    (legCost(a, trip.travelers) ?? Infinity) - (legCost(b, trip.travelers) ?? Infinity) || a.minutes - b.minutes);
  const selected = sorted[0];
  if (selected) return { mode: travelModes[selected.mode], minutes: selected.minutes, cost: legCost(selected, trip.travelers), source: selected.source,
    vehicles: selected.mode === 'taxi' ? Math.ceil(trip.travelers / (selected.seats || 4)) : null };
  const estimate = lodging.estimate;
  if (estimate && trip.modes.includes(estimate.mode)) {
    return { mode: travelModes[estimate.mode], minutes: estimate.minutes, cost: legCost(estimate, trip.travelers),
      vehicles: estimate.mode === 'taxi' ? Math.ceil(trip.travelers / (estimate.seats || 4)) : null,
      estimate: true, source: '用户填报的单段估算' };
  }
  return { mode: '交通待核实', minutes: null, cost: null };
}

function legCost(leg, travelers) {
  if (!Number.isFinite(leg.fare)) return null;
  if (leg.mode === 'taxi') return leg.fare * Math.ceil(travelers / (leg.seats || 4));
  return leg.fare * (leg.perGroup ? 1 : travelers);
}

function rankSpot(spot, clips) {
  const related = clips.filter((clip) => clip.placeId === spot.id);
  return related.reduce((score, clip) => score + (clip.required ? 10 : 2), 0);
}

function makePlan(lodging, trip, data, clips, closedIds, original = null, affected = -1, schedule = null, variant = '') {
  trip = { ...trip, routing: variant };
  const snapshot = trip.days > 1 ? matchingHotelSnapshot(lodging, trip, dateAt(trip.start, trip.days - 1)) : null;
  const rooms = snapshot?.rooms ?? roomCount(lodging, trip.travelers);
  const spotLimit = { easy: 2, balanced: 3, full: 4 }[trip.rhythm];
  const buffer = 15;
  const chosen = new Set();
  const issues = new Set();
  const violations = new Set();
  const days = [];
  let minutesTotal = 0;
  let missingLeg = false;
  const selectedPlaces = new Set(clips.map((clip) => clip.placeId).filter(Boolean));
  const selectedActivities = data.activities.filter((spot) => selectedPlaces.has(spot.id));
  const activities = !data.onlySelectedCollections ? data.activities : selectedActivities.length
    ? selectedActivities : data.activities.map((spot) => ({ ...spot, systemSuggested: true }));
  const activityPriority = [...activities].sort((left, right) => rankSpot(right, clips) - rankSpot(left, clips));
  const required = new Set(clips.filter((clip) => clip.required && clip.placeId).map((clip) => clip.placeId));
  const reserved = new Set(original?.days.flatMap((day, index) => index === affected ? [] : day.events.map((event) => event.spot.id)));
  const byId = new Map(data.activities.map((spot) => [spot.id, spot]));
  const orderedIds = new Set(data.orderedOutings ? Array.from({ length: trip.days }, (_, index) =>
    data.outingDays?.[dateAt(trip.start, index)] || []).flat() : []);

  function addLeg(leg, from, to, legs) {
    if (from === to && from !== 'stay-undecided') return;
    legs.push({ ...leg, from, to });
    if (leg.minutes == null) {
      missingLeg = true;
      issues.add('有路段缺少耗时，返程与活动衔接需核实');
    } else minutesTotal += leg.minutes;
    if (leg.estimate) issues.add('部分路段使用手填单段估算');
  }

  for (let day = 0; day < trip.days; day += 1) {
    const date = dateAt(trip.start, day);
    const lastDay = day === trip.days - 1;
    const firstDay = day === 0;
    const departure = timeMinutes(trip.departure);
    const arrival = timeMinutes(trip.arrival);
    const earliest = timeMinutes(trip.earliest);
    let current = firstDay && arrival != null ? Math.max(earliest, arrival + buffer) : earliest;
    const endsAt = lastDay && departure != null ? departure - 30 : 19 * 60;
    const morningHotel = schedule?.[Math.max(0, day - 1)] || lodging;
    const eveningHotel = schedule?.[Math.min(day, trip.days - 2)] || lodging;
    let origin = firstDay && data.terminal ? data.terminal.id : morningHotel.id;
    const lastStop = lastDay && data.terminal ? data.terminal.id : eveningHotel.id;
    if (!morningHotel.pending && !eveningHotel.pending && morningHotel.id !== eveningHotel.id) issues.add('换店当天请核实退房、入住和行李安排');
    const events = [];
    const legs = [];
    const fixedDay = original && day !== affected ? original.days[day] : null;
    const explicit = data.orderedOutings ? (data.outingDays?.[date] || []).filter((id) => {
      const spot = byId.get(id);
      return spot && (selectedPlaces.has(id) || !spot.collectedSpot && (spot.source || spot.automatic));
    }) : [];
    const candidates = fixedDay ? fixedDay.events.map((event) => event.spot) : explicit.length ? explicit.map((id) => byId.get(id))
      : data.orderedOutings ? data.activities.filter((spot) => !reserved.has(spot.id) && !orderedIds.has(spot.id) && (!spot.collectedSpot || selectedPlaces.has(spot.id)))
        .map((spot) => ({ ...spot, systemSuggested: true }))
      : activityPriority.filter((spot) => !reserved.has(spot.id));
    const baseToEnd = route(origin, lastStop, trip, data, lodging);
    if (current + (baseToEnd.minutes ?? 0) > endsAt) {
      if (lastDay && departure != null) violations.add('抵达、活动日窗与锁定返程时间冲突');
      else issues.add('当天没有足够的活动时间');
    } else {
      const travelTime = (spot) => (route(origin, spot.id, trip, data, lodging).minutes ?? Infinity) +
        (route(spot.id, lastStop, trip, data, lodging).minutes ?? Infinity);
      const orderedCandidates = variant && !fixedDay && !explicit.length ? [...candidates].sort((left, right) =>
        Number(required.has(right.id)) - Number(required.has(left.id)) ||
        Number(selectedPlaces.has(right.id)) - Number(selectedPlaces.has(left.id)) ||
        (variant === 'savings' ? (left.ticket ?? Infinity) - (right.ticket ?? Infinity) : 0) ||
        rankSpot(right, clips) - rankSpot(left, clips) || travelTime(left) - travelTime(right)) : candidates;
      for (const spot of orderedCandidates) {
        if (!Number.isFinite(spot.duration) || spot.duration <= 0) continue;
        if (!explicit.length && events.length >= spotLimit) break;
        if (closedIds.includes(spot.id) || spot.status === 'closed') {
          if (explicit.length) issues.add(date + ' · ' + spot.name + ' 当前关闭，请调整当天路线');
          continue;
        }
        if (!explicit.length && chosen.has(spot.id)) continue;
        const incoming = route(origin, spot.id, trip, data, lodging);
        const outgoing = route(spot.id, lastStop, trip, data, lodging);
        const opens = timeMinutes(spot.opens) ?? 0;
        const closes = timeMinutes(spot.closes) ?? 24 * 60;
        const start = Math.max(opens, current + (incoming.minutes ?? 0));
        const end = start + spot.duration;
        if (end > closes || end + buffer + (outgoing.minutes ?? 0) > endsAt) {
          if (explicit.length) issues.add(date + ' · ' + spot.name + ' 无法按已勾选顺序排入营业或返程时间，请调整顺序');
          continue;
        }
        events.push({ spot, start, end, provisional: incoming.minutes == null || outgoing.minutes == null || incoming.estimate || outgoing.estimate });
        addLeg(incoming, origin, spot.id, legs);
        chosen.add(spot.id);
        origin = spot.id;
        current = end + buffer;
        if (spot.status !== 'confirmed' || spot.validOn !== date) issues.add(spot.name + '的当日开放或预约信息待核实');
      }
    }
    const finalLeg = route(origin, lastStop, trip, data, lodging);
    addLeg(finalLeg, origin, lastStop, legs);
    if (variant && !original && explicit.some((id, index) => events[index]?.spot.id !== id)) {
      violations.add(date + ' 已排定的景点顺序有冲突，请先调整当天安排');
    }
    if (!fixedDay && !events.length) issues.add(date + ' · 景点待规划，暂无符合当天条件的候选');
    days.push(fixedDay || { date, events, legs, terminalArrival: lastDay && data.terminal && finalLeg.minutes != null ? current + finalLeg.minutes : null });
  }

  const missingRequired = [...new Set(clips.filter((clip) => clip.required && clip.placeId && !chosen.has(clip.placeId)).map((clip) => data.activities.find((spot) => spot.id === clip.placeId)?.name).filter(Boolean))];
  for (const name of missingRequired) issues.add('未能安排优先收藏：' + name);
  if (variant && !original && [...required].some((id) => !chosen.has(id))) violations.add('有必去景点未能排入，请先调整安排');
  if (!chosen.size) issues.add('当前条件下没有可排的活动，请补充地点或调整时间');
  if (lodging.pending) issues.add('暂未匹配到可核实的住宿，入住地点、房型和价格待确认');
  if (!schedule && trip.days > 1 && rooms == null) issues.add('该住宿的房型容量与所需房间数待确认');
  for (const issue of data.discovery || []) issues.add(issue);
  if (trip.departure && !data.terminal) issues.add('需要补充返程地点，才能校验锁定车次');
  if (rooms > lodging.availableRooms && lodging.availableRooms != null) violations.add('所需房间数超过可用房间数');
  if (trip.days > 1 && !lodgingMatchesPreference(lodging, trip.stay)) violations.add('住宿类型与本次硬条件冲突');

  const stays = [];
  for (const [index, hotel] of (schedule || []).entries()) {
    const checkIn = dateAt(trip.start, index);
    const checkOut = dateAt(trip.start, index + 1);
    const prior = stays.at(-1);
    if (hotel.pending) issues.add(checkIn + (data.stayNights?.[checkIn]?.length ?
      ' · 原选住宿不符合当前候选条件，请核对原选择' : ' · 暂无符合当前条件的住宿候选'));
    if (!hotel.pending && prior?.hotel.id === hotel.id && prior.hotel.chosenRoom === hotel.chosenRoom &&
        prior.hotel.systemSuggested === hotel.systemSuggested) {
      prior.checkOut = checkOut;
      if (hotel.systemSuggested) prior.hotel = { ...prior.hotel, snapshots: [...new Set([...prior.hotel.snapshots, ...hotel.snapshots])] };
    }
    else stays.push({ hotel, checkIn, checkOut });
  }
  for (const { hotel, checkIn, checkOut } of stays) {
    const count = roomCount(hotel, trip.travelers);
    if (count != null && hotel.availableRooms != null && count > hotel.availableRooms) violations.add('所需房间数超过可用房间数');
    if (hotel.systemSuggested) {
      const quoteFor = (from, to) => hotel.snapshots.some((snapshot) => snapshot.checkIn === from && snapshot.checkOut === to);
      const allNightsQuoted = Array.from({ length: (Date.parse(checkOut) - Date.parse(checkIn)) / 86400000 },
        (_, index) => quoteFor(dateAt(checkIn, index), dateAt(checkIn, index + 1))).every(Boolean);
      if (!quoteFor(checkIn, checkOut) && !allNightsQuoted && !(hotel.quote?.checkIn === checkIn && hotel.quote?.checkOut === checkOut)) {
        issues.add(checkIn + ' 至 ' + checkOut + ' · ' + hotel.name + ' 入住条件和价格待核实');
      }
    }
  }
  if (stays.some((stay) => !lodgingMatchesPreference(stay.hotel, trip.stay))) violations.add('住宿类型与本次硬条件冲突');
  return pricePlan({ lodging, rooms, days, variant, ...(schedule ? { schedule, stays } : {}), closedIds, chosen: [...chosen],
    issues: [...issues], violations: [...violations], minutes: missingLeg ? null : minutesTotal }, trip, data);
}

function lodgingExpenses(stay, trip, demo) {
  const { hotel, checkIn, checkOut } = stay;
  const scope = { ...trip, start: checkIn };
  const quotes = hotel.snapshots || [hotel.snapshot];
  const quoteFor = (from, to) => quotes.find((snapshot) => matchingHotelSnapshot({ snapshot }, { ...scope, start: from }, to));
  const partner = hotel.quote;
  const quote = quoteFor(checkIn, checkOut) ?? (partner?.travelers === trip.travelers && partner.checkIn === checkIn &&
    partner.checkOut === checkOut && Number.isFinite(partner.stayTotal) ? partner : null);
  const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000);
  const room = hotel.chosenRoom || quote?.room || '';
  const rooms = quote?.rooms ?? (quote === partner && partner ? 1 : roomCount(hotel, trip.travelers));
  const label = [hotel.name, room].filter(Boolean).join(' · ');
  const make = (from, to, amount, max, basis, quoteData = null) => ({
    key: expenseKey('lodging', from, to, hotel.id, room), scope: expenseKey(from, to), name: from + ' 至 ' + to + ' · ' + label,
    category: 'lodging', currency: 'CNY', amount, max, rooms, nights: Math.round((Date.parse(to) - Date.parse(from)) / 86400000),
    state: quoteData || demo ? 'system' : 'user', source: (demo && !quoteData ? '演示估算 · ' : '') + basis,
    sourceUrl: quoteData?.url || hotel.source, checkedAt: quoteData?.at ? new Date(quoteData.at).toISOString().slice(0, 10) : hotel.quoteDate,
  });
  const nightly = Array.from({ length: nights }, (_, index) => {
    const from = dateAt(checkIn, index), to = dateAt(from, 1);
    const single = quoteFor(from, to);
    if (single) return make(from, to, single.stayTotal, single.stayTotal, '含税快照 · ' + single.rooms + ' 间', single);
    const rate = rooms == null || hotel.nightly == null ? null : hotel.nightly * rooms;
    return make(from, to, rate, rate == null ? null : (hotel.nightlyMax ?? hotel.nightly) * rooms,
      rate == null ? '入住日期、房型或价格待补充' : rooms + ' 间 × 每间夜报价');
  });
  if (!quote) return nightly;
  const bundle = make(checkIn, checkOut, quote.stayTotal, quote.stayTotal, '匹配日期与人数的整段报价', quote);
  return [nights > 1 ? { ...bundle, alternatives: nightly } : bundle];
}

export function pricePlan(plan, trip, data) {
  const rows = [];
  const stays = plan.stays?.length ? plan.stays : trip.days > 1 && plan.lodging && trip.start ?
    [{ hotel: plan.lodging, checkIn: trip.start, checkOut: dateAt(trip.start, trip.days - 1) }] : [];
  for (const stay of stays) rows.push(...lodgingExpenses(stay, trip, data.demo));
  const place = new Map([data.terminal, plan.lodging, ...(plan.stays || []).map(({ hotel }) => hotel), ...(data.activities || [])]
    .filter(Boolean).map(({ id, name }) => [id, name]));
  for (const day of plan.days || []) {
    const legs = new Map();
    for (const leg of day.legs) {
      const segment = expenseKey(day.date, leg.from, leg.to);
      const occurrence = (legs.get(segment) || 0) + 1;
      legs.set(segment, occurrence);
      const name = day.date + ' · ' + (place.get(leg.from) || leg.from) + ' → ' + (place.get(leg.to) || leg.to);
      rows.push({ key: expenseKey('transit', segment, occurrence, leg.mode), scope: expenseKey(segment, occurrence),
        name: name + ' · ' + leg.mode, category: 'transit',
        currency: 'CNY', amount: leg.cost, state: leg.estimate || leg.source === '用户填报' ? 'user' : 'system',
        vehicles: leg.vehicles, source: leg.source || '按行程路段与乘客或车辆数计算' });
    }
    for (const { spot } of day.events) {
      rows.push({ key: expenseKey('tickets', day.date, spot.id), scope: expenseKey(day.date, spot.id),
        name: day.date + ' · ' + spot.name, category: 'tickets', currency: 'CNY',
        amount: spot.ticket == null ? null : spot.ticket * trip.travelers,
        state: spot.ticketState || (data.demo ? 'system' : 'user'),
        source: spot.ticketSource || (data.demo ? '演示估算 · 每人门票 × 人数' : '每人门票 × 人数'),
        sourceUrl: spot.ticketSourceUrl, checkedAt: spot.ticketCheckedAt });
    }
  }
  if (!rows.some(({ category }) => category === 'transit')) rows.push({ key: 'trip-transit', scope: 'trip', name: '本次当地交通',
    category: 'transit', currency: 'CNY', amount: null, state: 'missing' });
  if (!rows.some(({ category }) => category === 'tickets')) rows.push({ key: 'trip-tickets', scope: 'trip', name: '本次门票',
    category: 'tickets', currency: 'CNY', amount: null, state: 'missing' });
  rows.push({ key: 'trip-meals', scope: 'trip', name: '全程餐饮', category: 'meals', currency: 'CNY',
    amount: trip.meals == null ? null : trip.meals * trip.travelers * trip.days, state: 'user', source: '每日每人餐饮 × 人数 × 天数' },
  { key: 'trip-round-trip', scope: 'trip', name: '往返大交通', category: 'roundTrip', currency: 'CNY',
    amount: trip.roundTrip == null ? null : trip.roundTrip * trip.travelers, state: 'user', source: '每人往返交通 × 人数' });
  const expenses = summarizeExpenses(rows, data.expenses, trip);
  const budget = Object.fromEntries(Object.keys(expenseCategories).map((key) => {
    const category = expenses.categories[key];
    return [key, category ? (category.coveredCny === category.count ? category.cny : null) : 0];
  }));
  const total = expenses.currencies.CNY?.total ?? 0;
  const totalMax = expenses.currencies.CNY?.max ?? 0;
  const issues = new Set((plan.issues || []).filter((issue) => !['部分费用待核实，总额仅合计已知费用', '报价区间跨过预算上限，可能超预算', '预计花销超过预算目标'].includes(issue)));
  const violations = new Set((plan.violations || []).filter((issue) => issue !== '已知花销已超过预算硬上限'));
  if (expenses.pending) issues.add('部分费用待核实，总额仅合计已知费用');
  const limit = trip.budget;
  if (limit != null && total > limit && trip.budgetKind === 'hard') violations.add('已知花销已超过预算硬上限');
  if (limit != null && total <= limit && totalMax > limit && trip.budgetKind === 'hard') issues.add('报价区间跨过预算上限，可能超预算');
  if (limit != null && total > limit && trip.budgetKind === 'soft') issues.add('预计花销超过预算目标');
  return { ...plan, expenses, issues: [...issues], violations: [...violations], budget, total, totalMax };
}

export function lodgingMatchesPreference(hotel, preference) {
  if (hotel.pending) return true;
  if (preference === 'homestay-only') return hotel.type === 'homestay';
  if (preference === 'hotel-only') return hotel.type === 'hotel';
  return true;
}

export function filterLodgingCandidates(candidates, preference) {
  return candidates.filter((hotel) => !hotel.pending && lodgingMatchesPreference(hotel, preference));
}

export function matchesCollectedNight(hotel, trip, night) {
  return (hotel.stayIntents || [hotel]).some((intent) => {
    if (intent.firstNight) return night >= intent.firstNight && night < collectedCheckout(intent);
    return Number.isInteger(intent.stayDay) && intent.stayDay >= 1 && intent.stayDay < trip.days &&
      Boolean(trip.start) && dateAt(trip.start, intent.stayDay - 1) === night;
  });
}

export function collectedCheckout(intent) {
  return intent.lastNight > intent.firstNight ? intent.lastNight : dateAt(intent.firstNight, 1);
}

export function stayCandidatePool(trip, data) {
  const hotels = filterLodgingCandidates(data.hotelCandidates || [], trip.stay);
  const catalog = filterLodgingCandidates((data.lodgings || []).filter((hotel) => !hotel.collected), trip.stay);
  const bookedIds = new Set(Object.values(data.stayNights || {}).flat());
  return [...hotels, ...catalog.filter((hotel) => (!hotels.length || bookedIds.has(hotel.id)) &&
    !hotels.some(({ id }) => hotel.id === id))];
}

export function nightlyLodgings(trip, data, night) {
  const hotels = data.compareStrategies && data.nightlyStayMode ? stayCandidatePool(trip, data) :
    filterLodgingCandidates(data.hotelCandidates || [], trip.stay);
  const wanted = data.stayNights?.[night] ??
    (data.nightlyStayMode ? [] : hotels.filter((hotel) => matchesCollectedNight(hotel, trip, night)).map((hotel) => hotel.id));
  const eligible = new Map(hotels.map((hotel) => [hotel.id, hotel]));
  const selected = [...new Set(wanted)].map((id) => eligible.get(id)).filter(Boolean);
  return (data.nightlyStayMode ? selected.slice(0, 1) : selected).map((hotel) => {
    const chosenRoom = data.stayRooms?.[night]?.[hotel.id];
    if (!chosenRoom || !hotel.roomOptions?.includes(chosenRoom)) return hotel;
    const key = (name) => name?.normalize('NFKC').replace(/\s+/gu, '');
    return { ...hotel, chosenRoom,
      snapshots: (hotel.snapshots || [hotel.snapshot]).filter((quote) => key(quote?.room) === key(chosenRoom)),
      nightly: null, nightlyMax: null,
    };
  });
}

function suggestedStays(trip, data, night) {
  const end = dateAt(night, 1);
  const checkout = dateAt(trip.start, trip.days - 1);
  return stayCandidatePool(trip, data).filter((hotel) => {
    const needed = roomCount(hotel, trip.travelers);
    const sameCity = !hotel.city || String(hotel.city).replace(/市$/u, '') === trip.destination.replace(/市$/u, '');
    return sameCity && hotel.availableRooms !== 0 && !(needed != null && hotel.availableRooms != null && needed > hotel.availableRooms);
  }).map((hotel) => {
    const needed = roomCount(hotel, trip.travelers);
    const matches = (quote, from, to) => quote?.room && (!needed || quote.rooms >= needed) &&
      matchingHotelSnapshot({ snapshot: quote }, { ...trip, start: from }, to);
    const snapshots = (hotel.snapshots || [hotel.snapshot]).filter((quote) =>
      matches(quote, night, end) || matches(quote, trip.start, checkout));
    const partner = hotel.quote;
    const quote = partner?.room && partner.travelers === trip.travelers && partner.capacity >= trip.travelers &&
      partner.tax != null && partner.checkIn === trip.start && partner.checkOut === checkout ? partner : null;
    const nightlyQuote = snapshots.find((item) => item.checkIn === night && item.checkOut === end);
    // Collection price hints and historical nightly rates stay available as reference metadata.
    return { ...hotel, systemSuggested: true, snapshots, quote, nightly: data.demo ? hotel.nightly : null,
      nightlyMax: data.demo ? hotel.nightlyMax : null,
      suggestedPrice: nightlyQuote?.stayTotal ?? snapshots[0]?.stayTotal ?? quote?.stayTotal ?? null };
  }).sort((a, b) => Number(matchesCollectedNight(b, trip, night)) - Number(matchesCollectedNight(a, trip, night)) ||
    a.id.localeCompare(b.id));
}

export function planTrip(trip, data, clips, closedId = null) {
  const lodgings = trip.days === 1
    ? [{ id: 'no-stay', name: '当天往返', type: 'none', capacity: trip.travelers, nightly: 0 }]
    : data.lodgings.filter((hotel) => lodgingMatchesPreference(hotel, trip.stay));
  const options = Array.from({ length: Math.max(0, trip.days - 1) }, (_, index) => {
    const night = dateAt(trip.start, index);
    const eligible = nightlyLodgings(trip, data, night);
    if (data.compareStrategies && data.nightlyStayMode && !data.stayNights?.[night]?.length) return suggestedStays(trip, data, night);
    if (!data.compareStrategies || !data.flexibleNights?.[night] || data.stayNights?.[night]?.length) return eligible;
    const flexible = filterLodgingCandidates(data.hotelCandidates || [], trip.stay);
    return flexible.length ? flexible : eligible;
  });
  const pending = { id: 'stay-undecided', type: 'none', pending: true, name: '住宿待定' };
  const closed = closedId ? [closedId] : [];
  const variants = data.compareStrategies ? ['savings', 'experience'] : [''];
  let plans;
  if (options.length && (data.nightlyStayMode || options.some((list) => list.length))) {
    let schedules = [[]];
    for (const list of options) {
      const available = list.length ? list : data.nightlyStayMode || !lodgings.length ? [pending] : lodgings;
      const expanded = schedules.flatMap((path) => available.map((hotel) => [...path, hotel]));
      const pathKey = (path) => JSON.stringify(path.map(({ id, chosenRoom }) => [id, chosenRoom]));
      const byChanges = (left, right) => switches(left) - switches(right) || pathKey(left).localeCompare(pathKey(right));
      const coverage = (path) => path.filter(({ suggestedPrice }) => suggestedPrice != null).length;
      const byPrice = (left, right) => coverage(right) - coverage(left) ||
        left.reduce((sum, hotel) => sum + (hotel.suggestedPrice ?? 0), 0) -
          right.reduce((sum, hotel) => sum + (hotel.suggestedPrice ?? 0), 0) || byChanges(left, right);
      schedules = [...new Set([...expanded.sort(byChanges).slice(0, 12), ...expanded.sort(byPrice).slice(0, 12)])];
    }
    plans = schedules.flatMap((schedule) => variants.map((variant) => makePlan(schedule[0], trip, data, clips, closed, null, -1, schedule, variant)));
  } else plans = (lodgings.length ? lodgings : [pending]).flatMap((lodging) =>
    variants.map((variant) => makePlan(lodging, trip, data, clips, closed, null, -1, null, variant)));
  if (data.compareStrategies) plans = [...new Map(plans.map((plan) => [arrangementKey(plan), plan])).values()];
  return plans
    .sort((a, b) => a.violations.length - b.violations.length
      || b.chosen.length - a.chosen.length
      || (trip.priority === 'time' ? (a.minutes ?? Infinity) - (b.minutes ?? Infinity) : a.total - b.total));
}

function switches(schedule) {
  return schedule.filter((hotel, index) => index && !hotel.pending && !schedule[index - 1].pending && hotel.id !== schedule[index - 1].id).length;
}

export function hotelChanges(plan) {
  return switches(plan.schedule || (plan.stays || []).map(({ hotel }) => hotel));
}

function stayKey(plan) {
  return JSON.stringify([plan.lodging.id,
    (plan.stays || []).map(({ hotel, checkIn, checkOut }) => [hotel.id, hotel.chosenRoom, checkIn, checkOut])]);
}

function arrangementKey(plan) {
  return JSON.stringify([stayKey(plan), plan.days.map((day) => [day.date, day.events.map(({ spot }) => spot.id),
      day.legs.map(({ from, to, mode }) => [from, to, mode])])]);
}

function costCoverage(plan) {
  const { expenses } = plan;
  if (!expenses.currencies.CNY) return '';
  const foreign = Object.entries(expenses.currencies).filter(([code]) => code !== 'CNY')
    .sort().map(([code, { total, max, count }]) => [code, total, max, count]);
  const scope = expenses.pending ? expenses.coverage :
    Object.entries(expenses.categories).sort().map(([key, value]) => [key, value.count]);
  return JSON.stringify([expenses.pending > 0, scope, foreign]);
}

function reliableSource(value) {
  return Boolean(value) && !/演示|假设|未查询|待核实|^按行程|^每人|^每日/u.test(value);
}

function evidencedFee(item) {
  if (item.category === 'lodging' && !(Number.isInteger(item.rooms) && item.rooms > 0)) return false;
  if (item.source && !reliableSource(item.source)) return false;
  if (item.state === 'verified') return Boolean(item.checkedAt && (item.sourceUrl || reliableSource(item.source)));
  if (item.category === 'lodging' && item.state === 'system') {
    return Boolean(item.checkedAt && item.sourceUrl && /含税快照|匹配日期与人数的整段报价/u.test(item.source || ''));
  }
  return Boolean(item.sourceUrl || reliableSource(item.source));
}

function compareKnownCosts(left, right) {
  const group = (plan) => {
    const result = new Map();
    for (const item of plan.expenses.items) {
      const key = expenseKey(item.category, item.scope, item.currency, item.category === 'lodging' ? item.rooms : null);
      const rows = result.get(key) || [];
      rows.push(item);
      result.set(key, rows);
    }
    return result;
  };
  const other = group(right);
  const currencyDiffs = new Map();
  for (const [key, rows] of group(left)) {
    const peers = other.get(key);
    if (!peers || peers.length !== rows.length || [...rows, ...peers].some(({ amount }) => amount == null)) continue;
    const total = (items, maximum) => items.reduce((sum, item) => sum + (maximum ? item.max ?? item.amount : item.amount), 0);
    const a = total(rows, false), b = total(peers, false);
    const aMax = total(rows, true), bMax = total(peers, true);
    if (a === b && aMax === bMax) continue;
    if (![...rows, ...peers].every(evidencedFee)) continue;
    const [{ currency, category }] = rows;
    const evidence = currencyDiffs.get(currency) || { min: 0, categories: new Set(), sources: new Set() };
    evidence.min += b - aMax;
    if (b > aMax) evidence.categories.add(expenseCategories[category]);
    for (const item of [...rows, ...peers]) evidence.sources.add(item.source || item.sourceUrl);
    currencyDiffs.set(currency, evidence);
  }
  const comparable = [...currencyDiffs.values()];
  if (!comparable.some(({ min }) => min > 0) || comparable.some(({ min }) => min < 0)) return null;
  return {
    categories: [...new Set(comparable.flatMap(({ categories }) => [...categories]))].sort().join('、'),
    sources: [...new Set(comparable.flatMap(({ sources }) => [...sources]))].filter(Boolean).sort().join('；'),
  };
}

function sourcedCommute(plan) {
  const legs = plan.days.flatMap(({ legs }) => legs);
  return Number.isFinite(plan.minutes) && legs.length && legs.every(({ minutes, source, estimate }) =>
    Number.isFinite(minutes) && !estimate && (minutes === 0 || reliableSource(source))) ? plan.minutes : null;
}

export function chooseStrategies(plans, clips, focus = 'favorites') {
  const favorites = new Set(clips.map(({ placeId }) => placeId).filter(Boolean));
  const favoriteCount = (plan) => new Set(plan.chosen.filter((id) => favorites.has(id))).size;
  const rank = (a, b) => favoriteCount(b) - favoriteCount(a) || b.chosen.length - a.chosen.length ||
    hotelChanges(a) - hotelChanges(b) || a.expenses.pending - b.expenses.pending || a.total - b.total ||
    arrangementKey(a).localeCompare(arrangementKey(b));
  const ranked = [...plans].sort((a, b) => a.violations.length - b.violations.length || rank(a, b));
  const feasible = [...new Map(ranked.filter((plan) => !plan.violations.length).reverse()
    .map((plan) => [arrangementKey(plan), plan])).values()].sort(rank);
  if (!feasible.length) return { options: ranked.slice(0, 1).map((plan) => ({ plan, label: '需调整的方案' })),
    reason: '当前安排与硬条件有冲突，请先调整。' };
  if (feasible.length === 1) return { options: [{ plan: feasible[0], label: '当前可行方案' }],
    reason: '目前只有一套不同的可行安排。补充可替换的住宿、景点或交通候选后，可以再次比较。' };

  const experienceEvidence = (plan, other) => {
    const count = favoriteCount(plan), otherCount = favoriteCount(other);
    const minutes = sourcedCommute(plan), otherMinutes = sourcedCommute(other);
    const sources = [...new Set([plan, other].flatMap(({ days }) => days.flatMap(({ legs }) => legs.map(({ source }) => source)))
      .filter(Boolean))].sort().join('；');
    const route = minutes != null && otherMinutes != null && minutes < otherMinutes ?
      '当地通勤少 ' + (otherMinutes - minutes) + ' 分钟。依据为' + sources + '的路段记录。' : '';
    const matches = count > otherCount ? '比另一套多安排 ' + (count - otherCount) + ' 处本次勾选的收藏。' : '';
    return focus === 'time' ? route || matches : matches || route;
  };
  const pairs = feasible.flatMap((a, index) => feasible.slice(index + 1).map((b) => {
    const priceA = compareKnownCosts(a, b), priceB = compareKnownCosts(b, a);
    let experienceA = experienceEvidence(a, b), experienceB = experienceEvidence(b, a);
    if (experienceA && experienceB) {
      const prefersA = focus === 'time' ? sourcedCommute(a) < sourcedCommute(b) : favoriteCount(a) > favoriteCount(b);
      if (prefersA) experienceB = '';
      else experienceA = '';
    }
    return { a, b, priceA, priceB, experienceA, experienceB,
      evidenceCount: Number(Boolean(priceA || priceB)) + Number(Boolean(experienceA || experienceB)),
      differentStay: Number(stayKey(a) !== stayKey(b)) };
  }));
  const { a, b, priceA, priceB, experienceA, experienceB, evidenceCount, differentStay } = pairs.sort((left, right) =>
    right.evidenceCount - left.evidenceCount || right.differentStay - left.differentStay ||
    rank(left.a, right.a) || rank(left.b, right.b))[0];
  const makeOption = (plan, price, experience) => {
    const labels = [...(price ? ['省钱优先'] : []), ...(experience ? ['体验优先'] : [])];
    return { plan, label: labels[0] || (differentStay ? '住宿备选' : '行程备选'), strategyLabels: labels,
      recommendation: [price ? '可比的' + price.categories + '费用较低。依据为' + price.sources + '。' : '', experience].filter(Boolean).join(' ') };
  };
  const options = [makeOption(a, priceA, experienceA), makeOption(b, priceB, experienceB)]
    .sort((left, right) => Number(right.strategyLabels.includes('省钱优先')) - Number(left.strategyLabels.includes('省钱优先')) ||
      right.strategyLabels.length - left.strategyLabels.length || rank(left.plan, right.plan));
  const coverage = costCoverage(a);
  const totalComparable = Boolean(coverage && coverage === costCoverage(b) && !a.expenses.pending && !b.expenses.pending &&
    Object.keys(a.expenses.currencies).length === 1);
  return { options, totalComparable, priceAdvantagePending: !priceA && !priceB,
    reason: evidenceCount ? '' : '两套' + (differentStay ? '住宿' : '行程') + '备选，暂无法判断哪套更省钱或体验更好。' };
}
export function replanTrip(trip, data, clips, original, closedId) {
  const affected = original.days.findIndex((day) => day.events.some((event) => event.spot.id === closedId));
  if (affected < 0) return original;
  return makePlan(original.lodging, trip, data, clips, [...(original.closedIds || []), closedId], original, affected, original.schedule, original.variant);
}
