import { normalizeHotelCollection } from './app/hotel-collection.mjs';
import { requestWorkspace, listCaptures, recordCapture, flush, pairWorkspace, refreshConnection } from './sync.mjs';
import { captureImage } from './media.mjs';

const sites = ['https://www.xiaohongshu.com/*', 'https://xiaohongshu.com/*'];
const recentImages = new Map();
const recentText = new Map();
const alarmName = 'sync-workbench';
async function ensureAlarm() {
  if (!(await chrome.alarms.get(alarmName))) await chrome.alarms.create(alarmName, { periodInMinutes: 1 });
}
chrome.runtime.onStartup.addListener(() => { void ensureAlarm(); void flush(); });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === alarmName) void refreshConnection();
});

chrome.runtime.onInstalled.addListener(() => {
  void ensureAlarm();
  void flush();
  chrome.contextMenus.removeAll(() => {
    for (const [id, title, context] of [
      ['post', '拾途 · 收藏笔记正文', 'selection'],
      ['comment', '拾途 · 收藏评论文字', 'selection'],
      ['image', '拾途 · 收藏笔记图片', 'image'],
      ['image-text', '拾途 · 框选图片里的文字', 'page'],
    ]) chrome.contextMenus.create({ id, title, contexts: [context], documentUrlPatterns: sites });
  });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const source = info.pageUrl || tab?.url;
  if (!tab?.id || !isNoteSite(source)) return;
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  if (info.menuItemId === 'image') {
    const recent = recentImages.get(tab.id);
    const matching = recent && Date.now() - recent.at < 15000 && recent.page === source &&
      (!info.srcUrl || recent.clip.imageUrl === info.srcUrl || recent.clip.originalUrl === info.srcUrl || recent.clip.displayUrl === info.srcUrl);
    const candidate = matching ? recent.clip : { imageUrl: info.srcUrl, source };
    recentImages.delete(tab.id);
    saveImage(candidate, source).catch(report);
    return;
  }
  if (info.menuItemId === 'image-text') {
    startCapture(tab.id, source, info.menuItemId, info.srcUrl).catch(report);
    return;
  }
  if (info.selectionText) {
    const recent = recentText.get(tab.id);
    const quote = info.selectionText.trim().slice(0, 6000);
    const snapshot = recent && Date.now() - recent.at < 15000 && recent.page === source && recent.clip.text === quote ? recent.clip : null;
    recentText.delete(tab.id);
    const noteSource = isNoteSite(snapshot?.source) ? snapshot.source : source;
    addClip({ ...snapshot, type: info.menuItemId, text: quote, source: noteSource, ...noteCheck(noteSource) }).catch(report);
  }
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('panel.html') &&
      ['workbench-ready', 'pair-workbench', 'flush-workbench', 'edit-capture'].includes(message.type)) {
    if (message.type === 'workbench-ready') {
      respond({ ok: true, version: chrome.runtime.getManifest().version });
      return false;
    }
    const action = message.type === 'pair-workbench' ? () => pairWorkspace(message.code) :
      message.type === 'flush-workbench' ? refreshConnection : () => recordCapture(message.clip, true);
    Promise.resolve().then(action).then(() => respond({ ok: true }), (error) => respond({ ok: false, error: error.message }));
    return true;
  }
  if (sender.id === chrome.runtime.id && sender.tab && /^https:\/\/hotels\.ctrip\.com\//u.test(sender.url || '') &&
      ['ctrip-known-hotel', 'ctrip-save-hotel'].includes(message.type)) {
    const action = async () => {
      if (message.type === 'ctrip-known-hotel') {
        const clips = await listCaptures();
        const entry = clips.find((clip) => clip.hotel?.hotelId === message.hotelId);
        const { workspaceToken } = await chrome.storage.local.get('workspaceToken');
        const calendar = workspaceToken ? await requestWorkspace('/api/workspace/trip-nights', undefined, workspaceToken, 'GET').catch(() => null) : null;
        return { firstNight: entry?.hotel?.firstNight || '', lastNight: entry?.hotel?.lastNight || '', nights: calendar?.nights || [] };
      }
      const hotel = normalizeHotelCollection(message.item?.hotelId ? message.item : { ...message.item, source: sender.url });
      if (!hotel) throw new Error('酒店信息无效');
      await recordCapture({ type: 'hotel-collection', text: hotel.text, title: hotel.name, source: hotel.source, hotel });
      return {};
    };
    action().then((result) => respond({ ok: true, ...result }), (error) => respond({ ok: false, error: error.message }));
    return true;
  }
  if (message.type === 'remember-text' && sender.tab?.id && isNoteSite(sender.url) && message.clip) {
    recentText.set(sender.tab.id, { clip: message.clip, at: Date.now(), page: sender.url });
    return false;
  }
  if (sender.tab?.id && isNoteSite(sender.url) && ['save-image', 'remember-image'].includes(message.type)) {
    if (!message.clip || typeof message.clip !== 'object') return false;
    if (message.type === 'remember-image') {
      recentImages.set(sender.tab.id, { clip: message.clip, at: Date.now(), page: sender.url });
      return false;
    }
    chrome.sidePanel.open({ windowId: sender.tab.windowId }).catch(() => {});
    saveImage(message.clip, sender.url).then((item) => respond({ ok: true, message: ({
      'original-file': '原图已存，等待同步', 'preview-file': '预览图片已存', 'original-link': '仅已存原图链接',
      unavailable: '图片获取失败，已记录来源',
    })[item.imageKind] }), (error) => { void report(error); respond({ ok: false, error: error.message }); });
    return true;
  }
  if (message.type === 'save-selection' && sender.tab?.id && isNoteSite(sender.url)) {
    const { clip } = message;
    if (!clip || !['post', 'comment'].includes(clip.type) || typeof clip.text !== 'string' || !clip.text.trim()) return false;
    const source = isNoteSite(clip.source) ? clip.source : sender.url;
    chrome.sidePanel.open({ windowId: sender.tab.windowId }).catch(() => {});
    addClip({ type: clip.type, text: clip.text.trim().slice(0, 6000), title: clip.title, noteContext: clip.noteContext, source, ...noteCheck(source) })
      .then(() => respond({ ok: true }), (error) => { report(error); respond({ ok: false }); });
    return true;
  }
  if (message.type === 'begin-capture' && sender.url?.startsWith(chrome.runtime.getURL(''))) {
    startCapture(message.tabId, message.source, message.clipType).then(() => respond({ ok: true }), (error) => respond({ error: error.message }));
    return true;
  }
  if (message.type !== 'crop-capture' || !sender.tab || !isNoteSite(sender.tab.url)) return false;
  saveCrop(message, sender.tab).then(() => respond({ ok: true }), (error) => {
    report(error);
    respond({ error: error.message });
  });
  return true;
});

