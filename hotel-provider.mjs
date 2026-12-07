import { createHash, randomUUID } from 'node:crypto';

function candidateIds(config, lodgings) {
  let mapping;
  try { mapping = JSON.parse(config.TRIP_HOTEL_IDS || '{}'); }
  catch { throw new Error('携程酒店 ID 映射不是有效 JSON'); }
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) throw new Error('携程酒店 ID 映射格式无效');
  return lodgings.map((hotel) => [hotel, mapping[hotel.id] ?? mapping[hotel.name]])
    .filter(([, id]) => /^\d+$/u.test(String(id)) && Number.isSafeInteger(Number(id))).slice(0, 20);
}

export async function tripPartnerQuotes(config, request, lodgings, fetcher) {
  const profile = { aid: config.TRIP_AID, sid: config.TRIP_SID, userkey: config.TRIP_USER_KEY, icode: config.TRIP_ICODE };
  if (!Object.values(profile).every(Boolean)) return { quotes: [], issue: '携程实时房价待查询（合作凭证未配置）' };
  const matched = candidateIds(config, lodgings);
  if (!matched.length) return { quotes: [], issue: '携程实时房价待查询（候选住宿尚未映射到平台酒店 ID）' };

  const uuid = randomUUID().replaceAll('-', '');
  const { aid, sid, userkey, icode } = profile;
  const token = createHash('sha256').update('aid=' + aid + '&sid=' + sid + '&userkey=' + userkey + '&icode=' + icode + '&uuid=' + uuid, 'utf8').digest('hex');
  const url = new URL('https://openservice.ctrip.com/openservice/serviceproxy.ashx');
  url.search = new URLSearchParams({ e: 'r6', aid, sid, token, icode, uuid });
  const response = await fetcher(url, { method: 'POST', signal: AbortSignal.timeout(9000), redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ CheckInTime: request.checkIn, CheckOuttime: request.checkOut, HotelIDs: matched.map(([, id]) => Number(id)),
      Language: config.TRIP_LANGUAGE || 'zh_HK', Currency: 'CNY', QueryType: 'List', Adults: request.travelers,
      ChildRen: [], UserIPCountryCode: config.TRIP_COUNTRY || 'CN', POS: config.TRIP_POS || 'HK', Device: 'Desktop',
      AllianceID: Number(aid), SID: Number(sid), QueryKey: uuid, FunctionOptions: ['detailed_cancellation_policy'] }) });
  if (!response.ok) throw new Error('携程报价查询暂不可用');
  const result = await response.json();
  if (result.ResponseStatus?.Ack !== 'Success') throw new Error('携程未返回有效报价');
  const quotes = [];
  for (const [hotel, platformId] of matched) {
    const entry = result.DataResponse?.Hotel?.find((item) => String(item.HotelID) === String(platformId));
    if (entry?.Hotel_Availability !== 'Available') continue;
    const rooms = (entry.SubRoom || []).filter((room) =>
      Number(room.RoomInfo?.MaxOccupancy) >= request.travelers && room.RoomRates?.Currency === 'CNY' &&
      Number.isFinite(room.RoomRates.TotalPrice) && room.RoomRates.TotalPrice >= 0);
    rooms.sort((a, b) => a.RoomRates.TotalPrice - b.RoomRates.TotalPrice);
    const [room] = rooms;
    if (!room) continue;
    quotes.push({ hotelId: hotel.id, provider: '携程 Trip Partner', stayTotal: room.RoomRates.TotalPrice,
      tax: Number.isFinite(room.RoomRates.TotalTaxFee) ? room.RoomRates.TotalTaxFee : null,
      capacity: Number(room.RoomInfo.MaxOccupancy), room: room.RoomInfo.RoomName || '平台房型',
      cancellation: room.CancellationPolicy?.PolicyType || (room.RulesandRestrictions?.Cancellation?.Refundable === false ? '不可退款' : '请核对平台退改条件'),
      url: room.BookURL, at: new Date().toISOString(), checkIn: request.checkIn, checkOut: request.checkOut, travelers: request.travelers });
  }
  return { quotes, issue: quotes.length ? '携程报价适用于可容纳全团的单间。多人多房需在平台核实。' : '对应住宿没有返回符合本次人数的一间房报价，请到平台核实。' };
}
