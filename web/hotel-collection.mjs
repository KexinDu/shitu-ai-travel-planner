const plain = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const date = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value ? value : '';

export function normalizeManualLodging(input) {
  const name = plain(input?.name, 120);
  if (!name || !['hotel', 'homestay'].includes(input.type)) return null;
  let source = '';
  if (input.source) {
    try {
      const url = new URL(input.source);
      if (url.protocol !== 'https:' || url.username || url.password) return null;
      source = url.origin + url.pathname;
    } catch { return null; }
  }
  const firstNight = date(input.firstNight);
  const lastNight = date(input.lastNight);
  const stayDay = Number.isInteger(input.stayDay) && input.stayDay >= 1 && input.stayDay <= 5 ? input.stayDay : null;
  return { manual: true, hotelId: '', name, type: input.type, text: plain(input.text, 500) || name, source,
    address: plain(input.address, 160), roomName: plain(input.roomName, 120), priceHint: plain(input.priceHint, 80),
    firstNight, lastNight: firstNight && lastNight >= firstNight ? lastNight : firstNight, stayDay: firstNight ? null : stayDay };
}

export function normalizeHotelCollection(input) {
  if (!input || typeof input.hotelId !== 'string' || (input.hotelId && !/^\d{1,20}$/u.test(input.hotelId))) return null;
  const name = plain(input.name, 120);
  const text = plain(input.text, 500);
  let url;
  try { url = new URL(input.source); } catch { return null; }
  if (!name || !text || url.protocol !== 'https:' || url.username || url.password ||
      !/(^|\.)ctrip\.com$/u.test(url.hostname) || (input.hotelId ? url.pathname !== '/hotels/' + input.hotelId + '.html' : url.hostname !== 'hotels.ctrip.com')) return null;
  const firstNight = date(input.firstNight);
  const lastNight = date(input.lastNight);
  return { hotelId: input.hotelId, name, text, source: url.origin + url.pathname,
    roomName: plain(input.roomName, 120), address: plain(input.address, 160), priceHint: plain(input.priceHint, 80),
    firstNight, lastNight: firstNight && lastNight >= firstNight ? lastNight : firstNight };
}

export function hotelCollectionKey(item) {
  if (!item) return '';
  if (item.manual) return 'manual-lodging-' + encodeURIComponent(JSON.stringify([item.name.normalize('NFKC'), item.source, item.address]));
  return item.hotelId ? 'ctrip-' + item.hotelId : 'ctrip-pending-' + encodeURIComponent(item.source + '|' + item.name.normalize('NFKC'));
}

export function hotelCollectionAliases(clips) {
  const names = new Map();
  const nameKey = (name) => name.normalize('NFKC').replace(/\s+/gu, '');
  for (const { hotel } of clips) {
    if (!hotel?.hotelId) continue;
    const name = nameKey(hotel.name);
    if (!names.has(name)) names.set(name, new Set());
    names.get(name).add(hotelCollectionKey(hotel));
  }
  const aliases = new Map();
  for (const { hotel } of clips) {
    if (!hotel || hotel.hotelId || hotel.manual) continue;
    const candidates = names.get(nameKey(hotel.name));
    if (candidates?.size === 1) aliases.set(hotelCollectionKey(hotel), candidates.values().next().value);
  }
  return aliases;
}

export function lodgingTypeFromName(name) {
  return /民宿|客栈/u.test(name || '') ? 'homestay' : 'hotel';
}

export function collectedHotels(clips, aliases = hotelCollectionAliases(clips)) {
  const groups = new Map();
  for (const clip of [...clips].sort((a, b) => a.created - b.created)) {
    const item = clip.hotel;
    if (!item) continue;
    const identity = hotelCollectionKey(item);
    const key = aliases.get(identity) || identity;
    const prior = groups.get(key);
    const entries = [...(prior?.entries || []), item];
    groups.set(key, { ...prior, ...item, hotelId: item.hotelId || prior?.hotelId || '',
      source: !item.hotelId && prior?.hotelId ? prior.source : item.source, id: key,
      type: ['hotel', 'homestay'].includes(item.type) ? item.type : lodgingTypeFromName(item.name), entries,
      address: item.address || prior?.address || '', priceHint: (!item.roomName && item.priceHint) || prior?.priceHint || '' });
  }
  return [...groups.values()].map(({ entries, ...hotel }) => {
    const keyFor = (value) => value.normalize('NFKC').replace(/\s+/gu, '');
    const prices = new Map();
    for (const { roomName, priceHint } of entries) {
      if (!roomName || !priceHint) continue;
      const key = keyFor(roomName);
      const room = prices.get(key) || { name: roomName, prices: new Set() };
      room.prices.add(priceHint);
      prices.set(key, room);
    }
    const texts = new Map();
    for (const { text, roomName, priceHint } of entries) {
      const key = keyFor(roomName && priceHint ? roomName : text);
      const room = prices.get(key);
      texts.set(key, room ? room.name + ' · ' + [...room.prices].join(' / ') + '（价格参考）' : text);
    }
    const stayIntents = entries.filter((item) => item.firstNight || item.stayDay).map(({ firstNight, lastNight, stayDay }) => ({ firstNight, lastNight, stayDay }));
    return { ...hotel, stayIntents, texts: [...texts.values()] };
  });
}

export function mergeSelectedLodgings(selected, stored = []) {
  const byId = new Map(stored.map((hotel) => [hotel.id, hotel]));
  return selected.map((hotel) => {
    const saved = byId.get(hotel.id);
    if (!saved) return hotel;
    const roomOptions = [...new Map([...(saved.roomOptions || []), ...(hotel.roomOptions || [])]
      .map((name) => [name.normalize('NFKC').replace(/\s+/gu, ''), name])).values()];
    const snapshots = [...new Map([...(saved.snapshots || [saved.snapshot]), ...(hotel.snapshots || [hotel.snapshot])]
      .filter(Boolean).map((quote) => [JSON.stringify(quote), quote])).values()].sort((a, b) => b.at - a.at);
    return { ...saved, ...hotel, address: hotel.address || saved.address, priceHint: hotel.priceHint || saved.priceHint, roomOptions, snapshots };
  });
}
