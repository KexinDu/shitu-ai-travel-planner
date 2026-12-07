import { expenseCategories, expenseKey } from './expenses.mjs';
import { safeUrl } from './dom.mjs';
import { dateAt, nightlyLodgings, stayCandidatePool } from './planner.mjs';

function lodgingFee(rows, start, end, hotelId, room) {
  return rows.find(({ key }) => {
    try {
      const [, from, to, id, quotedRoom] = JSON.parse(key);
      return from <= start && to >= end && id === hotelId && (!room || quotedRoom === room);
    } catch { return false; }
  });
}

function quoteGaps(quote, hotel, room, rooms, trip, start, end) {
  const name = (value) => value?.normalize('NFKC').replace(/\s+/gu, '');
  return [
    !quote || (quote.hotelId !== hotel.id && name(quote.hotel) !== name(hotel.name)) ? '酒店对应关系' : '',
    quote?.checkIn !== start || quote?.checkOut !== end ? '适用日期' : '',
    quote?.travelers !== trip.travelers ? '入住人数' : '',
    !quote?.room || room && name(quote.room) !== name(room) ? '房型' : '',
    !Number.isInteger(quote?.rooms) || quote.rooms < 1 || rooms && quote.rooms !== rooms ? '房间数' : '',
    !Number.isFinite(quote?.stayTotal) || quote.stayTotal <= 0 || !/^[A-Z]{3}$/u.test(quote.currency || '') ? '整段总价及币种' : '',
    quote?.taxIncluded !== true ? '含税口径' : '',
    typeof quote?.breakfast !== 'boolean' ? '早餐' : '',
    !quote?.cancellation?.trim() ? '取消条件' : '',
    !safeUrl(quote?.url) ? '报价来源' : '',
    !Number.isFinite(quote?.at) || quote.at <= 0 || !Number.isFinite(new Date(quote.at).valueOf()) ? '报价日期' : '',
  ].filter(Boolean);
}

export function checkCaseCompleteness(trip, data, comparison, plans = []) {
  const plan = comparison.options[0]?.plan;
  const items = plan?.expenses.items || [];
  const categories = Object.entries(expenseCategories).map(([key, label]) => {
    const rows = items.filter(({ category }) => category === key);
    return { key, label, rows, missing: rows.filter(({ amount }) => amount == null).length };
  });
  const hotels = stayCandidatePool(trip, data);
  const feasible = plans.filter((candidate) => !candidate.violations?.length);
  const lodgingRows = [plan, ...feasible]
    .flatMap((candidate) => candidate?.expenses.items.filter(({ category }) => category === 'lodging') || []);
  const nights = trip.start ? Array.from({ length: Math.max(0, trip.days - 1) }, (_, index) => {
    const start = dateAt(trip.start, index);
    const end = dateAt(start, 1);
    const [selected] = data.stayNights?.[start]?.length ? nightlyLodgings(trip, data, start) : [];
    const suggested = new Set(feasible.flatMap((candidate) => (candidate.stays || [])
      .filter(({ checkIn, checkOut, hotel }) => hotel.systemSuggested && checkIn <= start && checkOut >= end)
      .map(({ hotel }) => hotel.id)));
    const legacyAlternatives = !selected && !suggested.size && data.flexibleNights?.[start] === true;
    const flexible = !selected && (suggested.size > 0 || legacyAlternatives);
    const candidates = hotels.map((hotel) => {
      const room = data.stayRooms?.[start]?.[hotel.id] || '';
      const fee = lodgingFee(lodgingRows, start, end, hotel.id, room);
      const [, from, to] = fee ? JSON.parse(fee.key) : [];
      const snapshots = [...(hotel.snapshots || []), hotel.snapshot, hotel.quote].filter((quote) => quote &&
        (quote.checkIn === start && quote.checkOut === end || quote.checkIn === from && quote.checkOut === to));
      const assessed = snapshots.map((quote) => ({ quote, gaps: quoteGaps(quote, hotel, room, fee?.rooms, trip, quote.checkIn, quote.checkOut) }));
      const valid = assessed.find(({ gaps }) => !gaps.length);
      const partial = assessed[0];
      return { hotel, room, quote: valid?.quote, partialQuote: partial?.quote,
        gaps: valid?.gaps || partial?.gaps || quoteGaps(null, hotel, room, fee?.rooms, trip, start, end),
        fee, selected: selected?.id === hotel.id };
    });
    const chosen = candidates.find((candidate) => candidate.selected);
    const quoteCandidates = chosen ? [chosen] : candidates.filter(({ hotel }) => legacyAlternatives || suggested.has(hotel.id));
    return { start, end, flexible, chosen, candidates, quoteCandidates };
  }) : [];
  const missingSelected = new Set(nights.flatMap(({ chosen, start }) => chosen && chosen.fee?.amount == null ?
    [chosen.fee?.key || expenseKey(start, chosen.hotel.id, chosen.room)] : []));
  const quotesToVerify = nights.reduce((count, night) => count + night.quoteCandidates.filter(({ quote }) => !quote).length, 0);
  const transit = new Map();
  for (const day of plan?.days || []) {
    const occurrences = new Map();
    for (const leg of day.legs) {
      const segment = expenseKey(day.date, leg.from, leg.to);
      const occurrence = (occurrences.get(segment) || 0) + 1;
      occurrences.set(segment, occurrence);
      transit.set(expenseKey('transit', segment, occurrence, leg.mode), leg);
    }
  }
  return { plan, nights, categories, transit, selectedLodgingMissing: missingSelected.size, quotesToVerify,
    missing: categories.reduce((sum, category) => sum + category.missing, 0),
    options: comparison.options, reason: comparison.reason, totalComparable: comparison.totalComparable };
}
