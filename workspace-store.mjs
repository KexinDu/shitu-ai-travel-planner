import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const initial = () => ({ version: 1, materials: [], trips: [], pairs: [], imports: [], operations: [] });
import { normalizeHotelQuote } from './web/hotel-quote.mjs';
import { normalizeExpenses } from './web/expenses.mjs';

import { normalizeManualLodging, normalizeHotelCollection } from './web/hotel-collection.mjs';

import { normalizeRouteSpots } from './web/spot-collection.mjs';

const types = ['post', 'comment', 'image', 'image-text', 'hotel-quote', 'hotel-collection', 'lodging-collection'];
const formats = ['original-file', 'original-link', 'preview-file', 'preview-link', 'crop', 'upload', 'unavailable'];
const imageQuality = { unavailable: 0, 'preview-link': 1, 'preview-file': 2, 'original-link': 3, 'original-file': 4 };
const text = (value, size) => typeof value === 'string' ? value.trim().slice(0, size) : '';
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const keyValid = (value) => typeof value === 'string' && /^[\w.-]{1,160}$/u.test(value) && !['.', '..'].includes(value);
function webUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
function canonical(value) {
  const url = webUrl(value);
  if (!url) return '';
  const parsed = new URL(url);
  const note = /^\/(?:explore|discovery\/item)\/([a-f0-9]{24})\/?$/iu.exec(parsed.pathname);
  return note && /^(?:www\.)?xiaohongshu\.com$/u.test(parsed.hostname) ? 'xhs:' + note[1].toLowerCase() : url;
}

function stableImageKey(item) {
  const url = webUrl(item.originalUrl) || webUrl(item.imageUrl);
  if (!url) return '';
  const address = new URL(url);
  if (!/(?:^|\.)xhscdn\.com$/iu.test(address.hostname)) return '';
  const match = /\/(notes_pre_post|notes)\/([a-z0-9_-]{20,})(?:!|$)/iu.exec(address.pathname);
  return match ? match[1] + '/' + match[2] : '';
}

function sameImage(first, second) {
  if (first.type !== 'image' || second.type !== 'image') return false;
  const note = canonical(first.source);
  if (!note.startsWith('xhs:') || note !== canonical(second.source)) return false;
  if (first.imageFile && first.imageFile === second.imageFile) return true;
  const key = stableImageKey(first);
  return Boolean(key && key === stableImageKey(second));
}

function visibleMaterials(items) {
  const materials = [];
  const aliases = new Map();
  for (const item of items) {
    if (item.deleted) continue;
    const first = materials.find((candidate) => sameImage(candidate, item));
    if (!first) { materials.push(item); continue; }
    aliases.set(item.id, first.id);
  }
  return { materials, aliases };
}

function resolveLinks(links, aliases) {
  const unique = new Map();
  for (const link of links) {
    const materialId = aliases.get(link.materialId) || link.materialId;
    const existing = unique.get(materialId);
    unique.set(materialId, { ...link, materialId, placeId: existing?.placeId || link.placeId,
      required: Boolean(existing?.required || link.required) });
  }
  return [...unique.values()];
}

