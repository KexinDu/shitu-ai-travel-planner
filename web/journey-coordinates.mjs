export function isLonLat(pair) {
  return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite) &&
    Math.abs(pair[0]) <= 180 && Math.abs(pair[1]) <= 90;
}

export function leafletCoordinates(pair, crs) {
  if (crs !== 'WGS84' || !isLonLat(pair)) throw new Error('开放地图需要 WGS84 经纬度');
  return [pair[1], pair[0]];
}

export function distanceMeters([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180;
  const x = (lon2 - lon1) * rad * Math.cos((lat1 + lat2) * rad / 2);
  return Math.hypot(x, (lat2 - lat1) * rad) * 6371000;
}

export function sectionsMatchEndpoints(sections, from, to, radius) {
  return sections.length > 0 && sections.every((section) => section.length >= 2 && section.every(isLonLat)) &&
    distanceMeters(sections[0][0], from) <= radius && distanceMeters(sections.at(-1).at(-1), to) <= radius;
}
