import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('携程列表卡片没有普通链接时，使用结构化酒店 ID 或跳转属性', () => {
  const script = readFileSync(new URL('../extension/ctrip-selection.js', import.meta.url), 'utf8');
  const helpers = script.slice(script.indexOf('  function hotelById('), script.indexOf('  const nameKey'));
  const markerHotel = runInNewContext(helpers + '\nmarkerHotel', {
    URL, location: { href: 'https://hotels.ctrip.com/hotel/qingdao7/' },
  });
  const marker = (attributes) => ({ getAttribute: (name) => attributes[name] || null });
  const hotel = '108834132';
  assert.equal(markerHotel(marker({ 'data-hotel-id': hotel })).source, 'https://hotels.ctrip.com/hotels/108834132.html');
  assert.equal(markerHotel(marker({ 'data-url': 'https://m.ctrip.com/html5/hotel/hoteldetail/108834132.html' })).id, hotel);
  assert.equal(markerHotel(marker({ 'data-href': '/hotelDetail?hotelId=108834132' })).id, hotel);
  assert.equal(markerHotel(marker({ 'data-hotel-id': '5', href: '/hotels/6.html' })), null);
  assert.equal(markerHotel(marker({ href: 'https://example.com/hotels/108834132.html' })), null);
});

test('带日期和 hotelId 的携程详情页直接识别酒店，普通推荐价标记不阻断归属', () => {
  const script = readFileSync(new URL('../extension/ctrip-selection.js', import.meta.url), 'utf8');
  const helpers = script.slice(script.indexOf('  function hotelById('), script.indexOf('  const roomTitle'));
  const location = new URL('https://hotels.ctrip.com/hotels/detail/?cityId=7&hotelId=108834132&checkIn=2026-12-04&checkOut=2026-12-05&adult=1&crn=1');
  const document = {
    title: '维也纳国际酒店(青岛西海岸隐珠地铁站店)预订价格,联系电话位置地址〖携程酒店〗',
    querySelector: () => null,
  };
  const context = runInNewContext(helpers + '\ncontext', { URL, location, document });
  const price = {
    closest: (selector) => selector.startsWith('tr,') ? {} : selector.includes('[class*="recommend" i]') ? {} : null,
  };
  assert.equal(context(price).id, '108834132');
  assert.equal(context(price).name, '维也纳国际酒店(青岛西海岸隐珠地铁站店)');
});


test('只选 201 的前两位或后两位时识别为不完整报价', () => {
  const script = readFileSync(new URL('../extension/ctrip-selection.js', import.meta.url), 'utf8');
  const helper = script.slice(script.indexOf('  function partialPrice('), script.indexOf('  function completedName('));
  const partialPrice = runInNewContext(helper + '\npartialPrice');
  const node = { nodeType: 3, textContent: '¥201' };
  const partial = (startOffset, endOffset) => partialPrice(
    { startContainer: node, endContainer: node, startOffset, endOffset },
    node.textContent.slice(startOffset, endOffset),
  );
  assert.equal(partial(1, 3), true);
  assert.equal(partial(2, 4), true);
  assert.equal(partial(1, 4), false);
});