export function createWorkspaceStore(dir) {
  let tail = Promise.resolve();
  const file = join(dir, 'workspace.json');
  async function read() {
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'));
      if (saved.version !== 1 || ['materials','trips','pairs','imports','operations'].some((key) => !Array.isArray(saved[key]))) throw new Error('格式无效');
      return saved;
    } catch (error) {
      if (error.code === 'ENOENT') return initial();
      throw err('工作台数据无法读取，原文件已保留', 500);
    }
  }
  async function atomic(path, value) {
    const temp = path + '.' + randomUUID() + '.tmp';
    await writeFile(temp, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
    await rename(temp, path);
  }
  async function backup(path, value) {
    const temp = path + '.' + randomUUID() + '.tmp';
    await writeFile(temp, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
    try { await link(temp, path); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    finally { await unlink(temp); }
  }
  function mutate(fn) {
    const task = tail.then(async () => {
      const db = await read();
      await mkdir(dir, { recursive: true });
      const result = await fn(db);
      await atomic(file, db);
      return result;
    });
    tail = task.catch(() => {});
    return task;
  }
  async function snapshot() {
    await tail;
    const db = await read();
    const { materials, aliases } = visibleMaterials(db.materials);
    return { materials, trips: db.trips.map((plan) => ({ ...plan, links: resolveLinks(plan.links, aliases) })) };
  }
  async function material(db, input, allowUpdate = false) {
    if (!input || !types.includes(input.type)) throw err('素材类型无效');
    const hotel = input.type === 'lodging-collection' ? normalizeManualLodging(input.hotel) :
      input.type === 'hotel-collection' ? normalizeHotelCollection(input.hotel) : null;
    if (['hotel-collection', 'lodging-collection'].includes(input.type) && !hotel) throw err('酒店收藏格式无效');
    const quote = input.type === 'hotel-quote' ? normalizeHotelQuote(input.quote) : null;
    if (input.type === 'hotel-quote' && !quote) throw err('酒店报价格式无效');
    const body = quote ? quote.hotel + ' · ' + quote.room : text(input.text, 6000);
    let source = hotel?.source || webUrl(input.source);
    if (quote) {
      if (!source) throw err('酒店报价需要有效来源');
      const address = new URL(source);
      if (address.protocol !== 'https:') throw err('酒店报价需要 HTTPS 来源');
      source = address.origin + address.pathname;
    }
    const imageUrl = webUrl(input.imageUrl);
    const originalUrl = webUrl(input.originalUrl);
    const imageKey = text(input.imageKey, 240);
    const commentId = text(input.commentId, 140);
    let imageKind = formats.includes(input.imageKind) ? input.imageKind : '';
    const binary = typeof input.image === 'string' ? /^data:(image\/(?:jpeg|png|webp|gif|avif));base64,([a-z\d+/=]+)$/iu.exec(input.image) : null;
    if (input.image && (!binary || binary[2].length > 11_200_000)) throw err('无法保存该图片格式或大小', 413);
    if (['image','image-text'].includes(input.type) && !imageKind) imageKind = binary ? 'crop' : imageUrl ? 'preview-link' : 'unavailable';
    if (imageKind === 'original-file' && (!binary || !originalUrl)) throw err('原图文件缺少对应的原图地址');
    if (imageKind === 'original-link' && !originalUrl) throw err('缺少原图地址');
    if (!body && !binary && !imageUrl && !originalUrl && !['image','image-text'].includes(input.type)) throw err('素材没有可保存的内容');
    const payload = binary && Buffer.from(binary[2], 'base64');
    const hash = payload && digest(payload);
    const fingerprintSource = canonical(source);
    const imageIdentity = { type: input.type, source, imageUrl, originalUrl, imageFile: hash };
    const identity = ['image','image-text'].includes(input.type)
      ? stableImageKey(imageIdentity) || imageKey || originalUrl || imageUrl || hash : (commentId ? commentId + '|' : '') + body.replace(/\s+/gu, ' ');
    const fingerprint = !hotel && !quote && fingerprintSource && identity && !(input.sourceNeedsReview && !fingerprintSource.startsWith('xhs:'))
      ? digest(input.type + '|' + fingerprintSource + '|' + identity) : '';
    const captureId = keyValid(input.id) ? input.id : randomUUID();
    async function saveImage() {
      if (!payload) return undefined;
      await mkdir(join(dir, 'images'), { recursive: true });
      await writeFile(join(dir, 'images', hash), payload, { flag: 'wx', mode: 0o600 }).catch((error) => {
        if (error.code !== 'EEXIST') throw error;
      });
      return hash;
    }
    let item = db.materials.find((entry) => entry.id === captureId || entry.captureIds.includes(captureId));
    if (!item && fingerprint) item = db.materials.find((entry) => entry.fingerprint === fingerprint && !entry.deleted);
    if (!item) item = db.materials.find((entry) => !entry.deleted && sameImage(entry, imageIdentity));
    if (item) {
      if (!item.captureIds.includes(captureId)) item.captureIds.push(captureId);
      if (!item.deleted && originalUrl && !item.originalUrl) item.originalUrl = originalUrl;
      if (!item.deleted && !(imageKind === 'original-link' && item.imageFile) &&
          (imageQuality[imageKind] ?? -1) > (imageQuality[item.imageKind] ?? -1)) {
        const imageFile = await saveImage();
        Object.assign(item, { imageKind, imageUrl, originalUrl, status: 'saved',
          ...(imageFile ? { imageFile, mime: binary[1] } : {}) });
      }
      if (allowUpdate && !item.deleted) {
        if (Array.isArray(input.reasons)) item.reasons = input.reasons.map((reason) => text(reason, 100)).filter(Boolean).slice(0, 12);
        if ('spotName' in input) item.spotName = text(input.spotName, 100);
        if ('routeSpots' in input) item.routeSpots = normalizeRouteSpots(input.routeSpots);
        if ('customReason' in input) item.customReason = text(input.customReason, 100);
        if (body && item.type === 'image-text') item.text = body;
        if (source) { item.source = source; item.sourceNeedsReview = Boolean(input.sourceNeedsReview); }
      }
      return { material: item, duplicate: true };
    }
    const id = captureId;
    const imageFile = await saveImage();
    item = { id, captureIds: [captureId], fingerprint, type: input.type, ...(quote ? { quote } : {}), ...(hotel ? { hotel } : {}), text: body, source, sourceNeedsReview: Boolean(input.sourceNeedsReview),
      imageUrl, originalUrl, imageKey, commentId, imageKind, imageFile, mime: binary?.[1], title: text(input.title, 220),
      description: text(input.description, 500), noteContext: text(input.noteContext, 2400), spotName: text(input.spotName, 100),
      ...(Array.isArray(input.routeSpots) ? { routeSpots: normalizeRouteSpots(input.routeSpots) } : {}), created: Number.isFinite(input.created) && input.created > 0 ? input.created : Date.now(),
      reasons: Array.isArray(input.reasons) ? input.reasons.map((reason) => text(reason, 100)).filter(Boolean).slice(0, 12) : [],
      customReason: text(input.customReason, 100), status: imageKind === 'unavailable' ? 'unavailable' : 'saved' };
    db.materials.push(item);
    return { material: item, duplicate: false };
  }
  function trip(db, value, existing) {
    if (!value || typeof value !== 'object' || !value.trip || !value.data || !Array.isArray(value.plans) ||
        !Number.isInteger(value.screen) || value.screen < 0 || value.screen > 3) throw err('旅行计划快照无效');
    const id = existing?.id || (keyValid(value.id) ? value.id : randomUUID());
    const duplicate = db.trips.find((item) => item.id === id);
    if (!existing && duplicate) return duplicate;
    const links = Array.isArray(value.links) ? value.links.flatMap((link) => {
      const item = db.materials.find((entry) => !entry.deleted && (entry.id === link.materialId || entry.captureIds.includes(link.materialId)));
      return item ? [{ materialId: item.id, placeId: text(link.placeId, 160), required: Boolean(link.required) }] : [];
    }) : [];
    const expenses = value.data.expenses ?? existing?.data.expenses;
    let data = value.data;
    if (expenses !== undefined) {
      try { data = { ...data, expenses: normalizeExpenses(expenses) }; }
      catch (error) { throw err(error.message); }
    }
    return { id, name: text(value.name, 120), trip: value.trip, data, plans: value.plans, selected: value.selected || null,
      screen: value.screen, unlocked: Math.max(value.screen, Math.min(3, Number(value.unlocked) || 0)),
      links: resolveLinks(links, visibleMaterials(db.materials).aliases),
      sampleClips: Array.isArray(value.sampleClips) ? value.sampleClips : [], hints: Array.isArray(value.hints) ? value.hints : [],
      conditionDraft: value.conditionDraft && typeof value.conditionDraft === 'object' ? value.conditionDraft : null,
      created: existing?.created || Date.now(), updated: Date.now(), revision: (existing?.revision || 0) + 1 };
  }
  function removeMaterials(ids) {
    if (!Array.isArray(ids) || !ids.length || !ids.every(keyValid)) throw err('素材标识无效');
    const requested = new Set(ids);
    return mutate((db) => {
      const items = db.materials.filter((item) => requested.has(item.id) && !item.deleted);
      if (!items.length) return { ok: true };
      const images = items.filter((item) => item.type === 'image');
      const related = new Set(items.map((item) => item.id));
      for (const candidate of db.materials) {
        if (images.some((image) => sameImage(candidate, image))) related.add(candidate.id);
        if (related.has(candidate.id)) candidate.deleted = true;
      }
      for (const plan of db.trips) {
        const remaining = plan.links.filter((link) => !related.has(link.materialId));
        if (remaining.length !== plan.links.length) {
          plan.links = remaining;
          plan.revision++;
          plan.updated = Date.now();
        }
      }
      return { ok: true };
    });
  }
  return {
    snapshot,
    removeMaterials,
    importLegacy(input) {
      return mutate(async (db) => {
        if (!keyValid(input.importId)) throw err('导入标识无效');
        const previous = db.imports.find((item) => item.id === input.importId);
        if (previous) return { success: 0, duplicate: previous.stats.success + previous.stats.duplicate, failed: 0 };
        await mkdir(join(dir, 'backups'), { recursive: true });
        await backup(join(dir, 'backups', input.importId + '.json'), input);
        const items = Array.isArray(input.materials) ? input.materials : [];
        const stats = { success: 0, duplicate: 0, failed: 0 };
        const links = [];
        for (const clip of items) {
          try {
            const result = await material(db, clip);
            stats[result.duplicate ? 'duplicate' : 'success']++;
            if ((clip.placeId || clip.required) && !result.material.deleted) links.push({ materialId: result.material.id, placeId: clip.placeId, required: clip.required });
          } catch { stats.failed++; }
        }
        if (input.trip) {
          try {
            const legacyId = 'legacy-' + digest(input.importId).slice(0, 24);
            if (db.trips.some((item) => item.id === legacyId)) stats.duplicate++;
            else { db.trips.push(trip(db, { ...input.trip, id: legacyId, links: [...links, ...(input.trip.links || [])] })); stats.success++; }
          } catch { stats.failed++; }
        }
        if (!stats.failed) db.imports.push({ id: input.importId, stats });
        return stats;
      });
    },
    material(input, update, operationId) {
      return mutate(async (db) => {
        if (operationId && db.operations.includes(operationId)) {
          const existing = db.materials.find((entry) => entry.id === input.id || entry.captureIds.includes(input.id));
          return { material: existing, duplicate: true };
        }
        const result = await material(db, input, update);
        if (operationId) db.operations.push(operationId);
        return result;
      });
    },
    patchMaterial(id, changes) {
      return mutate(async (db) => {
        const item = db.materials.find((entry) => entry.id === id && !entry.deleted);
        if (!item) throw err('素材不存在', 404);
        return (await material(db, { ...item, ...changes, id, type: item.type, image: undefined,
          imageKind: item.imageKind === 'original-file' ? 'original-link' : item.imageKind }, true)).material;
      });
    },
    removeMaterial(id) {
      return removeMaterials([id]);
    },
    saveTrip(value, id) {
      return mutate((db) => {
        const existing = id ? db.trips.find((plan) => plan.id === id) : null;
        if (id && !existing) throw err('旅行计划不存在或已删除', 404);
        if (existing && value.revision !== existing.revision) throw err('计划已在其他窗口更新，请重新打开后再修改', 409);
        const result = trip(db, value, existing);
        if (existing) db.trips[db.trips.indexOf(existing)] = result;
        else if (!db.trips.includes(result)) db.trips.push(result);
        return result;
      });
    },
    removeTrip(id) {
      return mutate((db) => { db.trips = db.trips.filter((item) => item.id !== id); return { ok: true }; });
    },
    async image(id) {
      const item = (await snapshot()).materials.find((entry) => entry.id === id && entry.imageFile);
      if (!item || !/^[a-f0-9]{64}$/u.test(item.imageFile)) throw err('图片文件不存在', 404);
      return { mime: item.mime, data: await readFile(join(dir, 'images', item.imageFile)) };
    },
    addPair(token, origin) {
      return mutate((db) => { db.pairs.push({ hash: digest(token), origin }); });
    },
    async hasPair(token, origin) {
      if (!/^[a-f0-9]{64}$/u.test(token || '')) return false;
      await tail;
      return (await read()).pairs.some((pair) => pair.hash === digest(token) && (!origin || pair.origin === origin));
    },
  };
}
