import { distanceMeters, sectionsMatchEndpoints } from './web/journey-coordinates.mjs';
import { reviewedCityKey, reviewedPlace } from './place-verification.mjs';

const nameKey = (value) => typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/gu, '').toLowerCase() : '';
const cityKey = (value) => nameKey(value).replace(/市$/u, '');
const pointLink = (point) => 'https://uri.amap.com/marker?' + new URLSearchParams({
  position: point.location, name: point.name, coordinate: 'gaode',
}).toString();
const modes = { '步行': 'walking', '自驾': 'driving', '打车': 'driving', '公交': 'transit/integrated' };

function coordinates(value) {
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/u.test(value)) return null;
  const [longitude, latitude] = value.split(',').map(Number);
  return Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90 ? [longitude, latitude] : null;
}

export function exactPoi(list, name, city, { address, poiId, strict = false } = {}) {
  const matches = (Array.isArray(list) ? list : []).filter((item) =>
    nameKey(item.name) === nameKey(name) && coordinates(item.location) &&
    (!poiId || item.id === poiId) &&
    (!strict && !item.cityname || cityKey(item.cityname) === cityKey(city)) && (!strict || typeof item.id === 'string' && item.id));
  if (address) {
    const matchingAddress = matches.filter((item) => {
      const candidate = nameKey(item.address);
      return candidate.length >= 4 && nameKey(address).includes(candidate);
    });
    if (matchingAddress.length === 1) return matchingAddress[0];
    return null;
  }
  return matches.length === 1 ? matches[0] : null;
}

function routeSections(path, transit) {
  const steps = transit ? path?.segments?.flatMap((segment) => [
    ...(segment.walking?.steps || []).map(({ polyline }) => polyline),
    segment.bus?.buslines?.[0]?.polyline,
    segment.railway?.polyline,
    segment.taxi?.polyline,
  ]) : path?.steps?.map(({ polyline }) => polyline);
  return (steps || []).flatMap((value) => {
    const section = typeof value === 'string' ? value.split(';').map(coordinates) : [];
    return section.length > 1 && section.every(Boolean) ? [section] : [];
  });
}

async function inBatches(values, task) {
  const results = [];
  for (let index = 0; index < values.length; index += 5) {
    results.push(...await Promise.all(values.slice(index, index + 5).map(task)));
  }
  return results;
}

export async function journeyMap(input, config, query, openMap) {
  const city = typeof input.city === 'string' ? input.city.trim().slice(0, 100) : '';
  const validString = (value) => typeof value === 'string' && value.length > 0 && value.length <= 700;
  if (!city || !Array.isArray(input.points) || input.points.length > 120 || !Array.isArray(input.routes) || input.routes.length > 120 ||
      input.points.some((point) => !point || !validString(point.id) || !validString(point.name)) ||
      input.routes.some((route) => !route || !validString(route.key) || !validString(route.from) || !validString(route.to))) {
    throw Object.assign(new Error('地图请求格式无效'), { status: 400 });
  }
  const configured = config.AMAP_KEY && config.AMAP_JS_KEY && config.AMAP_JS_SERVICE_HOST;
  if (input.allowOpenMap === true && (!configured || input.provider === 'osm')) return openMap(input);
  if (!config.AMAP_KEY) throw Object.assign(new Error('未配置高德地图服务'), { status: 503 });
  const points = await inBatches(input.points, async ({ id, name, address, poiId, knownCity, kind }) => {
    if (knownCity && reviewedCityKey(knownCity) !== reviewedCityKey(city)) return { id, status: 'other-city' };
    const review = reviewedPlace(city, { name, address, kind });
    if (review?.reason) return { id, status: 'unverified', reason: review.reason };
    try {
      const params = { keywords: name, region: city, city_limit: 'true', page_size: '10' };
      const payload = await query(poiId ? 'v5/place/detail' : 'v5/place/text', poiId ? { id: poiId } : params);
      const match = exactPoi(payload.pois, name, city, { address, poiId, strict: true });
      if (!match || !match.adname || !match.address || (kind === 'stay' && !/^10/u.test(match.typecode || '')) ||
          (kind && kind !== 'stay' && /^10/u.test(match.typecode || '')) ||
          (!address && !poiId && (/^垭口$/u.test(name) || /^05/u.test(match.typecode || '')))) return { id, status: 'unverified' };
      const position = coordinates(match.location);
      const reference = review?.amapReference;
      if (review?.place && (match.adname !== review.place.district ||
          (reference && distanceMeters(position, [reference.longitude, reference.latitude]) > 100))) {
        return { id, status: 'unverified', reason: '地图搜索结果与已登记的地点资料不一致。' };
      }
      return { id, status: 'verified', coordinates: position, poiId: match.id,
        crs: 'GCJ-02', city: match.cityname, district: match.adname, adcode: match.adcode, address: match.adname + ' · ' + match.address,
        source: pointLink(match) };
    } catch {
      return { id, status: 'unavailable' };
    }
  });
  const poisAtCoordinates = new Map();
  for (const point of points.filter(({ status }) => status === 'verified')) {
    const key = point.coordinates.join(',');
    if (!poisAtCoordinates.has(key)) poisAtCoordinates.set(key, new Set());
    poisAtCoordinates.get(key).add(point.poiId);
  }
  for (const [index, point] of points.entries()) {
    if (point.status === 'verified' && poisAtCoordinates.get(point.coordinates.join(',')).size > 1) {
      points[index] = { id: point.id, status: 'unverified' };
    }
  }
  const verified = new Map(points.filter(({ status }) => status === 'verified').map((point) => [point.id, point]));
  const pathRequests = new Map();
  const paths = await inBatches(input.routes, async ({ key, from, to, mode }) => {
    const start = verified.get(from);
    const end = verified.get(to);
    if (!start || !end || !Object.hasOwn(modes, mode) || from === to) return { key, from, to, crs: 'GCJ-02', sections: [] };
    const lookupKey = JSON.stringify([start.poiId, end.poiId, mode]);
    if (!pathRequests.has(lookupKey)) pathRequests.set(lookupKey, (async () => {
      const params = { origin: start.coordinates.join(','), destination: end.coordinates.join(','), show_fields: 'polyline' };
      if (mode === '公交') {
        if (!start.adcode || !end.adcode) return [];
        Object.assign(params, { city1: start.adcode, city2: end.adcode });
      }
      const payload = await query('v5/direction/' + modes[mode], params);
      if ((payload.route?.origin && coordinates(payload.route.origin)?.join(',') !== params.origin) ||
          (payload.route?.destination && coordinates(payload.route.destination)?.join(',') !== params.destination)) return [];
      const sections = routeSections(payload.route?.paths?.[0] || payload.route?.transits?.[0], mode === '公交');
      return sectionsMatchEndpoints(sections, start.coordinates, end.coordinates, 350) ? sections : [];
    })().catch(() => []));
    return { key, from, to, crs: 'GCJ-02', sections: await pathRequests.get(lookupKey) };
  });
  return { provider: 'amap', crs: 'GCJ-02', points, paths, ...(config.AMAP_JS_KEY && config.AMAP_JS_SERVICE_HOST ? {
    sdk: { key: config.AMAP_JS_KEY, serviceHost: config.AMAP_JS_SERVICE_HOST },
  } : {}) };
}
