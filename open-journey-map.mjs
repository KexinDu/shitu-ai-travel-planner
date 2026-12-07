import { isLonLat, sectionsMatchEndpoints } from './web/journey-coordinates.mjs';

import { reviewedCityKey, reviewedPlace } from './place-verification.mjs';

const centers = {
  青岛: [120.3827, 36.0669],
  北京: [116.4074, 39.9042],
};
const routeProfiles = { 步行: 'foot', 打车: 'car', 自驾: 'car' };
const cache = new Map();
let requestSlot = Promise.resolve();

async function routeShape(profile, start, end, fetcher) {
  const locations = start.join(',') + ';' + end.join(',');
  const key = 'verified-v3/' + profile + '/' + locations;
  const existing = cache.get(key);
  if (existing && existing.expires > Date.now()) return existing.result;
  const slot = requestSlot;
  requestSlot = slot.then(() => new Promise((resolve) => setTimeout(resolve, 1100)));
  const result = slot.then(async () => {
    const url = new URL('https://routing.openstreetmap.de/routed-' + profile + '/route/v1/driving/' + locations);
    url.search = new URLSearchParams({ overview: 'full', geometries: 'geojson', radiuses: '180;180', alternatives: 'false' }).toString();
    const response = await fetcher(url, { signal: AbortSignal.timeout(8000), headers: {
      'User-Agent': 'Shitu-Travel-Workbench/0.8.7 (local route comparison)',
    } });
    if (!response.ok) return [];
    const result = await response.json();
    const line = result.routes?.[0]?.geometry;
    const positions = line?.coordinates;
    if (result.code !== 'Ok' || line?.type !== 'LineString' || !Array.isArray(positions) ||
        !sectionsMatchEndpoints([positions], start, end, 180)) return [];
    if (result.waypoints && (!Array.isArray(result.waypoints) || result.waypoints.length !== 2 ||
        !result.waypoints.every(({ location }) => isLonLat(location)))) return [];
    return [positions];
  }).catch(() => []);
  if (cache.size >= 160) cache.delete(cache.keys().next().value);
  const entry = { result, expires: Date.now() + 60000 };
  cache.set(key, entry);
  const sections = await result;
  if (sections.length) entry.expires = Date.now() + 86400000;
  return sections;
}

export async function openJourneyMap(input, fetcher) {
  const city = reviewedCityKey(input.city);
  const center = Object.hasOwn(centers, city) ? centers[city] : null;
  const points = input.points.map((point) => {
    const { id } = point;
    if (point.knownCity && reviewedCityKey(point.knownCity) !== city) return { id, status: 'other-city' };
    const review = reviewedPlace(city, point);
    if (!review?.place) return { id, status: 'unverified', ...(review?.reason && { reason: review.reason }) };
    const { longitude, latitude, coordinateSystem, district, source, address, locationType } = review.place;
    return { id, status: 'verified', coordinates: [longitude, latitude], crs: coordinateSystem,
      city, district, source, address, locationType };
  });
  const positions = new Map(points.filter(({ coordinates }) => coordinates).map(({ id, coordinates }) => [id, coordinates]));
  const eligible = input.routes.filter(({ from, to, mode }) =>
    from !== to && positions.has(from) && positions.has(to) && Object.hasOwn(routeProfiles, mode));
  const shapes = await Promise.all(eligible.map(async ({ key, from, to, mode }) => ({
    key, from, to, crs: 'WGS84', sections: await routeShape(routeProfiles[mode], positions.get(from), positions.get(to), fetcher),
  })));
  return { provider: 'osm', crs: 'WGS84', center, points, paths: shapes };
}
