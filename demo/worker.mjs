import { journeyMap } from '../map-provider.mjs';
import { openJourneyMap } from '../open-journey-map.mjs';
import { qingdaoDemo } from '../web/qingdao-demo.mjs';
import roads from './road-sample.json' with { type: 'json' };

const pathKey = (from, to) => JSON.stringify([from, to]);
const roadShapes = new Map(roads.map(({ start, end, coordinates }) => [pathKey(start, end), coordinates]));

function reply(payload, status = 200, cacheControl = 'no-store') {
  return Response.json(payload, { status, headers: { 'Cache-Control': cacheControl, 'X-Content-Type-Options': 'nosniff' } });
}

async function readMapRequest(request) {
  if (!/^application\/json(?:\s*;|$)/iu.test(request.headers.get('Content-Type') || '')) {
    throw Object.assign(new Error('需要 JSON 请求'), { status: 415 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body || []) {
    size += chunk.byteLength;
    if (size > 32768) throw Object.assign(new Error('地图请求过大'), { status: 413 });
    chunks.push(chunk);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
  const input = JSON.parse(new TextDecoder().decode(data));
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('地图请求格式无效');
  return input;
}

async function previewMap(input) {
  const result = await openJourneyMap({ ...input, routes: [] });
  const positions = new Map(result.points.map(({ id, coordinates }) => [id, coordinates]));
  const paths = input.routes.flatMap(({ key, from, to, mode }) => {
    if (!['打车', '自驾'].includes(mode) || from === to) return [];
    const shape = roadShapes.get(pathKey(positions.get(from), positions.get(to)));
    return shape ? [{ key, from, to, crs: 'WGS84', sections: [shape] }] : [];
  });
  return { ...result, paths, routeSource: '预置 OSRM 算路 · © OpenStreetMap contributors' };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const origin = request.headers.get('Origin');
    if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
      return reply({ error: '演示接口仅供本站使用。' }, 403);
    }
    if (url.pathname === '/api/demo' && request.method === 'GET') {
      const plan = qingdaoDemo();
      plan.name = '青岛 · 精选行程案例';
      return reply({ mode: 'public-demo', plan }, 200, 'public, max-age=300');
    }
    if (url.pathname === '/api/journey-map' && request.method === 'POST') {
      try {
        const input = await readMapRequest(request);
        return reply(await journeyMap({ ...input, allowOpenMap: true, provider: 'osm' }, {}, null, previewMap));
      } catch (error) {
        return reply({ error: error.status ? error.message : '地图请求格式无效。' }, error.status || 400);
      }
    }
    return reply({ error: '公开演示仅提供案例与地图接口。' }, 404);
  },
};
