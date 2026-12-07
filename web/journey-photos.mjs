const commons = 'https://commons.wikimedia.org/wiki/File:';
const license = 'https://creativecommons.org/licenses/by-sa/4.0/';
const qingdaoPhotos = new Map([
  ['太清宫', {
    src: './journey-photos/taiqing-palace.jpg',
    credit: 'Taijiqigong / Wikimedia Commons', source: commons + 'Taiqing_Tempel_Laoshan,_China,_Qingdao.jpg', license,
  }],
  ['第二海水浴场', {
    src: './journey-photos/second-bathing-beach.jpg',
    credit: 'Windmemories / Wikimedia Commons', source: commons + '20240729_Qingdao_No._2_Beach_01.jpg', license,
  }],
  ['青岛啤酒博物馆', {
    src: './journey-photos/beer-museum.jpg',
    credit: 'Steven Sun / Wikimedia Commons', source: commons + 'Tsingtao_Brewery_Museum_20210710_173810.jpg', license,
  }],
  ['第三海水浴场', {
    src: './journey-photos/third-bathing-beach.jpg',
    credit: 'Antigng / Wikimedia Commons', source: commons + '青岛第三海水浴场.jpg', license,
  }],
  ['青岛北站', {
    src: './journey-photos/north-railway-station.jpg',
    credit: 'Mark wyld / Wikimedia Commons', source: commons + 'Qingdao_China_North_Train_Station.jpg', license,
  }],
  ['八大关', {
    src: './journey-photos/badaguan-huashilou.jpg', subject: '八大关 · 花石楼',
    credit: 'Gisling / Wikimedia Commons', source: commons + '青岛八大关花石楼.jpg',
    license: 'https://creativecommons.org/licenses/by-sa/3.0/',
  }],
]);

export function licensedPlacePhoto(place) {
  const photo = place?.photo;
  return photo?.src && photo.source && photo.license && photo.credit ? photo : null;
}

export function journeyPhoto(city, place) {
  const attributed = licensedPlacePhoto(place);
  if (attributed) return attributed;
  if (/^(?:山东省?\s*)?青岛市?$/u.test(city.trim())) return qingdaoPhotos.get(place.name) || null;
  return null;
}
