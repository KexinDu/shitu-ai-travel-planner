const day = /^\d{4}-\d{2}-\d{2}$/u;
const validDay = (value) => typeof value === 'string' && day.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const clean = (value) => typeof value === 'string' ? value.trim().slice(0, 160) : '';

export function parseHotelText(input) {
  const dates = [...input.matchAll(/\b(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/gu)]
    .map(([, year, month, date]) => [year, month.padStart(2, '0'), date.padStart(2, '0')].join('-'));
  const prices = [...input.matchAll(/(?:含税总价|含税费总价|总价[（(]含税费?[）)])\s*[:：]?\s*(?:CNY|人民币|[¥￥])\s*([\d,]+(?:\.\d{1,2})?)(?![\d.,])/gu)];
  const price = prices.length === 1 ? prices[0] : null;
  return {
    checkIn: dates[0] || '', checkOut: dates[1] || '',
    travelers: input.match(/(\d+)\s*(?:位成人|成人|人)/u)?.[1] || '',
    rooms: input.match(/(\d+)\s*间/u)?.[1] || '',
    stayTotal: price?.[1].replaceAll(',', '') || '',
  };
}

export function normalizeHotelQuote(input) {
  if (!input || !clean(input.hotel) || !clean(input.room) || !Number.isFinite(input.at) || input.at <= 0) return null;
  const { travelers, rooms, stayTotal, checkIn, checkOut } = input;
  return {
    hotel: clean(input.hotel), room: clean(input.room), cancellation: clean(input.cancellation),
    travelers: Number.isInteger(travelers) && travelers > 0 && travelers <= 100 ? travelers : null,
    rooms: Number.isInteger(rooms) && rooms > 0 && rooms <= 100 ? rooms : null,
    stayTotal: Number.isFinite(stayTotal) && stayTotal > 0 && stayTotal <= 10000000 ? stayTotal : null,
    currency: input.currency === 'CNY' ? 'CNY' : '',
    taxIncluded: input.taxIncluded === true, checkIn: validDay(checkIn) ? checkIn : '',
    checkOut: validDay(checkOut) && checkOut > checkIn ? checkOut : '', at: input.at,
  };
}

export function matchingHotelSnapshot(lodging, trip, checkOut) {
  const quote = lodging.snapshot;
  return quote?.taxIncluded && quote.currency === 'CNY' && quote.stayTotal > 0 &&
    quote.travelers === trip.travelers && quote.checkIn === trip.start &&
    quote.checkOut === checkOut && Number.isInteger(quote.rooms) && quote.rooms > 0 ? quote : null;
}
