const osm = (way) => 'https://www.openstreetmap.org/way/' + way;
const amap = '用户整理的高德地点记录';
const nameKey = (value) => typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/gu, '') : '';
export const reviewedCityKey = (value) => nameKey(value).replace(/^山东省?/u, '').replace(/市$/u, '');
const qingdaoDistrict = /^(崂山区|市南区|市北区|李沧区|黄岛区|即墨区|城阳区)[·，,]?/u;

function record(id, name, locationType, district, {
  coordinates = [null, null], coordinateSystem = null, source, verificationStatus, address,
  aliases = [], addressTerms = [], reason,
}) {
  const [longitude, latitude] = coordinates;
  return Object.freeze({ id, name, city: '青岛', locationType, district, longitude, latitude, coordinateSystem,
    source, verificationStatus, address, aliases: Object.freeze(aliases), addressTerms: Object.freeze(addressTerms), reason });
}

function verified(id, name, locationType, district, coordinates, source, address, aliases, addressTerms) {
  return record(id, name, locationType, district, { coordinates, coordinateSystem: 'WGS84',
    source, verificationStatus: 'verified', address, aliases, addressTerms });
}

function reference(id, name, locationType, district, coordinates) {
  return record(id, name, locationType, district, {
    coordinates, coordinateSystem: 'GCJ-02', source: amap, verificationStatus: 'reference',
  });
}

function pending(id, name, locationType, district, reason, options = {}) {
  return record(id, name, locationType, district, {
    source: '用户整理的地点资料', verificationStatus: 'pending', reason, ...options,
  });
}

export const placeRecords = Object.freeze([
  verified('taiqing-palace', '太清宫', 'scenic-site', '崂山区', [120.67167, 36.14026], osm(483715788),
    '崂山区 · 崂山风景区太清宫', ['崂山太清宫'], ['崂山风景区']),
  verified('badaguan', '八大关', 'scenic-area', '市南区', [120.34583, 36.05343], osm(814256063),
    '市南区 · 八大关景区', ['八大关景区', '八大关风景区']),
  verified('second-beach', '第二海水浴场', 'beach', '市南区', [120.34523, 36.04994], osm(241099262),
    '市南区 · 太平湾', ['青岛第二海水浴场'], ['山海关路6号', '太平湾']),
  verified('third-beach', '第三海水浴场', 'beach', '市南区', [120.36114, 36.05028], osm(241099264),
    '市南区 · 太平角', ['青岛第三海水浴场'], ['太平角']),
  verified('beer-museum', '青岛啤酒博物馆', 'museum', '市北区', [120.34198, 36.07897], osm(554250276),
    '市北区 · 登州路56号', [], ['登州路56号']),
  verified('qingdao-north', '青岛北站', 'railway-station', '李沧区', [120.369344, 36.169314],
    'https://zh.wikipedia.org/wiki/青岛北站', '李沧区 · 振华路街道国铁青岛北站', ['国铁青岛北站'], ['振华路街道']),

  reference('taiqing-palace', '太清宫', 'scenic-site', '崂山区', [120.676304, 36.140167]),
  reference('qingshan-village', '青山村', 'settlement', '崂山区', [120.687323, 36.158016]),
  reference('qingshan-arch', '青山渔村牌坊', 'gate', '崂山区', [120.683696, 36.145928]),
  reference('yakou', '垭口', 'toponym', '崂山区', [120.680415, 36.146867]),
  reference('badaguan-entrance-area', '八大关景区入口附近', 'entrance-area', '市南区', [120.350903, 36.053625]),
  reference('second-beach', '第二海水浴场', 'beach', '市南区', [120.352169, 36.050649]),
  reference('third-beach', '第三海水浴场', 'beach', '市南区', [120.365486, 36.050451]),
  reference('beer-museum', '青岛啤酒博物馆', 'museum', '市北区', [120.347318, 36.079106]),
  reference('qingdao-north', '青岛北站', 'railway-station', '李沧区', [120.375693, 36.168977]),
  reference('pichai-shenyang-road', '劈柴院锅贴（沈阳路店）', 'restaurant-branch', null, [120.355052, 36.090759]),
  reference('pichai-northeast-gate', '劈柴院东北门', 'gate', null, [120.318327, 36.071316]),
  reference('kaihai-badaguan', '开海·八大关店', 'restaurant-branch', null, [120.368784, 36.058707]),
  reference('kaihai-shilaoren', '开海·石老人店', 'restaurant-branch', null, [120.474266, 36.107044]),
  reference('kaihai-mixc', '开海·万象城店', 'restaurant-branch', null, [120.377679, 36.067305]),
  reference('huashi-villa', '花石楼', 'building', '市南区', [120.353492, 36.050238]),

  pending('qingshan-visit', '青山渔村', 'settlement', '崂山区', '请确认计划到访的村内位置或入口。', { aliases: ['崂山青山渔村'] }),
  pending('yakou', '垭口', 'toponym', '崂山区', '已有地名记录，具体游览入口待确认。', { aliases: ['崂山垭口'] }),
  pending('pichai-branch', '劈柴院锅贴', 'restaurant', null, '请确认是沈阳路店还是老城区劈柴院街区的门店。', { aliases: ['柴劈院锅贴'] }),
  pending('kaihai-branch', '开海', 'restaurant', null, '请确认具体门店。', { aliases: ['开海红岛海鲜虾水饺'] }),
  pending('anmanshi-entrance', '青岛安缦仕酒店', 'hotel-entrance', '市北区', '酒店地址已记录，建筑入口坐标待核实。', {
    address: '市北区南京路393号6号楼',
    source: 'https://us.trip.com/hotels/qingdao-hotel-detail-134185825/qing-dao-an-man-shi-jiu-dian/',
  }),
  pending('vienna-yinzhu-entrance', '维也纳国际酒店（青岛西海岸隐珠地铁站店）', 'hotel-entrance', '黄岛区', '酒店地址已记录，建筑入口坐标待核实。', {
    address: '黄岛区金晖路167号1栋',
    source: 'https://us.trip.com/hotels/qingdao-hotel-detail-108834132/hotel/',
  }),
]);

export function reviewedPlace(city, { name, kind, address }) {
  const key = nameKey(name);
  const matches = placeRecords.filter((item) => item.city === reviewedCityKey(city) &&
    [item.name, ...item.aliases].some((label) => nameKey(label) === key));
  if (!matches.length) return null;
  const place = matches.find(({ verificationStatus }) => verificationStatus === 'verified');
  if (!place) return { reason: matches.find(({ reason }) => reason)?.reason || '已有地图参考记录，实际到访点待核实。' };
  const cityAddress = nameKey(address).replace(/^(?:山东省?)?(?:青岛市?)?/u, '');
  const district = cityAddress.match(qingdaoDistrict)?.[1];
  const locality = cityAddress.replace(qingdaoDistrict, '');
  const addressMatches = !address || (typeof address === 'string' &&
    (!district || district === place.district) && (!locality || [place.name, ...place.aliases, ...place.addressTerms]
      .some((term) => nameKey(term) === locality)));
  if (kind === 'stay' || !addressMatches) return { reason: '行程地点类型或地址与已核实的记录不一致。' };
  return { place, amapReference: placeRecords.find((item) => item.id === place.id && item.coordinateSystem === 'GCJ-02') };
}
