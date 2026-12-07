import { load } from './app/storage.mjs';
import { listCaptures, recordCapture, workspaceUrl } from './sync.mjs';
import { clipTypes } from './app/destinations.mjs';
import { showReasons } from './app/reasons.mjs';
import { node } from './app/dom.mjs';

import { openHotelQuote } from './hotel-quote.mjs';

const list = document.querySelector('#clips');
const status = document.querySelector('#status');
const dialog = document.querySelector('#reason');
const body = document.querySelector('#reason-body');
let pending;
let lastOpened;
const staleMessage = '扩展后台版本未更新。请在浏览器扩展管理页重新加载拾途，再关闭并重开侧栏。';

async function background(type, data = {}) {
  let result;
  try { result = await chrome.runtime.sendMessage({ type, ...data }); }
  catch (cause) { throw new Error(staleMessage, { cause }); }
  if (!result?.ok) throw new Error(result?.error || staleMessage);
  return result;
}

async function display() {
  const clips = await listCaptures();
  const { workspaceToken, workspaceConnection, syncError, workspaceImportStats, captureError } =
    await chrome.storage.local.get(['workspaceToken', 'workspaceConnection', 'syncError', 'workspaceImportStats', 'captureError']);
  document.querySelector('#pair').hidden = Boolean(workspaceToken) && workspaceConnection !== 'invalid';
  const connection = !workspaceToken ? '未配对' : ({
    connected: '已授权，已连接本机 4174', offline: '已授权，工作台暂不可用', invalid: '配对凭证失效，请重新配对',
    blocked: '已授权，请检查本机服务访问权限',
  })[workspaceConnection] || '正在验证已保存的配对';
  status.textContent = [connection, captureError, syncError, '本机 ' + clips.length + ' 条，待同步 ' + clips.filter((clip) => clip.sync === 'pending').length + ' 条',
    clips.some((clip) => clip.sync === 'failed') && ('同步失败 ' + clips.filter((clip) => clip.sync === 'failed').length + ' 条，原素材仍在本机'),
    workspaceImportStats && ('旧数据导入：成功 ' + workspaceImportStats.success + '，重复 ' + workspaceImportStats.duplicate + '，失败 ' + workspaceImportStats.failed)].filter(Boolean).join('。');
  list.replaceChildren(...clips.map((clip) => node('article', { className: 'card stack' }, [
    node('span', { className: 'badge', textContent: clipTypes[clip.type] }),
    clip.image ? node('img', { className: 'clip', src: clip.image, alt: '收藏的图片' }) : null,
    node('p', { textContent: clip.text || (clip.reasons || []).join('、') || clip.title || '图片素材' }),
    clip.imageKind ? node('p', { textContent: ({ 'original-file': '原图文件', 'original-link': '仅原图链接',
      'preview-file': '预览图片文件', crop: '截图裁剪', unavailable: '图片未能取得' })[clip.imageKind] || clip.imageKind }) : null,
    clip.syncFailure ? node('p', { textContent: clip.syncFailure }) : null,
    node('div', { className: 'actions' }, [
      ['hotel-quote', 'hotel-collection'].includes(clip.type) ? null : node('button', { textContent: '收藏理由', onclick: () => edit(clip) }),
    ]),
  ])));
}
async function edit(clip) {
  await showReasons(dialog, body, clip, await load('service', '') || workspaceUrl, async (edited) => { await background('edit-capture', { clip: edited }); await display(); });
}
async function showPending(clipId) {
  if (!clipId || clipId === lastOpened || clipId === await load('lastReasonOpened', '')) return;
  if (dialog.open) { pending = clipId; return; }
  lastOpened = clipId;
  const clip = await load('workbench-clip:' + clipId, null);
  if (clip) {
    await chrome.storage.local.set({ lastReasonOpened: clipId });
    await edit(clip);
  }
}
function displayError(error) { status.textContent = error.message; }
dialog.addEventListener('close', () => {
  const next = pending;
  pending = null;
  showPending(next).catch(displayError);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.captureError || changes.syncError || changes.workspaceToken || changes.workspaceConnection || changes.workspaceImportStats ||
      Object.keys(changes).some((key) => key.startsWith('workbench-clip:'))) display().catch(displayError);
  if (changes.latestClip?.newValue) showPending(changes.latestClip.newValue).catch(displayError);
});
document.querySelector('#plan').onclick = () => chrome.tabs.create({ url: workspaceUrl + '/' });
document.querySelector('#pair').onsubmit = async (event) => {
  event.preventDefault();
  try { await background('pair-workbench', { code: new FormData(event.currentTarget).get('code') }); await display(); }
  catch (error) { displayError(error); }
};
document.querySelector('#sync').onclick = () => background('flush-workbench').then(display).catch(displayError);
document.querySelector('#crop').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const result = await chrome.runtime.sendMessage({ type: 'begin-capture', tabId: tab.id, source: tab.url || 'https://www.xiaohongshu.com/', clipType: 'image-text' });
    status.textContent = result?.error || '请在笔记上拖动，选取图片区域。也可使用网页右键菜单。';
  } catch {
    status.textContent = '请在小红书笔记页面使用右键菜单进行框选。';
  }
};
document.querySelector('#hotel-quote').onclick = () => openHotelQuote(dialog, body, recordCapture).catch(displayError);
await display();
try {
  const { version } = await background('workbench-ready');
  if (version !== chrome.runtime.getManifest().version) throw new Error(staleMessage);
  await background('flush-workbench');
} catch (error) { displayError(error); }
await showPending(await load('latestClip', ''));
