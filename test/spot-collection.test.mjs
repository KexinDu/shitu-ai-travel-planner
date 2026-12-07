import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectedSpotNames } from '../web/spot-collection.mjs';

test('无需模型即可识别第二海水浴场并按选区顺序拆解路线', () => {
  const names = ['第二海水浴场', '八大关', '天主教堂'];
  assert.deepEqual(selectedSpotNames(names[0]), [names[0]]);
  assert.deepEqual(selectedSpotNames('Day 4：' + names.join('＋')), names);
  assert.deepEqual(selectedSpotNames(names.join('到')), names);
  assert.deepEqual(selectedSpotNames(names.join(' → ')), names);
  assert.deepEqual(selectedSpotNames('从八大关打车20分钟到天主教堂'), []);
  assert.deepEqual(selectedSpotNames('总花销200＋120'), []);
});

test('路线标题换行、交通描述和活动备注不影响箭头路线的站点顺序', () => {
  const titled = '崂山一日游「太清线路联票(不含巨峰)」\n太清广场→太清宫→垭口→青山渔村';
  assert.deepEqual(selectedSpotNames(titled), ['太清广场', '太清宫', '垭口', '青山渔村']);
  const described = '步行到柴劈院锅贴吃早饭-> 打车到八大关 -> 晃悠到第二海水浴场，赶海半小时 ，收货2只海葵 ->  打车到开海吃午饭 -> 步行到第三海水浴场，挖沙并试图寻找猫眼螺 -> 打车到青岛啤酒博物馆，两杯啤酒下肚 ->';
  assert.deepEqual(selectedSpotNames(described), [
    '柴劈院锅贴', '八大关', '第二海水浴场', '开海', '第三海水浴场', '青岛啤酒博物馆',
  ]);
  assert.deepEqual(selectedSpotNames('Day2—9点民宿出发 -> 沿海岸线步行到燕儿岛 -> 打车到石老人海水浴场 -> 结束第二天'),
    ['燕儿岛', '石老人海水浴场']);
  assert.deepEqual(selectedSpotNames('车费30元 -> 餐费50元'), []);
});