function isNoteSite(url) {
  try { return ['xiaohongshu.com', 'www.xiaohongshu.com'].includes(new URL(url).hostname); }
  catch { return false; }
}

function noteCheck(source) {
  return { sourceNeedsReview: !/\/(explore|discovery\/item)\/[^/?#]+/u.test(source) };
}

async function report(error) {
  await chrome.storage.local.set({ captureError: error.message });
}

async function addClip(fields) {
  return recordCapture(fields);
}

async function saveImage(input, fallbackSource) {
  const source = isNoteSite(input.source) ? input.source : fallbackSource;
  return addClip({ ...await captureImage(input), source, ...noteCheck(source) });
}

async function startCapture(tabId, source, clipType, srcUrl) {
  if (!isNoteSite(source) || !['image', 'image-text'].includes(clipType)) throw new Error('请在小红书桌面网页版的笔记内操作');
  await chrome.scripting.executeScript({ target: { tabId }, func: captureOverlay, args: [clipType, srcUrl || null] });
}

async function saveCrop({ rect, viewport, clipType }, tab) {
  if (!['image', 'image-text'].includes(clipType) || rect.width < 10 || rect.height < 10) throw new Error('请选择有效的图片区域');
  const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (active?.id !== tab.id) throw new Error('截图时请停留在原笔记');
  const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 90 });
  const bitmap = await createImageBitmap(await (await fetch(screenshot)).blob());
  const sx = bitmap.width / viewport.width;
  const sy = bitmap.height / viewport.height;
  const scale = Math.min(1, 1200 / Math.max(rect.width * sx, rect.height * sy));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(rect.width * sx * scale)), Math.max(1, Math.round(rect.height * sy * scale)));
  canvas.getContext('2d').drawImage(bitmap, rect.x * sx, rect.y * sy, rect.width * sx, rect.height * sy, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.80 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  await addClip({ type: clipType, imageKind: 'crop', source: tab.url, ...noteCheck(tab.url), image: 'data:image/jpeg;base64,' + btoa(binary) });
}

function captureOverlay(clipType, srcUrl) {
  if (document.getElementById('travel-capture-overlay')) return;
  const overlay = document.createElement('div');
  overlay.id = 'travel-capture-overlay';
  Object.assign(overlay.style, { position: 'fixed', inset: '0', zIndex: '2147483647', cursor: 'crosshair', background: '#15221e55', touchAction: 'none' });
  const hint = document.createElement('div');
  Object.assign(hint.style, { position: 'absolute', top: '12px', left: '12px', padding: '8px 12px', background: '#fff', color: '#17392d', pointerEvents: 'none' });
  hint.textContent = '拖动选取图片区域 · Esc 取消';
  const box = document.createElement('div');
  Object.assign(box.style, { position: 'absolute', border: '2px solid #fff', pointerEvents: 'none', display: 'none' });
  overlay.append(hint, box);
  let start;
  function close() {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  }
  function onKey(event) {
    if (event.key === 'Escape') close();
  }
  function save(rect) {
    close();
    if (rect.width < 10 || rect.height < 10) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    requestAnimationFrame(() => requestAnimationFrame(() => {
      chrome.runtime.sendMessage({ type: 'crop-capture', rect, viewport, clipType }).catch(() => {});
    }));
  }
  if (srcUrl) {
    const image = [...document.images].filter((element) => (element.currentSrc || element.src) === srcUrl)
      .map((element) => element.getBoundingClientRect()).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (image && image.left >= 0 && image.top >= 0 && image.right <= innerWidth && image.bottom <= innerHeight && image.width >= 10 && image.height >= 10) {
      save({ x: image.left, y: image.top, width: image.width, height: image.height });
      return;
    }
  }
  const bounds = (event) => ({ x: Math.min(event.clientX, start.x), y: Math.min(event.clientY, start.y), width: Math.abs(event.clientX - start.x), height: Math.abs(event.clientY - start.y) });
  overlay.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    start = { x: event.clientX, y: event.clientY };
    overlay.setPointerCapture(event.pointerId);
  });
  overlay.addEventListener('pointermove', (event) => {
    if (!start) return;
    const rect = bounds(event);
    Object.assign(box.style, { display: 'block', left: rect.x + 'px', top: rect.y + 'px', width: rect.width + 'px', height: rect.height + 'px' });
  });
  overlay.addEventListener('pointerup', (event) => { if (start) save(bounds(event)); });
  overlay.addEventListener('pointercancel', close);
  document.addEventListener('keydown', onKey, true);
  document.documentElement.append(overlay);
}
