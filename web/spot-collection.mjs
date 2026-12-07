const dayPrefix = /^(?:day\s*\d+|第[一二三四五六七八九十\d]+天)\s*[：:—–-]+\s*/iu;
const placeCharacters = /^[\p{L}\p{N}·・（）() \t]{2,40}$/u;
const placeSuffix = /(?:海水浴场|浴场|景区|公园|博物馆|纪念馆|美术馆|展览馆|古镇|古城|教堂|寺庙|寺|广场|湿地|海滩|沙滩|栈桥|海湾|步行街|自然保护区)$/u;
const arrow = /\s*(?:→|➜|➡\uFE0F?|⇒|[-－][>＞])\s*/u;

function isPlaceText(part) {
  return placeCharacters.test(part) && /\p{L}/u.test(part) &&
    !/(?:步行|打车|分钟|小时|出发|这里|怎么|左右)|(?:花费|费用|元|块钱)$/u.test(part);
}

function arrowRoute(line) {
  const parts = line.split(arrow).filter(Boolean);
  if (parts.length < 2) return [];
  const names = [];
  for (const part of parts) {
    const clause = part.replace(dayPrefix, '').split(/[，,。；;！!]/u, 1)[0].trim();
    if (/^(?:结束|返程结束|行程结束)|出发$/u.test(clause)) continue;
    const destination = clause.replace(/^(?:[^到]{1,36}到(?:达)?|到达|到)(?=[\p{L}\p{N}])/u, '')
      .replace(/吃(?:早饭|早餐|午饭|午餐|晚饭|晚餐|夜宵|烧烤|烤肉|韩式烤肉).*$/u, '')
      .trim();
    if (!isPlaceText(destination)) return [];
    names.push(destination);
  }
  const route = normalizeRouteSpots(names);
  return route.length > 1 ? route : [];
}

export function normalizeRouteSpots(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter((value) => typeof value === 'string')
    .map((value) => value.trim().slice(0, 100)).filter(Boolean))].slice(0, 16);
}

export function groundedRouteStops(stops, text) {
  if (!Array.isArray(stops) || !text) return [];
  const names = new Set();
  const result = [];
  for (const stop of stops.slice(0, 16)) {
    const name = typeof stop?.name === 'string' ? stop.name.trim() : '';
    const evidence = typeof stop?.evidence === 'string' ? stop.evidence.trim() : '';
    if (!name || name.length > 100 || /[\r\n]/u.test(name) || names.has(name) ||
        !evidence || evidence.length > 300 || !text.includes(evidence) || !evidence.includes(name)) continue;
    names.add(name);
    result.push({ name, evidence, uncertain: stop.uncertain === true });
  }
  return result.length > 1 ? result : [];
}

export function selectedSpotNames(value) {
  const text = (value || '').trim().replace(dayPrefix, '');
  const arrowRoutes = text.split(/\r?\n/u).filter((line) => arrow.test(line)).map(arrowRoute).filter((route) => route.length);
  if (arrowRoutes.length) return arrowRoutes.length === 1 ? arrowRoutes[0] : [];
  if (!text || /[\n\r]/u.test(text)) return [];
  let parts = text.split(/\s*[+＋]\s*/u);
  if (parts.length === 1) parts = text.split(/\s*(?:到|至)\s*/u);
  if (parts.length > 1 && parts.every(isPlaceText)) {
    return normalizeRouteSpots(parts);
  }
  if (placeCharacters.test(text) && placeSuffix.test(text) && !/^(?:从|在|去|到)|(?:推荐|适合|附近)/u.test(text)) return [text];
  return [];
}

export function spotNamesForClip(clip) {
  const route = normalizeRouteSpots(clip.routeSpots);
  return route.length ? route : clip.spotName ? [clip.spotName] : [];
}
