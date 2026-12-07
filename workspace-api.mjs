import { randomBytes } from 'node:crypto';
import { createWorkspaceStore } from './workspace-store.mjs';

const extensionPattern = /^chrome-extension:\/\/[a-p]{32}$/u;
const localHost = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/u;
const serviceVersion = '1.5.2';

export function createWorkspaceApi(folder, { json, body }) {
  const store = createWorkspaceStore(folder);
  const codes = new Map();
  return async function workspace(request, response, path) {
    if (!/^\/api\/(workspace(?:\/|$)|materials(?:\/|$)|trips(?:\/|$))/u.test(path)) return false;
    const origin = request.headers.origin || '';
    const host = request.headers.host || '';
    const cross = extensionPattern.test(origin);
    const same = origin === 'http://' + host;
    const peer = request.socket.remoteAddress;
    const token = /^Bearer ([a-f0-9]{64})$/u.exec(request.headers.authorization || '')?.[1];
    const method = request.method;
    const route = path.split('/').slice(2);
    const [kind, id, extra] = route;
    const fail = (status, error, code) => json(response, status, { error, ...(code ? { code } : {}) });
    if (!localHost.test(host) || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer) ||
        (origin && !same && !cross) || request.headers['sec-fetch-site'] === 'cross-site' && !cross && !token) {
      fail(403, '工作台仅允许本机网页或已配对扩展'); return true;
    }
    if (cross) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      response.setHeader('Vary', 'Origin');
    }
    response.setHeader('X-Travel-Workspace', serviceVersion);
    if (method === 'OPTIONS') { response.writeHead(cross ? 204 : 403); response.end(); return true; }
    try {
      const pairing = path === '/api/workspace/pair';
      const connection = path === '/api/workspace/connection' && method === 'GET';
      const tripNights = path === '/api/workspace/trip-nights' && method === 'GET';
      const extensionRoute = connection || tripNights || method === 'POST' && (path === '/api/materials' || path === '/api/workspace/import');
      const authenticated = await store.hasPair(token, cross ? origin : '');
      const browserRead = method === 'GET' && (same || (!origin && request.headers['sec-fetch-site'] === 'same-origin'));
      if (extensionRoute && token && !authenticated && (!origin || cross)) {
        fail(403, '配对凭证无效，请重新配对', 'PAIRING_INVALID'); return true;
      }
      if (!(same || browserRead || (extensionRoute && authenticated) || (pairing && cross && method === 'POST'))) {
        fail(403, '请从本机工作台操作或先配对扩展'); return true;
      }
      let input = {};
      if (method === 'POST' || method === 'PATCH' || method === 'DELETE') {
        if (!/^application\/json(?:\s*;.*)?$/iu.test(request.headers['content-type'] || '')) { fail(415, '需要 JSON 请求'); return true; }
        input = await body(request, 17_000_000);
        if (!input || typeof input !== 'object' || Array.isArray(input)) { fail(400, '无效请求'); return true; }
      }
      if (connection) {
        if (!authenticated) { fail(403, '配对凭证无效，请重新配对', 'PAIRING_INVALID'); return true; }
        json(response, 200, { connected: true, version: serviceVersion });
      } else if (tripNights) {
        if (!authenticated) { fail(403, '请先连接采集插件'); return true; }
        const { trips } = await store.snapshot();
        const upcoming = trips.sort((a, b) => b.updated - a.updated).find(({ trip }) =>
          /^\d{4}-\d{2}-\d{2}$/u.test(trip.start) && Number.isInteger(trip.days) && trip.days > 1 && trip.days <= 90 &&
          Number.isFinite(Date.parse(trip.start)));
        const nights = upcoming ? Array.from({ length: upcoming.trip.days - 1 }, (_, index) =>
          new Date(Date.parse(upcoming.trip.start) + index * 86400000).toISOString().slice(0, 10)) : [];
        json(response, 200, { nights });
      } else if (pairing && method === 'POST' && same) {
        for (const [key, expiry] of codes) if (expiry <= Date.now()) codes.delete(key);
        if (codes.size >= 20) codes.delete(codes.keys().next().value);
        const code = randomBytes(6).toString('hex').toUpperCase();
        codes.set(code, Date.now() + 5 * 60_000);
        json(response, 200, { code });
      } else if (pairing && method === 'POST' && cross) {
        const code = typeof input.code === 'string' ? input.code.toUpperCase().trim() : '';
        if (!(codes.get(code) > Date.now())) { fail(403, '配对码无效或已过期'); return true; }
        codes.delete(code);
        const key = randomBytes(32).toString('hex');
        await store.addPair(key, origin);
        json(response, 200, { token: key });
      } else if (path === '/api/workspace' && method === 'GET') json(response, 200, await store.snapshot());
      else if (path === '/api/workspace/import' && method === 'POST') json(response, 200, await store.importLegacy(input));
      else if (path === '/api/materials' && method === 'POST') json(response, 200,
        await store.material(input.material || input, authenticated && input.update === true, typeof input.operationId === 'string' ? input.operationId.slice(0, 150) : ''));
      else if (kind === 'materials' && id && method === 'GET' && extra === 'image' && route.length === 3) {
        const image = await store.image(id);
        response.writeHead(200, { 'Content-Type': image.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
        response.end(image.data);
      } else if (kind === 'materials' && id && route.length === 2 && method === 'PATCH') json(response, 200, await store.patchMaterial(id, input));
      else if (path === '/api/materials' && method === 'DELETE') json(response, 200, await store.removeMaterials(input.ids));
      else if (kind === 'materials' && id && route.length === 2 && method === 'DELETE') json(response, 200, await store.removeMaterial(id));
      else if (path === '/api/trips' && method === 'POST') json(response, 200, await store.saveTrip(input));
      else if (kind === 'trips' && id && route.length === 2 && method === 'PATCH') json(response, 200, await store.saveTrip(input, id));
      else if (kind === 'trips' && id && route.length === 2 && method === 'DELETE') json(response, 200, await store.removeTrip(id));
      else fail(404, '工作台接口不存在');
    } catch (error) {
      fail(error.status || 500, error.status ? error.message : '工作台读写失败，请重试');
    }
    return true;
  };
}
