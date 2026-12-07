import { dateAt, filterLodgingCandidates } from './planner.mjs';
import { requestService } from './storage.mjs';
import { publicCatalog, pendingLodging } from './place-catalog.mjs';

export async function discoverPlaces(endpoint, trip, current, serviceCall = requestService) {
  const knownHotels = filterLodgingCandidates([...(current.hotelCandidates || []), ...current.lodgings], trip.stay);
  const catalog = publicCatalog(trip.destination);
  const canFillBlankDay = current.orderedOutings && Array.from({ length: trip.days }, (_, index) => dateAt(trip.start, index))
    .some((date) => !current.outingDays?.[date]?.length);
  const catalogAdditions = canFillBlankDay ? (catalog?.activities || []).filter((spot) => {
    const name = (item) => item.name.normalize('NFKC').replace(/\s+/gu, '').replace(/(?:风景区|景区)$/u, '');
    return !current.activities.some((existing) => existing.id === spot.id || name(existing) === name(spot));
  }) : [];
  const needs = { activities: !current.activities.length, lodging: trip.days > 1 && !knownHotels.length, terminal: !current.terminal };
  if (!Object.values(needs).some(Boolean) && !catalogAdditions.length) return current;
  let result;
  const issues = [];
  if (endpoint && Object.values(needs).some(Boolean)) {
    try {
      result = await serviceCall(endpoint, 'api/destination', {
        destination: trip.destination, travelers: trip.travelers, checkIn: trip.start, checkOut: dateAt(trip.start, trip.days - 1),
        stay: trip.stay, needs, modes: trip.modes,
      });
    } catch { issues.push('在线地点及报价服务暂不可用'); }
  }
  const found = result?.lodgings?.length ? result.lodgings : (catalog?.lodgings || []);
  const acceptable = filterLodgingCandidates(found, trip.stay);
  const activities = result?.activities?.length ? result.activities : (catalog?.activities || []);
  if (!endpoint && !catalog) issues.push('当前目的地暂无内置地点资料，连接地点服务后可自动查询');
  return { ...current, activities: needs.activities ? activities.map((spot) => ({ ...spot, automatic: true })) :
    [...current.activities, ...catalogAdditions.map((spot) => ({ ...spot, automatic: true }))],
    lodgings: needs.lodging ? (acceptable.length ? acceptable : [pendingLodging(trip)]).map((hotel) => ({ ...hotel, automatic: true })) : current.lodgings,
    terminal: current.terminal || result?.terminal || null, routes: [...current.routes, ...(result?.routes || [])],
    discovery: [...issues, ...(result?.issues || [])] };
}
