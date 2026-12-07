import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';

async function withApp(config, upstream, run) {
  const server = createApp(config, upstream);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}
function post(base, name, input, headers = {}) {
  return fetch(base + '/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(input) });
}

test('网页正常响应，无模型密钥时明确返回不可用', async () => {
  await withApp({}, () => assert.fail('不应请求上游'), async (base) => {
    const site = await fetch(base);
    assert.equal(site.status, 200);
    assert.match(await site.text(), /拾途/u);
    const response = await post(base, 'analyze', { type: 'post', text: '喜欢海边' });
    assert.equal(response.status, 503);
  });
});

test('图片 OCR 和理由解析模型响应，拒绝未授权网页来源', async () => {
  const fake = async (target, options) => {
    assert.match(target, /chat\/completions$/u);
    assert.equal(JSON.parse(options.body).messages[1].content[1].type, 'image_url');
    return Response.json({ choices: [{ message: { content: JSON.stringify({ reasons: ['想看海'], ocr: '沙滩入口', spots: ['测试海滩', '测试海滩'] }) } }] });
  };
  await withApp({ OPENAI_API_KEY: 'test-key' }, fake, async (base) => {
    const image = { type: 'image-text', image: 'data:image/jpeg;base64,YQ==' };
    const denied = await post(base, 'analyze', image, { Origin: 'https://unapproved.example' });
    assert.equal(denied.status, 403);
    const response = await post(base, 'analyze', image);
    assert.deepEqual(await response.json(), { reasons: ['想看海'], ocr: '沙滩入口', spots: ['测试海滩'] });
  });
});

test('高德请求匹配任意城市，并输出可审阅的地点和耗时', async () => {
  const fake = async (url) => {
    if (url.pathname.endsWith('place/text')) {
      assert.equal(url.searchParams.get('region'), '青岛');
      return Response.json({ status: '1', pois: [{ name: url.searchParams.get('keywords'), location: '120,36', adcode: '370202' }] });
    }
    assert.equal(url.pathname, '/v5/direction/transit/integrated');
    assert.equal(url.searchParams.get('city1'), '370202');
    return Response.json({ status: '1', route: { transits: [{ cost: { duration: '1050', transit_fee: '2' } }] } });
  };
  await withApp({ AMAP_KEY: 'test-key' }, fake, async (base) => {
    const response = await post(base, 'route', { city: '青岛', from: '车站', to: '海边', mode: 'transit' });
    assert.deepEqual(await response.json(), { from: '车站', to: '海边', minutes: 18, fare: 2, source: '高德' });
  });
});

test('分析接口返回有原文依据的有序路线，忽略上下文补站和虚构名称', async () => {
  const text = '步行到奥体中心 -> 沿海岸线步行到燕儿岛 -> 打车到阿刁海鲜吃午饭 -> 打车到石老人海水浴场 -> 打车到雕塑公园 -> 打车到小麦岛 -> 步行到海之恋 -> 步行到狗狗乐园 -> 结束第二天';
  const names = ['奥体中心', '燕儿岛', '阿刁海鲜', '石老人海水浴场', '雕塑公园', '小麦岛', '海之恋', '狗狗乐园'];
  const stops = names.map((name, index) => ({ name, evidence: text.split(' -> ')[index], uncertain: name === '海之恋' }));
  const fake = async (_target, options) => {
    const { messages } = JSON.parse(options.body);
    assert.match(messages[0].content, /按真实到访顺序排列/u);
    const input = JSON.parse(messages[1].content[0].text);
    const route = input.text === text ? [
      ...stops, { name: '八大关', evidence: '还推荐八大关' },
      { name: '燕儿岛公园', evidence: stops[1].evidence },
    ] : [];
    return Response.json({ choices: [{ message: { content: JSON.stringify({ route }) } }] });
  };
  await withApp({ OPENAI_API_KEY: 'test-key' }, fake, async (base) => {
    const response = await post(base, 'analyze', { type: 'post', text, context: '还推荐八大关', extractRoute: true });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).route, stops);
    const costs = await post(base, 'analyze', { type: 'post', text: '车费 30 + 餐费 50', extractRoute: true });
    assert.deepEqual((await costs.json()).route, []);
  });
});
