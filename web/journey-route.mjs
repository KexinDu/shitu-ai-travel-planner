const nonPlaces = new Set(['no-stay', 'stay-undecided']);

// Legs are recorded in traversal order. Consecutive visits to the same place
// have no leg and must not consume a later outbound leg.
export function dayTraversal(day) {
  const visits = day.events.map(({ spot }) => spot);
  const legs = day.legs || [];
  let nextLeg = 0;
  const arrivals = visits.map((spot, index) => {
    const leg = legs[nextLeg];
    const previous = visits[index - 1];
    if (!leg || leg.to !== spot.id || (previous && leg.from !== previous.id)) return null;
    nextLeg++;
    return leg;
  });
  const last = legs[nextLeg];
  const closing = legs.length === nextLeg + 1 && (!visits.length || last.from === visits.at(-1).id) ? last : null;
  return { arrivals, closing };
}

function nightlyStay(plan, date) {
  const lastDate = plan.days.at(-1)?.date;
  if (!lastDate || date >= lastDate || date < plan.days[0].date) return null;
  if (plan.stays?.length) return plan.stays.find(({ checkIn, checkOut }) => checkIn <= date && date < checkOut) || null;
  return plan.lodging && !nonPlaces.has(plan.lodging.id) ?
    { hotel: plan.lodging, checkIn: plan.days[0].date, checkOut: lastDate } : null;
}

export function compareDay(options, date, terminal, placeForId) {
  const points = new Map();
  const routes = [];
  const sequences = options.map(({ plan, label }, optionIndex) => {
    const day = plan.days.find((item) => item.date === date);
    const stay = nightlyStay(plan, date);
    const places = new Map([plan.lodging, ...(plan.stays || []).map(({ hotel }) => hotel), terminal]
      .filter(Boolean).map((place) => [place.id, place]));
    const nameOf = (id) => places.get(id)?.name || placeForId(id)?.name;
    const add = (key, place, kind, number = '') => {
      if (!points.has(key)) points.set(key, { id: key, visitId: key, date, order: number ? Number(number) : null,
        pointId: place.id, number, place, kind, options: [], verification: { status: 'unverified' }, legs: [] });
      const point = points.get(key);
      if (!point.options.includes(optionIndex)) point.options.push(optionIndex);
      return point;
    };
    const stops = (day?.events || []).map(({ spot }, index) =>
      add(JSON.stringify([date, 'stop', index, spot.id, spot.address || '']), spot, 'stop', String(index + 1).padStart(2, '0')));
    const currentHotel = stay?.hotel && !stay.hotel.pending && !nonPlaces.has(stay.hotel.id) ?
      add(JSON.stringify([date, 'stay', stay.hotel.id, stay.hotel.address || '']), stay.hotel, 'stay') : null;
    const endpoint = (placeId) => {
      if (currentHotel?.pointId === placeId) return currentHotel;
      if (!placeId || nonPlaces.has(placeId) || plan.lodging?.id === placeId ||
          plan.stays?.some(({ hotel }) => hotel.id === placeId)) return null;
      const place = (terminal?.id === placeId ? terminal : placeForId(placeId));
      return place && !place.pending ? add(JSON.stringify([date, 'terminal', placeId]), place, 'terminal') : null;
    };
    const { arrivals, closing } = day ? dayTraversal(day) : { arrivals: [], closing: null };
    for (const [index, leg] of [...arrivals, closing].entries()) {
      if (!leg) continue;
      const from = stops[index - 1] || endpoint(leg.from);
      const to = stops[index] || endpoint(leg.to);
      const route = { key: date + ':' + optionIndex + ':' + index, optionIndex, from: from?.visitId || '', to: to?.visitId || '',
        mode: leg.mode, minutes: leg.minutes, source: leg.source,
        label: (from?.place.name || nameOf(leg.from) || '起点待核实') + ' → ' +
          (to?.place.name || nameOf(leg.to) || '终点待核实') };
      routes.push(route);
      from?.legs.push({ route, direction: 'out' });
      to?.legs.push({ route, direction: 'in' });
    }
    return { label, stops, arrivals, closing, stay, hotelPoint: currentHotel,
      hasNight: Boolean(day && date < plan.days.at(-1).date), optionIndex };
  });
  return { points: [...points.values()], routes, sequences };
}

export function mapCoverage(model, resolved, paths, option = null) {
  const visible = ({ options }) => option == null || options.includes(option);
  const known = new Set(resolved.filter(({ status }) => status === 'verified').map(({ id }) => id));
  const geometry = new Set(paths.filter(({ sections }) => sections.length).map(({ key }) => key));
  const totals = (items) => [items.filter(({ id }) => known.has(id)).length, items.length];
  const points = model.points.filter(visible);
  const routes = model.routes.filter(({ optionIndex }) => option == null || optionIndex === option);
  return {
    stops: totals(points.filter(({ kind }) => kind === 'stop')),
    stays: totals(points.filter(({ kind }) => kind === 'stay')),
    paths: [routes.filter(({ key }) => geometry.has(key)).length, routes.length],
    missing: routes.filter(({ key }) => !geometry.has(key)),
  };
}

export function bindMapPaths(routes, resolved, crs, points) {
  const verified = new Set(points.filter(({ status }) => status === 'verified').map(({ id }) => id));
  const byKey = new Map(routes.map((route) => [route.key, route]));
  return (resolved?.paths || []).filter((shape) => {
    const leg = byKey.get(shape.key);
    return leg && verified.has(leg.from) && verified.has(leg.to) &&
      shape.from === leg.from && shape.to === leg.to && shape.crs === crs && shape.sections?.length;
  });
}
