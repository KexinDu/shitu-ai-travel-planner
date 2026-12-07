import { node, link, safeUrl } from './dom.mjs';
import { load, save, imageData, allowedService, requestService } from './storage.mjs';
import { showReasons } from './reasons.mjs';
import { examples, defaultTrip, emptyData, clipTypes, shoppingIdeas } from './destinations.mjs';
import { planTrip, replanTrip, pricePlan, chooseStrategies, travelModes, rhythms, dateAt, collectedCheckout, filterLodgingCandidates, matchesCollectedNight, nightlyLodgings, stayCandidatePool } from './planner.mjs';
import { collectedHotels, hotelCollectionAliases, hotelCollectionKey, lodgingTypeFromName, mergeSelectedLodgings, normalizeManualLodging } from './hotel-collection.mjs';
import { matchingHotelSnapshot } from './hotel-quote.mjs';
import { spotNamesForClip } from './spot-collection.mjs';
import { discoverPlaces } from './venue-search.mjs';
import { expenseCategories, expenseStates, expenseUnits, normalizeExpenses, reassociateTicketExpense, ticketDateMismatches, ticketExpenseTarget } from './expenses.mjs';
import { qingdaoDemo, qingdaoDemoId } from './qingdao-demo.mjs';
import { curatedCase, datedTicketReminder, planStatus, spotOrigin, stayStatus } from './plan-presentation.mjs';
import { checkCaseCompleteness } from './case-completeness.mjs';
import { printJournal, travelJournal } from './journal.mjs';
import { currentHomePlan, destinationPhoto } from './home.mjs';
import { bindMapPaths, compareDay, dayTraversal, mapCoverage } from './journey-route.mjs';
import { isLonLat } from './journey-coordinates.mjs';
import { journeyPin, lodgingCity, pointRequest, pointStyle, showJourneyMap } from './journey-map.mjs';
import { journeyPhoto, licensedPlacePhoto } from './journey-photos.mjs';
import { publicDemo, workbenchOnline, getWorkspace, getPublicDemo, putTrip, deleteTrip, putMaterial, deleteMaterial, deleteMaterials, pairingCode, oldData, importOldWeb } from './workbench-client.mjs';

const root = document.querySelector('#workspace');
const nav = document.querySelector('#steps');
const notice = document.querySelector('#notice');
const dialog = document.querySelector('#dialog');
const dialogContent = document.querySelector('#dialog-content');
let trip = defaultTrip();
let data = emptyData();
let sampleClips = [];
let clips = [];
let travelPlans = [];
let activePlan = null;
let links = [];
let conditionDraft = null;
let planWrites = Promise.resolve();
const revisions = new Map();
const chosenClips = new Set();
let filter = 'all';
let showAll = false;
let materialQuery = '';
const localService = workbenchOnline ? location.origin + '/' : '';
const mapService = publicDemo ? location.origin + '/' : localService;
let service = publicDemo ? '' : await load('service', '');
let products = await load('products', []);
let selected = null;
let plans = [];
let screen = 0;
let unlocked = screen;
let draft = null;
let shopping = false;
let adjusted = Boolean(selected?.closedIds?.length);
let experienceHints = [];
let displayedJourneyMap;
let updateDraftMap;

const money = (value) => value == null ? '待核实' : '¥' + new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value);
const duration = (value) => value == null ? '待核实' : value + ' 分钟';
const id = () => crypto.randomUUID();
const text = (tag, value, extra = {}) => node(tag, { textContent: value, ...extra });
const card = (...children) => node('section', { className: 'card stack' }, children);
const stack = (...children) => node('div', { className: 'stack' }, children);
const actions = (...children) => node('div', { className: 'actions' }, children);
const grid = (...children) => node('div', { className: 'grid' }, children);
const badge = (value, warning = false) => text('span', value, { className: 'badge' + (warning ? ' warn' : '') });
const button = (label, onclick, primary = false) => node('button', { type: 'button', className: primary ? 'primary' : '', textContent: label, onclick });
const submit = (label) => text('button', label, { type: 'submit', className: 'primary' });
const paragraph = (value) => text('p', value, { className: 'note' });
const list = (items) => node('ul', {}, items.map((item) => typeof item === 'string' ? text('li', item) : node('li', {}, [item])));
const field = (label, control) => node('label', { className: 'field' }, [label, control]);
const input = (name, value, attrs = {}) => node('input', { name, value: value ?? '', ...attrs });
const option = (value, label, current) => text('option', label, { value, selected: current === value });
const select = (name, values, current) => node('select', { name }, values.map(([value, label]) => option(value, label, current)));
const hr = () => node('hr');
const val = (form, name) => String(form.get(name) ?? '').trim();
const num = (form, name) => val(form, name) === '' ? null : Number(form.get(name));
const numberField = (label, name, value, attrs = {}) => field(label, input(name, value, { type: 'number', min: 0, ...attrs }));
const allClips = () => [...sampleClips.map((clip) => ({ ...clip, sample: true })), ...links.flatMap(({ materialId, ...fields }) => {
  const material = clips.find((clip) => clip.id === materialId);
  return material ? [{ ...material, ...fields }] : [];
})];
const spotKey = (name) => name.normalize('NFKC').replace(/\s+/gu, '');
const planningClips = (activities = data.activities) => allClips().filter((clip) => !clip.excluded && !isLodgingClip(clip)).flatMap((clip) => {
  if (clip.routeSpots?.length > 1) return spotNamesForClip(clip).map((name) => ({
    ...clip, image: null, spotName: name, placeId: activities.find((spot) => spotKey(spot.name) === spotKey(name))?.id || '',
  }));
  if (clip.placeId && activities.some((spot) => spot.id === clip.placeId)) return clip;
  if (clip.spotName) {
    const spot = activities.find((item) => spotKey(item.name) === spotKey(clip.spotName));
    if (spot) return { ...clip, placeId: spot.id };
  }
  const description = [clip.text, clip.title, clip.description, ...clip.reasons].filter(Boolean).join(' ');
  const matches = activities.filter((spot) => spot.name.length > 1 && description.includes(spot.name));
  return matches.length === 1 ? { ...clip, placeId: matches[0].id } : clip;
});
const places = () => [data.terminal, ...data.lodgings, ...hotelCandidates(), ...data.activities].filter(Boolean).filter((place, index, all) => all.findIndex((item) => item.id === place.id) === index);
const placeName = (key) => places().find((item) => item.id === key)?.name || (key === 'no-stay' ? '当天往返' : key);
const steps = ['出行条件', '收藏与偏好', '比较方案', '本次攻略'];
const isExtension = Boolean(globalThis.chrome?.storage?.local);

function placePhoto(photo, name, className = 'place-photo') {
  const url = safeUrl(photo?.src);
  const fallback = text('div', '暂无可用实拍', { className: 'photo-empty', hidden: Boolean(url) });
  if (!url) return fallback;
  const image = node('img', { alt: name + '实拍', src: url.href, loading: 'lazy', decoding: 'async',
    referrerPolicy: 'no-referrer', onerror: () => { image.hidden = true; fallback.hidden = false; } });
  return node('figure', { className }, [image, fallback, node('figcaption', {}, [
    link(photo.credit || '照片来源', photo.source), photo.license ? ' · ' : null, photo.license ? link('图片许可', photo.license) : null,
  ])]);
}

function travelerField(count) {
  const control = input('travelers', count, { type: 'text', inputMode: 'numeric', pattern: '[0-9]{1,2}', required: true, maxLength: 2, autocomplete: 'off' });
  const step = (amount) => {
    control.value = String(Math.max(1, Math.min(30, (Number(control.value) || 1) + amount)));
    control.dispatchEvent(new Event('change', { bubbles: true }));
  };
  return node('div', { className: 'traveler-field' }, [field('出行人数（含本人）', control),
    node('div', { className: 'stepper-buttons' }, [
      node('button', { type: 'button', 'aria-label': '减少人数', textContent: '−', onclick: () => step(-1) }),
      node('button', { type: 'button', 'aria-label': '增加人数', textContent: '+', onclick: () => step(1) }),
    ])]);
}

function report(value = '') {
  notice.textContent = value;
  notice.dataset.tone = /失败|暂不可用|冲突|无法|拒绝/u.test(value) ? 'error' : 'info';
}
function updatePlanAddress() {
  const url = new URL(location.href);
  if (activePlan) { url.searchParams.set('plan', activePlan.id); url.searchParams.set('step', String(screen)); }
  else { url.searchParams.delete('plan'); url.searchParams.delete('step'); url.searchParams.delete('case-check'); }
  if (url.href !== location.href) history.replaceState(null, '', url);
}

function go(index) {
  screen = index;
  updatePlanAddress();
  unlocked = Math.max(unlocked, index);
  report();
  render();
  if (activePlan) void persist();
}
async function persist({ propagateError = false } = {}) {
  if (!activePlan) return;
  const savedResult = ({ expenses, ...result }) => result;
  const snapshot = structuredClone({ id: activePlan.id, name: activePlan.name, trip, data, sampleClips,
    selected: selected ? savedResult(selected) : null,
    plans: plans.map(savedResult), screen, unlocked, links, hints: experienceHints, conditionDraft });
  const saveTask = planWrites.then(async () => {
    const saved = await putTrip({ ...snapshot, revision: revisions.get(snapshot.id) || 0 });
    revisions.set(saved.id, saved.revision);
    travelPlans = [...travelPlans.filter((item) => item.id !== saved.id), saved];
  });
  planWrites = saveTask.catch((error) => report('计划保存失败。' + error.message));
  await (propagateError ? saveTask : planWrites);
}
async function loadExample(key) {
  if (!await createPlan(examples[key].name + ' · 示例', false)) return;
  data = structuredClone(examples[key]);
  sampleClips = data.clips;
  delete data.clips;
  trip = { ...defaultTrip(), destination: data.name, start: dateAt(new Date().toISOString().slice(0, 10), 7),
    travelers: 2, departure: '18:00', budget: 1600, meals: 70, roundTrip: 95 };
  plans = [];
  selected = null;
  draft = null;
  experienceHints = [];
  unlocked = 0;
  go(0);
  await persist();
}
async function openQingdaoDemo() {
  try {
    await planWrites;
    await refreshWorkbench();
    const plan = travelPlans.find(({ id }) => id === qingdaoDemoId) || await putTrip(publicDemo ? await getPublicDemo() : qingdaoDemo());
    activate(plan);
    report();
  } catch (error) { report(error.message); }
}

function destinationFigure(photo, className, highPriority = false) {
  const fallback = node('div', { className: 'home-photo-fallback', hidden: Boolean(photo) }, [
    text('span', '拾途'), text('small', photo ? photo.city + ' · 图片暂不可用' : '从笔记到出发'),
  ]);
  if (!photo) return node('div', { className }, [fallback]);
  const image = node('img', { alt: photo.city + '实拍 · ' + photo.subject,
    fetchPriority: highPriority ? 'high' : 'auto', loading: className === 'example-photo' ? 'lazy' : 'eager' });
  const credit = node('span', { className: 'photo-credit' }, [
    link(photo.credit + ' / Wikimedia Commons', photo.source), ' · ', link('许可与裁切', photo.license),
  ]);
  image.addEventListener('error', () => { image.hidden = true; fallback.hidden = false; credit.hidden = true; });
  image.src = photo.local;
  return node('figure', { className, 'data-city': photo.city }, [
    image, fallback,
    node('figcaption', {}, [text('span', photo.city + ' / ' + photo.subject), credit]),
  ]);
}

const homeExamples = [
  { city: '青岛', title: '青岛 · 精选行程案例', description: '人工筛选景点与住宿，体验预算管理和双方案比较。',
    type: '预置规划案例 · 预算比较演示', label: '打开青岛精选案例', open: openQingdaoDemo },
  { city: '台州', title: examples.taizhou.name, description: '从石屋走到海边，给金沙滩留一个备选。',
    label: '试试台州示例', open: () => loadExample('taizhou') },
  { city: '杭州', title: examples.hangzhou.name, description: '把西湖散步和一场博物馆之行排进周末。',
    label: '试试杭州示例', open: () => loadExample('hangzhou') },
];
document.querySelector('#examples').replaceChildren(...homeExamples.map((example) =>
  node('article', { className: 'home-example' }, [
    destinationFigure(destinationPhoto(example.city), 'example-photo'),
    node('div', { className: 'home-example-copy' }, [
      text('p', example.type || '演示案例', { className: 'example-label' }),
      text('h3', example.title), paragraph(example.description),
      button(example.label, example.open),
    ]),
  ])));
document.querySelector('#settings').onclick = settings;
document.querySelector('#workbench-home').onclick = returnHome;

function render() {
  displayedJourneyMap?.destroy();
  displayedJourneyMap = null;
  updateDraftMap = null;
  document.querySelector('#workbench-home').hidden = !activePlan;
  document.querySelector('.intro').hidden = Boolean(activePlan);
  document.querySelector('.home-workflow').hidden = Boolean(activePlan);
  document.querySelector('.home-nav').hidden = Boolean(activePlan);
  const brand = document.querySelector('.brand');
  if (activePlan) brand.removeAttribute('aria-current');
  else brand.setAttribute('aria-current', 'page');
  nav.hidden = !activePlan;
  const context = document.querySelector('#plan-context');
  context.hidden = !activePlan;
  if (!activePlan) {
    const current = currentHomePlan(travelPlans);
    const destination = current?.plan.trip.destination || current?.plan.conditionDraft?.destination;
    const photo = destinationPhoto(destination);
    document.querySelector('.intro-media').replaceChildren(destinationFigure(photo, 'intro-photo', true));
    document.querySelector('#intro-action').replaceChildren(node('section', { className: 'home-current', 'aria-labelledby': 'home-current-title' }, [
      node('p', { className: 'home-current-label', id: 'home-current-title' }, [
        text('span', '当前旅行计划'), text('small', 'Current Journey', { lang: 'en' }),
      ]),
      node('div', { className: 'home-current-body' }, [
        node('div', { className: 'home-current-heading' }, [
          text('h2', current ? planName(current.plan) : '开始一趟旅行', { className: 'home-current-name' }),
          current ? badge(current.state) : null,
        ]),
        current ? paragraph([destination && destination !== planName(current.plan) ? destination : '',
          current.dates, current.days ? current.days + ' 天' : ''].filter(Boolean).join(' · ')) : null,
      ]),
      current ? button('继续我的旅行', () => openPlan(current.plan.id), true) : button('创建旅行计划', () => createPlan(), true),
    ]));
    root.replaceChildren(workbench());
    return;
  }
  context.replaceChildren(text('h1', planName({ ...activePlan, trip, data, conditionDraft })), ...(trip.start ?
    [text('span', trip.start + ' · ' + trip.days + ' 天 · ' + trip.travelers + ' 人')] : []));
  nav.replaceChildren(...steps.map((label, index) => node('button', {
    type: 'button', disabled: index > unlocked || (index > 1 && !plans.length) || (index === 3 && !selected),
    'aria-current': index === screen ? 'step' : null, textContent: label, onclick: () => go(index),
  })));
  root.replaceChildren([conditions, preferences, comparison, guide][screen]());
}

function normalizeWorkspace(snapshot) {
  if (!Array.isArray(snapshot.materials) || !Array.isArray(snapshot.trips)) throw new Error('工作台数据格式无效');
  clips = snapshot.materials.map((item) => ({ ...item, reasons: item.reasons || [],
    image: item.imageFile ? '/api/materials/' + encodeURIComponent(item.id) + '/image' : item.image || '' }));
  travelPlans = snapshot.trips;
}

async function refreshWorkbench() {
  normalizeWorkspace(await getWorkspace());
}

function activate(plan, redraw = true, requestedStep = null) {
  if (!plan?.trip || !plan.data || !Array.isArray(plan.plans) || !Number.isInteger(plan.screen) || !steps[plan.screen]) {
    throw new Error('无法恢复该计划。原计划已保留。');
  }
  activePlan = { id: plan.id, name: plan.name };
  revisions.set(plan.id, plan.revision);
  trip = structuredClone(plan.trip);
  data = structuredClone(plan.data);
  sampleClips = structuredClone(plan.sampleClips || []);
  if (plan.id === qingdaoDemoId && data.qingdaoDemo) {
    const represented = new Set(sampleClips.flatMap((clip) => clip.presetStay ? [clip.presetStay.id] : []));
    // A preset may have accommodation choices before any matching material is in the inbox.
    for (const hotel of data.hotelCandidates || []) {
      if (hotel.collected || hotel.pending || represented.has(hotel.id)) continue;
      sampleClips.push({ id: 'qingdao-preset-stay:' + hotel.id, type: 'lodging-collection', presetStay: hotel, reasons: [] });
      represented.add(hotel.id);
    }
  }
  plans = plan.plans.map((candidate) => pricePlan(candidate, trip, data));
  selected = plan.selected ? pricePlan(plan.selected, trip, data) : null;
  screen = plan.screen;
  unlocked = plan.unlocked ?? screen;
  if (Number.isInteger(requestedStep) && requestedStep >= 0 && requestedStep <= unlocked && steps[requestedStep] &&
      (requestedStep < 2 || plans.length) && (requestedStep !== 3 || selected)) screen = requestedStep;
  links = structuredClone(plan.links || []);
  conditionDraft = structuredClone(plan.conditionDraft || null);
  experienceHints = structuredClone(plan.hints || []);
  draft = null;
  shopping = false;
  adjusted = Boolean(selected?.closedIds?.length);
  updatePlanAddress();
  if (redraw) render();
}

async function createPlan(name = '', redraw = true) {
  try {
    await planWrites;
    const plan = await putTrip({ id: id(), name, trip: defaultTrip(), data: emptyData(), plans: [], links: [], screen: 0, unlocked: 0 });
    travelPlans.push(plan);
    activate(plan, redraw);
    report();
    return true;
  } catch (error) { report(error.message); return false; }
}

async function returnHome() {
  await planWrites;
  activePlan = null;
  updatePlanAddress();
  try { await refreshWorkbench(); report(); }
  catch (error) { report(error.message); }
  render();
}

async function openPlan(idValue) {
  try {
    await planWrites;
    await refreshWorkbench();
    activate(travelPlans.find((plan) => plan.id === idValue));
    report();
  } catch (error) { report(error.message); }
}

function planName(plan) {
  const featured = curatedCase(plan.id, plan.data);
  return (featured && (!plan.name || plan.name === '青岛 · 预算比较演示') ? featured.title : plan.name)
    || plan.trip.destination || plan.conditionDraft?.destination || '未命名旅行';
}
const typeName = (type) => ({ post: '正文', comment: '评论', image: '图片', 'image-text': 'OCR', 'hotel-quote': '酒店报价', 'hotel-collection': '携程酒店', 'lodging-collection': '手动住宿' })[type] || '素材';
const mediaLabel = (kind) => ({
  'original-file': '原图文件', 'original-link': '仅原图链接', 'preview-file': '预览图片文件', 'preview-link': '仅预览链接',
  crop: '截图裁剪', upload: '用户上传图片', unavailable: '图片获取失败或尚未加载',
})[kind];

function showMaterial(clip) {
  openDialog(text('h2', clip.title || typeName(clip.type)), clip.image ? node('img', { src: clip.image, alt: '收藏的图片', className: 'clip' }) : null,
    clip.imageKind ? badge(mediaLabel(clip.imageKind) || '图片', clip.imageKind === 'unavailable') : null,
    clip.sourceNeedsReview ? badge('笔记来源待确认', true) : null,
    clip.text ? text('p', clip.text) : null, clip.description ? paragraph(clip.description) : null,
    clip.reasons.length ? paragraph(clip.reasons.join('、')) : null,
    actions(link('原始笔记', clip.source), link(clip.originalUrl ? '打开原图链接' : '打开图片来源', clip.originalUrl || clip.imageUrl),
      button('编辑收藏理由', () => showReasons(dialog, dialogContent, clip, service || localService, changeClip)),
      button('关闭', () => dialog.close())));
}

function confirmRemove(title, description, run, confirmLabel = '确认删除') {
  const status = paragraph('');
  const remove = button(confirmLabel, async () => {
    remove.disabled = true;
    try { await run(); dialog.close(); render(); }
    catch (error) { status.textContent = error.message; remove.disabled = false; }
  }, true);
  openDialog(text('h2', title), paragraph(description), status, actions(remove, button('取消', () => dialog.close())));
}

function chooseForTrip() {
  if (!chosenClips.size) return;
  if (!travelPlans.length) { report('先新建一个旅行计划，再加入所选素材。'); return; }
  const selector = select('target', travelPlans.map((plan) => [plan.id, planName(plan)]), travelPlans[0].id);
  const status = paragraph('');
  const add = button('加入所选素材', async () => {
    add.disabled = true;
    try {
      await refreshWorkbench();
      const plan = travelPlans.find((item) => item.id === selector.value);
      if (!plan) throw new Error('所选计划已经不存在。');
      const known = new Set(plan.links.map((item) => item.materialId));
      const additions = [...chosenClips].filter((idValue) => !known.has(idValue) && clips.some((clip) => clip.id === idValue))
        .map((materialId) => ({ materialId, placeId: '', required: false }));
      await putTrip({ ...plan, links: [...plan.links, ...additions] });
      await refreshWorkbench();
      chosenClips.clear();
      dialog.close();
      render();
      report('已更新「' + planName(plan) + '」的素材关联。');
    } catch (error) { status.textContent = error.message; add.disabled = false; }
  }, true);
  openDialog(text('h2', '加入旅行计划'), field('目标计划', selector), status, actions(add, button('取消', () => dialog.close())));
}

function renameTrip(plan) {
  const control = input('name', planName(plan), { maxLength: 120 });
  const status = paragraph('');
  const form = node('form', { className: 'stack' }, [field('计划名称', control), status, actions(submit('保存名称'), button('取消', () => dialog.close()))]);
  form.onsubmit = async (event) => {
    event.preventDefault();
    try {
      await putTrip({ ...plan, name: control.value.trim() });
      await refreshWorkbench(); dialog.close(); render();
    } catch (error) { status.textContent = error.message; }
  };
  openDialog(text('h2', '编辑计划名称'), form);
}

function showPairCode() {
  const status = paragraph('正在生成配对码…');
  openDialog(text('h2', '连接浏览器采集插件'), paragraph('每个 Chrome 或 Edge 浏览器首次同步时需授权。把此码填入拾途扩展侧栏，配对码 5 分钟内有效，只可使用一次。'), status,
    button('关闭', () => dialog.close()));
  pairingCode().then(({ code }) => { status.textContent = code; status.className = 'pair-code'; }).catch((error) => { status.textContent = error.message; });
}

function legacyDialog() {
  const file = input('backup', null, { type: 'file', accept: '.json,application/json' });
  const status = paragraph('');
  const importButton = submit('复制导入');
  const form = node('form', { className: 'stack' }, [field('选择旧网址导出的 JSON 备份', file), status,
    actions(importButton, button('关闭', () => dialog.close()))]);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!file.files.length) { status.textContent = '请先选择备份文件。'; return; }
    importButton.disabled = true;
    try { await finishImport(JSON.parse(await file.files[0].text())); status.textContent = notice.textContent; }
    catch (error) { status.textContent = error.message; }
    finally { importButton.disabled = false; }
  };
  openDialog(text('h2', '导入旧数据'), paragraph('如果旧资料保存在另一个端口，请从原地址打开 /legacy-export.html 后下载备份。'),
    form);
}

async function finishImport(raw) {
  const stats = await importOldWeb(raw);
  await refreshWorkbench();
  render();
  report('旧数据导入：成功 ' + stats.success + '，重复 ' + stats.duplicate + '，失败 ' + stats.failed + '。');
  return stats;
}

function workbench() {
  const aliases = hotelCollectionAliases(clips);
  const groupKey = (hotel) => { const key = hotelCollectionKey(hotel); return aliases.get(key) || key; };
  const hotelGroups = new Map(collectedHotels(clips, aliases).map((item) => [item.id, item]));
  const isStay = isLodgingClip;
  const travelIds = new Set(clips.filter((clip) => !isStay(clip)).map((clip) => clip.id));
  const spots = new Set(travelPlans.flatMap((plan) => (plan.links || [])
    .filter((entry) => travelIds.has(entry.materialId) && entry.placeId)
    .map((entry) => (plan.trip?.destination || '') + '|' +
      (plan.data?.activities?.find((spot) => spot.id === entry.placeId)?.name || entry.placeId))));
  for (const clip of clips.filter((item) => !isStay(item))) {
    const named = spotNamesForClip(clip);
    const alreadyLinked = travelPlans.some((plan) => (plan.links || []).some((entry) => entry.materialId === clip.id && entry.placeId));
    if (named.length > 1 || !alreadyLinked) for (const name of named) spots.add('收藏|' + spotKey(name));
  }
  const stays = new Set(hotelGroups.keys());
  for (const clip of clips.filter((item) => item.type === 'hotel-quote' && item.quote)) {
    const name = clip.quote.hotel.normalize('NFKC');
    const bySource = [...hotelGroups.values()].find((hotel) => hotel.source === clip.source);
    const byName = [...hotelGroups.values()].filter((hotel) => hotel.name.normalize('NFKC') === name);
    stays.add(bySource?.id || (byName.length === 1 ? byName[0].id : 'quote-' + name + '|' + clip.source));
  }
  const seenHotels = new Set();
  const matching = [...clips].filter((clip) => filter === 'all' || (filter === 'stay' ? isStay(clip) : !isStay(clip))).sort((a, b) => b.created - a.created).filter((clip) => {
    if (!clip.hotel) return true;
    if (seenHotels.has(groupKey(clip.hotel))) return false;
    seenHotels.add(groupKey(clip.hotel));
    return true;
  });
  const choices = [['travel', '出行 ' + spots.size], ['stay', '住宿 ' + stays.size]].map(([type, label]) => {
    return node('button', { type: 'button', 'aria-pressed': filter === type ? 'true' : 'false', textContent: label,
      onclick: () => { filter = filter === type ? 'all' : type; render(); } });
  });
  const add = button('加入旅行计划（' + chosenClips.size + '）', chooseForTrip, true);
  add.disabled = !chosenClips.size;
  const materialCard = (clip) => {
    const hotel = hotelGroups.get(groupKey(clip.hotel));
    if (hotel) {
      const source = hotel.hotelId ? link('查看携程酒店', hotel.source) : link('打开收藏来源', hotel.source);
      const remove = button('删除住宿收藏', () => {
        const ids = clips.filter((item) => groupKey(item.hotel) === hotel.id).map((item) => item.id);
        confirmRemove('删除「' + hotel.name + '」的住宿收藏？',
          '这张卡片里的 ' + ids.length + ' 条收藏会从素材箱和关联旅行中移除，旅行计划本身仍可查看。', async () => {
            await deleteMaterials(ids);
            for (const id of ids) chosenClips.delete(id);
            await refreshWorkbench();
          });
      });
      remove.classList.add('quiet', 'destructive');
      return node('article', { className: 'material-row material-hotel stack' }, [
        text('h3', hotel.name), paragraph(hotel.address || '地址待核实'),
        hotel.priceHint ? text('p', hotel.priceHint + ' · 价格参考', { className: 'hotel-price' }) : null,
        badge(hotel.firstNight ? '入住意向 ' + hotel.firstNight + ' 至 ' + collectedCheckout(hotel) : '入住日期未定'),
        list(hotel.texts.filter((entry) => spotKey(entry) !== spotKey(hotel.name))),
        actions(!hotel.hotelId && !hotel.manual ? badge('详情待确认', true) : null, source, remove),
      ]);
    }

    const checkbox = input('material', clip.id, { type: 'checkbox', checked: chosenClips.has(clip.id), 'aria-label': '选择素材 ' + (clip.title || clip.text || typeName(clip.type)).slice(0, 50) });
    checkbox.onchange = () => {
      if (checkbox.checked) chosenClips.add(clip.id); else chosenClips.delete(clip.id);
      add.textContent = '加入旅行计划（' + chosenClips.size + '）';
      add.disabled = !chosenClips.size;
    };
    return node('article', { className: 'material-row stack' }, [
      actions(checkbox, badge(typeName(clip.type)), clip.imageKind ? badge(mediaLabel(clip.imageKind) || '图片', clip.imageKind === 'unavailable') : null),
      clip.image ? node('img', { src: clip.image, alt: '收藏的图片', className: 'material-thumbnail', loading: 'lazy' }) : null,
      text('strong', (clip.title || clip.text || typeName(clip.type)).slice(0, 100)),
      node('div', { className: 'section-heading' }, [
        paragraph(new Date(clip.created).toLocaleDateString('zh-CN')), link('原始来源', clip.source),
      ]),
      actions(button('查看素材', () => showMaterial(clip)), text('button', '删除素材', { type: 'button', className: 'quiet destructive',
        onclick: () => confirmRemove('删除这条素材？', '素材会从素材箱和关联旅行中移除。', async () => {
        await deleteMaterial(clip.id);
        chosenClips.delete(clip.id);
        await refreshWorkbench();
      }) })),
    ]);
  };
  const materialList = node('div', { className: 'material-list stack' });
  const resultCount = text('span', '', { className: 'note', 'aria-live': 'polite' });
  const reveal = button('查看全部素材', () => { showAll = true; refreshMaterials(); });
  const search = input('material-search', materialQuery, { type: 'search', placeholder: '搜索景点、住宿或收藏文字',
    'aria-label': '搜索素材', oninput: (event) => { if (!event.isComposing) refreshSearch(); }, oncompositionend: () => refreshSearch() });
  function refreshSearch() {
    materialQuery = search.value;
    refreshMaterials();
  }
  function refreshMaterials() {
    const query = materialQuery.trim().normalize('NFKC').toLowerCase();
    const visible = query ? matching.filter((clip) => {
      const hotel = hotelGroups.get(groupKey(clip.hotel));
      return [clip.title, clip.text, clip.spotName, ...(clip.routeSpots || []), hotel?.name, hotel?.address, ...(hotel?.texts || [])]
        .some((value) => value?.normalize('NFKC').toLowerCase().includes(query));
    }) : matching;
    resultCount.textContent = query ? '找到 ' + visible.length + ' 条' : visible.length + ' 条素材';
    materialList.replaceChildren(...(visible.length ? (showAll ? visible : visible.slice(0, 6)).map(materialCard) :
      [text('p', query ? '没有匹配的素材。试试其他关键词或切换分类。' : '这里还没有该类型的素材。可从小红书收藏或手动添加。', { className: 'empty-state' })]));
    reveal.hidden = showAll || visible.length <= 6;
  }
  refreshMaterials();
  const plans = [...travelPlans].sort((a, b) => b.updated - a.updated);
  return stack(
    node('div', { className: 'workbench-tools actions' }, [button('新建旅行', () => createPlan()),
      button('刷新工作台', async () => { try { await refreshWorkbench(); render(); report(); } catch (error) { report(error.message); } }),
      button('导入旧数据', legacyDialog)]),
    node('div', { className: 'grid workbench-columns' }, [
      node('section', { id: 'material-library', className: 'card stack library-panel' }, [node('div', { className: 'section-heading' }, [text('h2', '心动素材箱'), resultCount]),
        search, actions(...choices), actions(add, button('写景点收藏', () => addNamedCollection(false)), button('写住宿收藏', () => addNamedCollection(true)), button('添加片段', addClipDialog)),
        materialList, reveal]),
      node('section', { id: 'recent-plans', className: 'card stack plans-panel' }, [text('h2', '我的旅行计划'), ...plans.map((plan) => node('article', { className: 'plan-row stack' }, [
        node('div', { className: 'section-heading' }, [text('h3', planName(plan)),
          badge(curatedCase(plan.id, plan.data)?.label || (plan.data?.demo ? '演示案例' : '我的旅行计划')), badge(planStatus(plan))]),
        paragraph([plan.trip.start || plan.conditionDraft?.start, (plan.conditionDraft?.travelers || plan.trip.travelers) + ' 人', (plan.links?.length || 0) + ' 条素材'].filter(Boolean).join(' · ')),
        actions(button('继续规划', () => openPlan(plan.id)), text('button', '编辑名称', { type: 'button', className: 'quiet', onclick: () => renameTrip(plan) }),
          text('button', '删除计划', { type: 'button', className: 'quiet destructive', onclick: () =>
            confirmRemove('删除「' + planName(plan) + '」？', '此旅行的进度和攻略会移除，原始素材仍在素材箱。', async () => {
            await deleteTrip(plan.id); await refreshWorkbench();
          }) })),
      ])), plans.length ? null : text('p', '新建一趟旅行，之后可以回来接着规划。', { className: 'empty-state' })]),
    ]));
}

function choices(title, name, options, current, multiple = false) {
  const active = multiple ? current : [current];
  return node('fieldset', {}, [text('legend', title), node('div', { className: 'chips' }, options.map(([value, label]) =>
    node('label', { className: 'chip' }, [input(name, value, { type: multiple ? 'checkbox' : 'radio', checked: active.includes(value) }), label])))]);
}

function conditions() {
  const fields = { ...trip, ...conditionDraft };
  const form = node('form', { className: 'stack' }, [
    text('h2', '先确认出行条件'),
    curatedCase(activePlan?.id, data) ? paragraph(curatedCase(activePlan.id, data).description) :
      data.demo ? paragraph('示例资料 · 住宿、路线与价格用于演示，营业情况需另行核实。') : null,
    grid(
      field('目的地', input('destination', fields.destination, { required: true, placeholder: '城市或景区，例如杭州西湖', maxLength: 100 })),
      travelerField(fields.travelers),
      field('出发日期', input('start', fields.start, { type: 'date', required: true, min: '2000-01-01', max: '2099-12-31' })),
      numberField('旅行天数', 'days', fields.days, { required: true, min: 1, max: 5, step: 1 }),
    ),
    grid(
      field('首日抵达时间', input('arrival', fields.arrival, { type: 'time' })),
      field('返程出发时间（填写后锁定）', input('departure', fields.departure, { type: 'time' })),
      numberField('完整行程预算（全部出行人，元）', 'budget', fields.budget),
    ),
    choices('预算怎么用？', 'budgetKind', [['hard', '上限'], ['soft', '目标，可浮动']], fields.budgetKind),
    actions(submit('确认出行条件')),
  ]);
  form.onchange = () => {
    const values = new FormData(form);
    conditionDraft = { destination: val(values, 'destination'), travelers: val(values, 'travelers'),
      start: val(values, 'start'), days: num(values, 'days'), arrival: val(values, 'arrival'), departure: val(values, 'departure'),
      budget: num(values, 'budget'), budgetKind: val(values, 'budgetKind') };
    if (Object.entries(conditionDraft).some(([key, value]) => String(value ?? '') !== String(trip[key] ?? ''))) {
      invalidateStayPlans();
    }
    void persist();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const destination = val(values, 'destination');
    if (!destination) { report('请输入目的地。'); return; }
    const travelers = num(values, 'travelers');
    if (!Number.isInteger(travelers) || travelers < 1 || travelers > 30) { report('请输入 1 至 30 人。'); form.elements.travelers.focus(); return; }
    if (destination !== trip.destination && places().length) {
      openDialog(text('h2', '开始新的目的地'), paragraph('收藏会保留。地点、路线和住宿报价将用新目的地的资料重新填写。'),
        actions(button('确认切换', () => { dialog.close(); commit(true); }, true), button('继续编辑', () => dialog.close())));
      return;
    }
    commit(false);
    async function commit(reset) {
      if (reset) {
        data = emptyData(); sampleClips = []; experienceHints = [];
        links = links.map((item) => ({ ...item, placeId: '' }));
      }
      trip = { ...trip, destination, start: val(values, 'start'), days: num(values, 'days'), travelers,
        arrival: val(values, 'arrival'), departure: val(values, 'departure'), budget: num(values, 'budget'), budgetKind: val(values, 'budgetKind') };
      selected = null;
      conditionDraft = null;
      plans = [];
      draft = null;
      go(1);
      await persist();
    }
  };
  return card(form);
}

function openDialog(...children) {
  dialogContent.replaceChildren(stack(...children));
  if (!dialog.open) dialog.showModal();
}

function invalidateStayPlans() {
  plans = [];
  selected = null;
  draft = null;
  [...nav.querySelectorAll('button')].slice(2).forEach((step) => { step.disabled = true; });
  updateDraftMap?.();
}

function preferences() {
  const generate = submit('生成并比较方案');
  generate.setAttribute('form', 'trip-preferences');
  const lodgingChoices = node('div', { className: 'stack', id: 'trip-stay-choices', tabIndex: -1 });
  const outingChoices = node('div', { className: 'stack' });
  const refreshOutings = () => outingChoices.replaceChildren(...[arrangeOutings(refreshOutings)].filter(Boolean));
  const shelf = node('section', { className: 'card stack', id: 'trip-collection-shelf' });
  const refreshShelf = () => shelf.replaceChildren(clipShelf());
  const filterStays = button('按本次偏好筛选住宿', async () => {
    if (!form.reportValidity()) return;
    const preference = read();
    if (!preference.modes.length) { report('至少选一种可用交通方式。'); return; }
    const dated = filterLodgingCandidates(hotelCandidates(), preference.stay).flatMap((hotel) => hotel.stayIntents || [hotel])
      .filter((intent) => intent.firstNight || intent.stayDay);
    const needsDate = !/^\d{4}-\d{2}-\d{2}$/u.test(preference.start) || !Number.isFinite(Date.parse(preference.start));
    const outside = !needsDate && dated.some((intent) => intent.firstNight &&
      (collectedCheckout(intent) <= preference.start || intent.firstNight >= dateAt(preference.start, preference.days - 1)));
    const dateKey = JSON.stringify([preference.start, preference.days, dated]);
    const apply = async (next) => {
      trip = next;
      data = { ...data, stayFilterKey: filterKey(next), stayDateDecision: dateKey };
      report();
      refreshOutings();
      refreshLodgingChoices();
      updateDraftMap?.();
      await persist();
    };
    if (needsDate || (outside && data.stayDateDecision !== dateKey)) {
      const dateInput = input('tripStart', needsDate ? '' : preference.start, { type: 'date', required: true });
      const confirmDate = node('form', { className: 'stack' }, [
        paragraph(outside ? '部分收藏的入住日期与当前行程晚次不重合。请确认哪天开始旅行。' :
          '需要出发日期，才能把收藏中的日期和「第几晚」对应起来。'),
        field('这趟旅行哪天出发？', dateInput),
        actions(submit('确认日期并筛选'), button('取消', () => dialog.close())),
      ]);
      confirmDate.onsubmit = async (event) => {
        event.preventDefault();
        if (!dateInput.value) return;
        dialog.close();
        await apply({ ...preference, start: dateInput.value });
        render();
      };
      openDialog(text('h2', '确认具体出行日期'), confirmDate);
      return;
    }
    await apply(preference);
  }, true);
  const form = node('form', { className: 'stack', id: 'trip-preferences' }, [
    text('h2', '确认本次偏好', { id: 'trip-preferences-heading' }),
    paragraph(trip.destination + ' · ' + trip.travelers + ' 人 · ' + trip.days + ' 天'),
    choices('住宿怎么选？', 'stay', [['any', '都可以'], ['homestay-only', '只住民宿'], ['hotel-only', '只住酒店']], trip.stay),
    choices('可用交通方式（可多选）', 'modes', Object.entries(travelModes), trip.modes, true),
    choices('每天想排多满？', 'rhythm', Object.entries(rhythms), trip.rhythm),
    grid(
      field('每天最早开始', input('earliest', trip.earliest, { type: 'time', required: true })),
      numberField('每天每人餐饮（元，选填）', 'meals', trip.meals),
      numberField('每人往返大交通（元，选填）', 'roundTrip', trip.roundTrip),
    ), choices('体验优先更看重什么？', 'experienceFocus', [['favorites', '保留更多收藏'], ['time', '减少赶路']],
      trip.experienceFocus || (trip.priority === 'time' ? 'time' : 'favorites')), actions(filterStays),
  ]);

  function read() {
    const values = new FormData(form);
    return { ...trip, stay: val(values, 'stay'), modes: values.getAll('modes'), rhythm: val(values, 'rhythm'),
      earliest: val(values, 'earliest'), meals: num(values, 'meals'), roundTrip: num(values, 'roundTrip'),
      experienceFocus: val(values, 'experienceFocus') || 'favorites' };
  }

  function filterKey(preference) {
    return JSON.stringify([preference.start, preference.days, preference.travelers, preference.stay,
      [...preference.modes].sort(), preference.rhythm, preference.earliest, preference.meals, preference.roundTrip,
      hotelCandidates().map((hotel) => hotel.id + ':' + hotel.type).sort()]);
  }
  function needsStayFilter(preference) {
    return preference.days > 1 && data.stayFilterKey !== filterKey(preference);
  }
  function refreshLodgingChoices() {
    const preference = read();
    const ready = !needsStayFilter(preference);
    filterStays.hidden = preference.days <= 1;
    filterStays.textContent = ready ? '重新筛选住宿' : '按本次偏好筛选住宿';
    lodgingChoices.replaceChildren(...(preference.days > 1 && preference.start ? [arrangeHotels(preference, refreshLodgingChoices)] : []));
  }
  const previewMap = node('details', { className: 'card stack draft-route-map' }, [
    text('summary', '预览当前安排地图'),
  ]);
  const mapPreviewBody = node('div', {});
  previewMap.append(mapPreviewBody);
  updateDraftMap = () => {
    if (!previewMap.open || !previewMap.isConnected) return;
    const previousDate = mapPreviewBody.querySelector('.journey-date[aria-pressed="true"]')?.dataset.mapDate;
    const preference = read();
    if (!preference.start || !preference.modes.length) {
      mapPreviewBody.replaceChildren(paragraph('确认出行日期和交通方式后可预览。'));
      return;
    }
    const previewData = { ...data, activities: activityCandidates(), orderedOutings: true, nightlyStayMode: true, compareStrategies: true,
      onlySelectedCollections: true, hotelCandidates: hotelCandidates() };
    const materials = planningClips(previewData.activities);
    const drafts = planTrip(preference, previewData, materials);
    const options = chooseStrategies(drafts, materials, preference.experienceFocus).options;
    const available = options.length ? options : drafts.slice(0, 1).map((plan) => ({ plan, label: '当前安排' }));
    mapPreviewBody.replaceChildren(...[routeComparison(available, previousDate) || paragraph('当前没有可预览的路线。')]);
  };
  previewMap.ontoggle = () => {
    if (!previewMap.isConnected) return;
    if (previewMap.open) updateDraftMap?.();
    else {
      displayedJourneyMap?.destroy();
      displayedJourneyMap = null;
      mapPreviewBody.replaceChildren();
    }
  };
  form.onchange = () => {
    const changed = read();
    if (changed.earliest) trip = changed;
    invalidateStayPlans();
    refreshLodgingChoices();
    void persist();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const changed = read();
    if (!changed.modes.length) { report('至少选一种可用交通方式。'); return; }
    if (generate.disabled) return;
    generate.disabled = true;
    generate.textContent = '正在匹配地点和住宿…';
    report('正在使用可查的数据补充候选。');
    const previous = data;
    const inProgressTrip = trip;
    const planId = activePlan?.id;
    const inputData = { ...previous, nightlyStayMode: true, onlySelectedCollections: true, hotelCandidates: hotelCandidates(),
      lodgings: previous.lodgings, activities: previous.activities };
    const discovered = await discoverPlaces(previous.demo ? '' : service || localService, changed, inputData);
    if (activePlan?.id !== planId || screen !== 1 || data !== previous || trip !== inProgressTrip) {
      generate.disabled = false;
      generate.textContent = '生成并比较方案';
      return;
    }
    const scheduled = new Map(activityCandidates(previous.activities).map((spot) => [spotKey(spot.name), spot]));
    for (const spot of discovered.activities) {
      const key = spotKey(spot.name);
      const saved = scheduled.get(key);
      scheduled.set(key, saved?.collectedSpot ? { ...spot, id: saved.id, collectedSpot: true } : spot);
    }
    data = { ...discovered, compareStrategies: true, orderedOutings: true, activities: [...scheduled.values()], lodgings: discovered.lodgings.filter((hotel) => !hotel.collected),
      nightlyStayMode: true, onlySelectedCollections: true, hotelCandidates: hotelCandidates() };
    trip = changed;
    plans = planTrip(trip, data, planningClips());
    selected = null;
    draft = null;
    go(2);
    await persist();
  };
  refreshLodgingChoices();
  refreshShelf();
  refreshOutings();
  shelf.refreshCollections = () => { refreshShelf(); refreshOutings(); refreshLodgingChoices(); };
  return stack(node('div', { className: 'preferences-layout' }, [
    shelf, node('aside', { className: 'card stack preferences-sidebar', 'aria-labelledby': 'trip-preferences-heading' }, [form]),
  ]), outingChoices, lodgingChoices, previewMap, actions(generate), expenseEditor(), catalog());
}

function activityCandidates(existing = data.activities) {
  const activities = new Map(existing.map((spot) => [spotKey(spot.name), spot]));
  for (const clip of allClips().filter((item) => !item.excluded && !isLodgingClip(item))) {
    for (const name of spotNamesForClip(clip)) {
      const key = spotKey(name);
      if (!activities.has(key)) activities.set(key, {
        id: 'collected-spot:' + key, name, duration: 60, ticket: null,
        status: 'unknown', source: clip.source, collectedSpot: true,
      });
    }
  }
  return [...activities.values()];
}

function arrangeOutings(refresh) {
  if (!trip.start || trip.days < 1) return null;
  const activities = activityCandidates();
  const linked = new Set(planningClips(activities).map((clip) => clip.placeId).filter(Boolean));
  const candidates = activities.filter((spot) => linked.has(spot.id) || !spot.collectedSpot && (spot.source || spot.automatic));
  const byName = new Map(candidates.map((spot) => [spotKey(spot.name), spot]));
  const savedRoutes = allClips().filter((clip) => !clip.excluded && clip.routeSpots?.length > 1)
    .map((clip) => spotNamesForClip(clip).map((name) => byName.get(spotKey(name))).filter(Boolean))
    .filter((stops) => stops.length > 1);
  const change = async (date, ids) => {
    data = { ...data, outingDays: { ...data.outingDays, [date]: ids } };
    invalidateStayPlans();
    refresh();
    await persist();
  };
  return card(text('h2', '安排每日景点'), paragraph('勾选景点后，拖动左侧手柄调整当天的前往顺序。当天留空时，可由系统补充景点。'),
    ...Array.from({ length: trip.days }, (_, index) => {
      const date = dateAt(trip.start, index);
      const byId = new Map(candidates.map((spot) => [spot.id, spot]));
      const chosen = (data.outingDays?.[date] || []).filter((id) => byId.has(id));
      return node('section', { className: 'stack outing-day' }, [
        node('div', { className: 'date-heading' }, [text('h3', '第 ' + (index + 1) + ' 天'), text('time', date, { dateTime: date }),
          badge(chosen.length ? chosen.length + ' 站' : '待安排')]),
        ...savedRoutes.map((stops) => actions(paragraph(stops.map(({ name }) => name).join(' → ')),
          button('按原顺序加入当天', () => {
            const ids = stops.map(({ id }) => id);
            return change(date, [...chosen.filter((id) => !ids.includes(id)), ...ids]);
          }))),
        chosen.length ? outingOrder(date, chosen, byId, change) : null,
        candidates.length ? actions(...candidates.filter((spot) => !chosen.includes(spot.id)).map((spot) => {
          const control = input('visit', spot.id, { type: 'checkbox' });
          control.onchange = () => change(date, [...chosen, spot.id]);
          return node('label', { className: 'chip' }, [control, spot.name]);
        })) : paragraph('先在「我的心动片段」勾选已关联景点的收藏。'),
        !chosen.length ? text('p', '当天留空时，可由系统补充景点。', { className: 'empty-state' }) : null]);
    }));
}

function outingOrder(date, chosen, byId, change) {
  const ordering = node('ol', { className: 'outing-order', 'data-outing-date': date });
  let markedRow;
  function clearMarker() {
    markedRow?.removeAttribute('data-drop');
    markedRow = null;
  }
  function rowAt(event) {
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest('.outing-row');
    return row?.parentElement === ordering ? row : null;
  }
  function move(from, to, keepFocus = false) {
    if (to === from || to < 0 || to >= chosen.length) return;
    const next = [...chosen];
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    const saving = change(date, next);
    if (keepFocus) {
      root.querySelector('[data-outing-date="' + date + '"]')?.querySelectorAll('.outing-handle')[to]?.focus();
    }
    return saving;
  }
  ordering.append(...chosen.map((id, position) => {
    const name = byId.get(id).name;
    const control = input('visit', id, { type: 'checkbox', checked: true });
    control.onchange = () => change(date, chosen.filter((_, index) => index !== position));
    const handle = node('button', { type: 'button', className: 'outing-handle', textContent: '⠿',
      'aria-label': '调整' + name + '的顺序，可拖动或按上下方向键', title: '拖动调整顺序', disabled: chosen.length < 2 });
    const row = node('li', { className: 'outing-row', 'data-outing-position': position },
      [handle, node('label', { className: 'chip' }, [control, (position + 1) + '. ' + name])]);
    let pointerId;
    function finish() {
      pointerId = undefined;
      row.classList.remove('outing-dragging');
      clearMarker();
    }
    handle.onpointerdown = (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      handle.setPointerCapture(event.pointerId);
      pointerId = event.pointerId;
      row.classList.add('outing-dragging');
    };
    handle.onpointermove = (event) => {
      if (event.pointerId !== pointerId) return;
      const target = rowAt(event);
      clearMarker();
      if (target && target !== row) {
        markedRow = target;
        target.dataset.drop = Number(target.dataset.outingPosition) < position ? 'before' : 'after';
      }
    };
    handle.onpointerup = (event) => {
      if (event.pointerId !== pointerId) return;
      const target = rowAt(event);
      finish();
      if (target) return move(position, Number(target.dataset.outingPosition));
    };
    handle.onlostpointercapture = finish;
    handle.onkeydown = (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      return move(position, position + (event.key === 'ArrowUp' ? -1 : 1), true);
    };
    return row;
  }));
  return ordering;
}

function isLodgingClip(clip) {
  return ['hotel-collection', 'hotel-quote', 'lodging-collection'].includes(clip.type);
}

function clipShelf() {
  const selected = new Map(allClips().filter((clip) => !clip.excluded).map((clip) => [clip.id, clip]));
  const current = [...sampleClips.map((clip) => ({ ...clip, sample: true })), ...clips]
    .filter((clip) => !isLodgingClip(clip)).map((clip) => selected.get(clip.id) || clip);
  const stays = groupedLodgingClips([...clips, ...sampleClips.map((clip) => ({ ...clip, sample: true }))]);
  const included = current.filter((clip) => selected.has(clip.id));
  const hintBox = node('div', { className: 'stack', role: 'status' }, [
    ...experienceHints.map((hint) => paragraph(hint)),
  ]);
  async function suggestExperiences(event) {
    const trigger = event.currentTarget;
    trigger.disabled = true;
    hintBox.replaceChildren(paragraph('正在整理本次体验意向…'));
    const fallback = [...new Set(included.flatMap((clip) => clip.reasons.length ? clip.reasons :
      clip.placeId ? ['想体验 ' + placeName(clip.placeId)] : []))].slice(0, 4);
    let status = '本地整理 · 可在下方确认对应活动';
    experienceHints = fallback;
    try {
      if (service) {
        const { experiences } = await requestService(service, 'api/summarize', { destination: trip.destination,
          clips: included.map(({ text: quote, reasons, required }) => ({ text: quote, reasons, required })) });
        if (experiences.length) { experienceHints = experiences; status = 'AI 推断 · 可在下方确认对应活动'; }
      }
    } catch (error) { status += '。' + error.message; }
    hintBox.replaceChildren(paragraph(status), ...(experienceHints.length ? experienceHints.map((hint) => badge(hint)) :
      [paragraph('可以给片段勾选理由，或选择对应活动。')]));
    trigger.disabled = false;
  }
  return stack(
    text('h2', '我的心动片段'),
    text('h3', '出行 · 景点'),
    paragraph(isExtension ? '侧栏里收藏的内容会出现在这里。' : '可以手动加片段，也可以用示例体验收藏流程。'),
    included.length ? actions(button('提取本次体验', suggestExperiences)) : null,
    hintBox,
    node('div', { className: 'collection-grid' }, current.map((clip) => {
      const retained = selected.has(clip.id);
      const keep = input('keepCollection', clip.id, { type: 'checkbox', checked: retained });
      keep.onchange = () => setTripCollections([clip], keep.checked);
      const linked = select('place', [['', '选择对应活动（选填）'], ...data.activities.map((spot) => [spot.id, spot.name])], clip.placeId || '');
      linked.onchange = () => changeLink(clip, { placeId: linked.value });
      const priority = input('required', 'yes', { type: 'checkbox', checked: clip.required });
      priority.onchange = () => changeLink(clip, { required: priority.checked });
      return node('article', { className: 'stack collection-card' }, [
        node('label', { className: 'chip' }, [keep, '本次采用']),
        node('div', { className: 'section-heading' }, [badge(clipTypes[clip.type]), link(['hotel-collection', 'hotel-quote'].includes(clip.type) ? '住宿来源' : '原笔记', clip.source), clip.sourceNeedsReview ? badge('来源待确认', true) : null]),
        clip.image ? node('img', { className: 'clip', src: clip.image, alt: '收藏的图片' }) : null,
        clip.text ? text('p', clip.text) : null,
        clip.routeSpots?.length > 1 ? paragraph('已收藏路线 · ' + clip.routeSpots.join(' → ')) :
          clip.spotName ? paragraph('已关联景点 · ' + clip.spotName) : null,
        clip.reasons.length ? paragraph(clip.reasons.join(' · ')) : null,
        retained && !(clip.routeSpots?.length > 1) ? linked : null, retained ? actions(node('label', { className: 'chip' }, [priority, '最想体验']),
          button('收藏理由', () => showReasons(dialog, dialogContent, clip, service || localService, changeClip))) : null,
      ]);
    })),
    text('h3', '住宿 · 酒店与民宿'),
    stays.length ? list(stays.map(({ hotel, materials }) => {
      const keep = input('keepHotel', hotel.id, { type: 'checkbox', checked: materials.some((clip) => selected.has(clip.id)) });
      keep.onchange = () => setTripCollections(materials, keep.checked);
      return node('label', { className: 'chip' }, [keep, hotel.name]);
    })) : paragraph('还没有住宿收藏。'),
    actions(button('刷新收藏', () => syncTripCollections(true))),
  );
}

async function setTripCollections(materials, keep) {
  const ids = new Set(materials.map((clip) => clip.id));
  const existing = new Set(links.map((item) => item.materialId));
  sampleClips = sampleClips.map((clip) => ids.has(clip.id) ? { ...clip, excluded: !keep } : clip);
  links = keep ? [...links, ...materials.filter((clip) => !clip.sample && !existing.has(clip.id))
    .map((clip) => ({ materialId: clip.id, placeId: '', required: false }))] : links.filter((item) => !ids.has(item.materialId));
  invalidateStayPlans();
  document.querySelector('#trip-collection-shelf')?.refreshCollections?.();
  await persist();
}

let syncingCollections = false;
async function syncTripCollections(manual = false) {
  if (!activePlan || screen !== 1 || dialog.open || syncingCollections) return;
  const planId = activePlan.id;
  const shelf = document.querySelector('#trip-collection-shelf');
  syncingCollections = true;
  try {
    await planWrites;
    const previous = JSON.stringify(clips);
    await refreshWorkbench();
    if (activePlan?.id === planId && screen === 1 && shelf?.isConnected && !dialog.open &&
        (manual || previous !== JSON.stringify(clips))) shelf.refreshCollections();
  } catch (error) {
    if (manual && activePlan?.id === planId) report('刷新收藏失败。' + error.message);
  } finally { syncingCollections = false; }
}

async function changeClip(updated) {
  if (sampleClips.some((item) => item.id === updated.id)) sampleClips = sampleClips.map((item) => item.id === updated.id ? updated : item);
  else {
    const known = clips.some((item) => item.id === updated.id);
    const saved = await putMaterial(updated, known);
    if (!known && activePlan && !links.some((item) => item.materialId === saved.id)) links.push({ materialId: saved.id, placeId: '', required: false });
    await refreshWorkbench();
  }
  if (activePlan && screen === 1) invalidateStayPlans();
  await persist();
  if (!activePlan || screen === 1) render();
}

async function changeLink(clip, change) {
  if (sampleClips.some((item) => item.id === clip.id)) sampleClips = sampleClips.map((item) => item.id === clip.id ? { ...item, ...change } : item);
  else links = links.map((item) => item.materialId === clip.id ? { ...item, ...change } : item);
  invalidateStayPlans();
  await persist();
  render();
}

function addNamedCollection(lodging) {
  const name = input('name', '', { required: true, maxLength: lodging ? 120 : 100 });
  const note = node('textarea', { name: 'note', rows: 3, maxLength: 500 });
  const source = input('source', '', { type: 'url', placeholder: 'https://…' });
  const type = select('lodgingType', [['hotel', '酒店'], ['homestay', '民宿']], 'hotel');
  const address = input('address', '', { maxLength: 160 });
  const room = input('room', '', { maxLength: 120 });
  const stay = select('stayMode', [['', '还不确定'], ['date', '具体入住日期'], ['day', '行程第几晚']], '');
  const first = input('firstNight', '', { type: 'date' });
  const last = input('lastNight', '', { type: 'date' });
  const day = input('stayDay', '', { type: 'number', min: 1, max: 5, step: 1 });
  const dateFields = grid(field('入住日期', first), field('退房日期（选填，默认次日）', last));
  const dayField = field('第几晚', day);
  stay.onchange = () => {
    dateFields.hidden = stay.value !== 'date';
    dayField.hidden = stay.value !== 'day';
    first.required = !dateFields.hidden;
    day.required = !dayField.hidden;
  };
  stay.onchange();
  const status = text('p', '', { role: 'status' });
  const saveButton = submit('保存收藏');
  const form = node('form', { className: 'stack' }, [
    field(lodging ? '住宿名称' : '景点名称', name),
    ...(lodging ? [field('住宿类型', type), field('位置（选填）', address), field('房型（选填）', room),
      field('入住意向', stay), dateFields, dayField] : []),
    field('想记下的信息（选填）', note), field('来源链接（选填）', source), status,
    actions(saveButton, button('取消', () => dialog.close())),
  ]);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const title = name.value.trim();
    if (!title) { status.textContent = '请填写名称。'; return; }
    if (source.value && !safeUrl(source.value)) { status.textContent = '请输入有效的 HTTPS 链接。'; return; }
    if (lodging && stay.value === 'date' && last.value && last.value <= first.value) {
      status.textContent = '退房日期必须晚于入住日期。'; return;
    }
    const clip = { id: id(), type: 'post', title, text: note.value.trim() || title, source: source.value.trim(), created: Date.now(), reasons: [] };
    if (lodging) {
      clip.type = 'lodging-collection';
      clip.hotel = normalizeManualLodging({ name: title, type: type.value, text: clip.text, source: clip.source,
        address: address.value, roomName: room.value,
        firstNight: stay.value === 'date' ? first.value : '', lastNight: stay.value === 'date' ? last.value : '',
        stayDay: stay.value === 'day' ? Number(day.value) : null });
      if (!clip.hotel) { status.textContent = '请核对住宿名称、类型和来源。'; return; }
    } else clip.spotName = title;
    saveButton.disabled = true;
    try {
      await putMaterial(clip);
      await refreshWorkbench();
      dialog.close();
      render();
    } catch (error) { status.textContent = error.message; saveButton.disabled = false; }
  };
  openDialog(text('h2', lodging ? '写住宿收藏' : '写景点收藏'), form);
}

function addClipDialog() {
  const type = select('type', Object.entries(clipTypes).filter(([type]) => !isLodgingClip({ type })), 'post');
  const quote = node('textarea', { name: 'quote', rows: 3, maxLength: 6000, required: true });
  const image = input('image', null, { type: 'file', accept: 'image/*' });
  const imageField = field('上传图片或已裁剪的截图', image);
  const source = input('source', '', { type: 'url', placeholder: 'https://…' });
  const status = text('p', '', { role: 'status' });
  const saveButton = submit('保存片段');
  const form = node('form', { className: 'stack' }, [field('类型', type), field('文字', quote), imageField,
    field('来源链接（选填）', source), status, actions(saveButton, button('取消', () => dialog.close()))]);
  type.onchange = () => {
    const wantsImage = type.value === 'image' || type.value === 'image-text';
    quote.required = !wantsImage;
    image.required = wantsImage;
    imageField.hidden = !wantsImage;
  };
  type.onchange();
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!quote.value.trim() && !image.files[0]) { status.textContent = '请填写文字或上传图片。'; return; }
    if (source.value && !safeUrl(source.value)) { status.textContent = '请输入有效的 HTTPS 链接。'; return; }
    saveButton.disabled = true;
    try {
      const clip = { id: id(), type: type.value, text: quote.value.trim(), image: !imageField.hidden && image.files[0] ? await imageData(image.files[0]) : null,
        imageKind: !imageField.hidden && image.files[0] ? 'upload' : '',
        source: source.value.trim(), reasons: [], required: false, created: Date.now() };
      await changeClip(clip);
      showReasons(dialog, dialogContent, clip, service || localService, changeClip);
    } catch (error) { status.textContent = error.message; saveButton.disabled = false; }
  };
  openDialog(text('h2', '添加收藏片段'), form);
}

function groupedLodgingClips(materials) {
  const selected = materials.filter(isLodgingClip);
  const aliases = hotelCollectionAliases(clips);
  const groups = new Map(collectedHotels(selected, aliases).map((hotel) => [hotel.id, { hotel, materials: [] }]));
  for (const clip of selected) {
    if (clip.hotel) {
      const key = hotelCollectionKey(clip.hotel);
      groups.get(aliases.get(key) || key)?.materials.push(clip);
    } else if (clip.quote) {
      const match = [...groups.values()].find(({ hotel }) => hotel.source && hotel.source === clip.source);
      const key = 'quote-' + JSON.stringify([clip.source, clip.quote.hotel.normalize('NFKC')]);
      const group = match || groups.get(key);
      if (group) group.materials.push(clip);
      else groups.set(key, { hotel: { id: clip.id, name: clip.quote.hotel, type: lodgingTypeFromName(clip.quote.hotel), source: clip.source }, materials: [clip] });
    }
  }
  for (const clip of selected) {
    if (!clip.presetStay) continue;
    const group = groups.get(clip.presetStay.id);
    if (group) {
      [group.hotel] = mergeSelectedLodgings([group.hotel], [clip.presetStay]);
      group.materials.push(clip);
    } else groups.set(clip.presetStay.id, { hotel: clip.presetStay, materials: [clip] });
  }
  return [...groups.values()];
}

function hotelCandidates() {
  const groups = groupedLodgingClips(allClips().filter((clip) => !clip.excluded));
  const candidates = groups.map(({ hotel, materials }) => {
    const snapshots = materials.flatMap((clip) => clip.quote ? [clip.quote] : []).sort((a, b) => b.at - a.at);
    const rooms = new Map((hotel.roomOptions || []).map((name) => [name.normalize('NFKC').replace(/\s+/gu, ''), name]));
    for (const clip of materials) {
      const raw = clip.hotel?.text || '';
      const room = clip.quote?.room || clip.hotel?.roomName ||
        (/^[^\n¥￥]{2,80}(?:房|套房|双床|大床|标准间)(?:\s*[（(][^）)]+[）)])?$/u.test(raw) ? raw : '');
      if (room) rooms.set(room.normalize('NFKC').replace(/\s+/gu, ''), room);
    }
    return { ...hotel, city: lodgingCity(hotel), collected: true, snapshots: [...(hotel.snapshots || []), ...snapshots], roomOptions: [...rooms.values()] };
  });
  return mergeSelectedLodgings(candidates, data.hotelCandidates);
}

function arrangeHotels(preference, onChange) {
  if (preference.days <= 1 || !preference.start) return null;
  const candidates = hotelCandidates();
  const choices = { ...data, nightlyStayMode: true, compareStrategies: true, hotelCandidates: candidates };
  const hotels = stayCandidatePool(preference, choices);
  const empty = !candidates.length && !hotels.length ? '尚未勾选住宿收藏。生成方案时会查找可用的住宿候选。' :
    !hotels.length ? '已勾选的住宿均不符合当前类型。可以更改住宿偏好或勾选其他住宿。' : '';
  const filtered = candidates.filter(({ id }) => !hotels.some((hotel) => hotel.id === id)).length;
  return card(text('h2', '安排住宿'),
    empty ? text('p', empty, { className: 'empty-state', role: 'status' }) :
      filtered ? paragraph('有 ' + filtered + ' 家已勾选住宿因当前类型筛选未展示。') : null,
    paragraph('每晚最多选一家，两种方案都会保留已选住宿。留空时，系统会从可用候选中推荐。'),
    ...Array.from({ length: preference.days - 1 }, (_, index) => {
      const night = dateAt(preference.start, index);
      const checkout = dateAt(night, 1);
      const fixed = Boolean(data.stayNights?.[night]?.length);
      const [selected] = nightlyLodgings(preference, choices, night);
      const fee = selected ? pricePlan({ stays: [{ hotel: selected, checkIn: night, checkOut: checkout }] }, preference, data)
        .expenses.items.find(({ category }) => category === 'lodging') : null;
      const controls = [];
      const rows = hotels.map((hotel) => {
        const control = input('stayNight', hotel.id, { type: 'checkbox', checked: selected?.id === hotel.id });
        const room = select('stayRoom', [['', '房型待定'], ...(hotel.roomOptions || []).map((name) => [name, name])],
          data.stayRooms?.[night]?.[hotel.id] || '');
        const roomField = field('选择房型', room);
        const matchesIntent = matchesCollectedNight(hotel, preference, night);
        roomField.hidden = !control.checked || !hotel.roomOptions?.length;
        room.onchange = async () => {
          data.stayRooms = { ...data.stayRooms, [night]: { ...data.stayRooms?.[night], [hotel.id]: room.value } };
          data.stayNights = { ...data.stayNights, [night]: [hotel.id] };
          invalidateStayPlans();
          onChange();
          await persist();
        };
        controls.push({ control, roomField, hasRooms: Boolean(hotel.roomOptions?.length) });
        control.onchange = async () => {
          const chosen = control.checked ? hotel.id : '';
          for (const row of controls) {
            row.control.checked = row.control.value === chosen;
            row.roomField.hidden = !row.control.checked || !row.hasRooms;
          }
          data.stayNights = { ...data.stayNights, [night]: chosen ? [chosen] : [] };
          data.flexibleNights = { ...data.flexibleNights, [night]: false };
          invalidateStayPlans();
          onChange();
          await persist();
        };
        return node('article', { className: 'stay-option stack' }, [
          hotel.photo?.src ? placePhoto(hotel.photo, hotel.name) : null,
          node('label', { className: 'chip' }, [control, text('strong', hotel.name)]),
          hotel.address ? paragraph(hotel.address) : null,
          control.checked && fee?.amount != null ? text('p', moneyIn(fee.amount, fee.currency) +
            (fee.max > fee.amount ? ' 至 ' + moneyIn(fee.max, fee.currency) : '') + ' · ' + expenseStates[fee.state], { className: 'hotel-price' }) :
            hotel.priceHint ? text('p', hotel.priceHint + ' · 价格参考', { className: 'hotel-price' }) :
              control.checked ? paragraph('住宿费用待补充') : null,
          matchesIntent ? badge('符合收藏时选的日期') : hotel.stayIntents?.length ? paragraph('与收藏日期不同，仍可选择。') : null,
          roomField,
        ]);
      });
      return node('section', { className: 'stack stay-night' }, [
        node('div', { className: 'date-heading' }, [text('h3', night + ' 至 ' + checkout),
          badge(selected ? '已选住宿' : '住宿待定', !selected)]),
        fixed && !selected ? paragraph('此前选定的住宿已不在当前候选中。请重新勾选该住宿、调整类型或为本晚另选。') :
          hotels.length && !selected ? paragraph('可直接选择本晚住宿，也可留空让系统推荐。') : null,
        rows.length ? node('div', { className: 'nightly-stay-options' }, rows) : null,
      ]);
    }),
  );
}

function catalog() {
  const components = [];
  if (data.terminal) components.push(paragraph('抵离地点 · ' + data.terminal.name));
  for (const lodging of data.lodgings) {
    if (lodging.snapshot) {
      components.push(paragraph(lodging.name + ' · ' + lodging.snapshot.room + ' · 查价快照'),
        button('移除本次使用的报价', async () => {
          data.lodgings = data.lodgings.filter((hotel) => hotel.id !== lodging.id);
          render();
          await persist();
        }));
      continue;
    }
    components.push(paragraph(lodging.name + ' · ' + money(lodging.nightly) + (lodging.nightlyMax ? '–' + money(lodging.nightlyMax) : '') +
      ' / 间夜 · 每间 ' + lodging.capacity + ' 人'));
  }
  for (const spot of data.activities) components.push(paragraph(spot.name + ' · ' + duration(spot.duration)));
  if (data.routes.length) components.push(paragraph('已记录 ' + data.routes.length + ' 条交通数据'));
  return node('details', { className: 'card catalog-details' }, [text('summary', '地点与报价 · 可选补充'), stack(
    paragraph(data.demo ? '示例地点与路段已预填，可以补充。' : '添加候选住宿、活动与抵离地点。可先使用手边的报价和路线。'),
    ...components,
    ...clips.filter((clip) => clip.type === 'hotel-quote' && clip.quote).map((clip) =>
      actions(paragraph(clip.text + ' · ' + (clip.quote.stayTotal == null ? '总价待核实' : money(clip.quote.stayTotal))), button('用于这趟旅行', async () => {
        if (data.lodgings.some((hotel) => hotel.id === clip.id)) return;
        data.lodgings.push({ id: clip.id, name: clip.quote.hotel, type: 'hotel', source: clip.source, snapshot: clip.quote });
        render();
        await persist();
      }))),
    actions(button('添加住宿', () => addPlace('lodging')), button('添加活动', () => addPlace('spot')),
      button(data.terminal ? '更改抵离地点' : '添加抵离地点', () => addPlace('terminal')),
      places().length > 1 ? button('添加或查询路段', addRoute) : null))]);
}

function addPlace(kind) {
  const isStay = kind === 'lodging';
  const isSpot = kind === 'spot';
  const place = input('name', kind === 'terminal' ? data.terminal?.name : '', { required: true, maxLength: 100 });
  const status = text('p', '', { role: 'status' });
  const form = node('form', { className: 'stack' }, [
    field('名称', place),
    isStay ? grid(field('类型', select('type', [['hotel', '酒店'], ['homestay', '民宿']], 'hotel')),
      numberField('每间最多可住人数', 'capacity', 2, { min: 1, max: 30, required: true }),
      numberField('每晚每间最低报价（元）', 'nightly', null),
      numberField('每晚每间最高报价（选填）', 'maximum', null),
      numberField('可用房间数（选填）', 'availableRooms', null, { max: 500 }),
      field('报价日期（选填）', input('quoteDate', '', { type: 'date' }))) : null,
    isSpot ? grid(numberField('预计停留分钟数', 'duration', 60, { min: 10, max: 600, required: true }),
      numberField('每人门票（免费填 0）', 'ticket', null),
      field('开放时间（已知时填写）', input('opens', '', { type: 'time' })),
      field('关闭时间（已知时填写）', input('closes', '', { type: 'time' })),
      field('已核实的出行日期（选填）', input('validOn', '', { type: 'date' })),
      field('预约说明（选填）', input('reservation', '', { maxLength: 150 }))) : null,
    kind !== 'terminal' ? field('报价或公告来源（选填）', input('url', '', { type: 'url' })) : null,
    status, actions(submit('保存'), button('取消', () => dialog.close())),
  ]);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const name = val(values, 'name');
    const source = val(values, 'url');
    if (!name) { status.textContent = '请输入名称。'; return; }
    if (source && !safeUrl(source)) { status.textContent = '请输入有效的 HTTPS 来源链接。'; return; }
    if (isStay) {
      const nightly = num(values, 'nightly');
      const nightlyMax = num(values, 'maximum');
      if (nightlyMax != null && (nightly == null || nightlyMax < nightly)) { status.textContent = '最高报价必须大于或等于最低报价。'; return; }
      data.lodgings.push({ id: id(), name, type: val(values, 'type'), capacity: num(values, 'capacity'), nightly, nightlyMax, availableRooms: num(values, 'availableRooms'), source, quoteDate: val(values, 'quoteDate') });
    } else if (isSpot) {
      const validOn = val(values, 'validOn');
      const opens = val(values, 'opens');
      const closes = val(values, 'closes');
      if (opens && closes && opens >= closes) { status.textContent = '开放时间应早于关闭时间。'; return; }
      data.activities.push({ id: id(), name, duration: num(values, 'duration'), ticket: num(values, 'ticket'), opens, closes,
        validOn, status: validOn && source ? 'confirmed' : 'unknown', evidence: source ? [{ subject: '开放与预约', fact: val(values, 'reservation') || '用户提供的说明', source, date: validOn }] : [] });
    } else {
      const oldId = data.terminal?.id;
      if (oldId && data.terminal.name !== name) data.routes = data.routes.filter((leg) => leg.from !== oldId && leg.to !== oldId);
      data.terminal = { id: oldId || id(), name };
    }
    dialog.close();
    await persist();
    render();
  };
  openDialog(text('h2', isStay ? '填写住宿报价' : isSpot ? '添加想体验的地点' : '抵离地点'), form);
}

function addRoute() {
  const points = places().map((place) => [place.id, place.name]);
  const formStatus = text('p', '', { role: 'status' });
  const form = node('form', { className: 'stack' }, [
    grid(field('从', select('from', points, points[0][0])), field('到', select('to', points, points[1][0])),
      field('交通方式', select('mode', Object.entries(travelModes), 'transit')), numberField('预计分钟数', 'minutes', null, { min: 1, max: 600, required: true }),
      numberField('票价（打车填每车，其余每人）', 'fare', null)),
    node('label', { className: 'chip' }, [input('symmetric', 'yes', { type: 'checkbox' }), '反向也使用这个估算']),
    formStatus, actions(submit('保存路段'), service ? button('查询高德', lookup) : null, button('取消', () => dialog.close())),
  ]);
  let routeSource = '用户填报';
  async function lookup(event) {
    const values = new FormData(form);
    const trigger = event.currentTarget;
    trigger.disabled = true;
    formStatus.textContent = '正在查询…';
    try {
      const result = await requestService(service, 'api/route', { city: trip.destination.split('·')[0].trim(), from: placeName(val(values, 'from')), to: placeName(val(values, 'to')), mode: val(values, 'mode') });
      form.elements.minutes.value = result.minutes;
      form.elements.fare.value = result.fare ?? '';
      routeSource = '高德 ' + new Date().toLocaleDateString('zh-CN');
      formStatus.textContent = '高德匹配「' + result.from + '」到「' + result.to + '」。请核对后保存。';
    } catch (error) { formStatus.textContent = error.message; }
    finally { trigger.disabled = false; }
  }
  form.oninput = () => { routeSource = '用户填报'; };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const item = { from: val(values, 'from'), to: val(values, 'to'), mode: val(values, 'mode'), minutes: num(values, 'minutes'),
      fare: num(values, 'fare'), symmetric: values.has('symmetric'), source: routeSource };
    if (item.from === item.to) { formStatus.textContent = '起点与终点需要不同。'; return; }
    data.routes = data.routes.filter((leg) => leg.from !== item.from || leg.to !== item.to || leg.mode !== item.mode);
    data.routes.push(item);
    dialog.close();
    await persist();
    render();
  };
  openDialog(text('h2', '补充景点间交通'), form);
}

function metric(label, value) {
  return node('div', {}, [text('span', label), text('strong', value, { className: 'amount key-value' })]);
}

function expenseStatus(state) {
  return text('span', expenseStates[state], { className: 'badge status-' + state });
}

function moneyIn(amount, currency = 'CNY') {
  if (amount == null) return '待补充';
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(amount);
}

function expenseEditor() {
  const entries = (data.expenses || []).filter((entry) => !entry.deleted);
  const removed = (data.expenses || []).filter((entry) => entry.deleted);
  return node('section', { className: 'card stack', 'id': 'expense-editor' }, [
    text('h2', '编辑费用', { tabIndex: -1 }),
    paragraph('已有费用请从对应项目补充或修正。另有支出时，再新增独立费用。'),
    actions(button('新增独立费用', () => openExpense())),
    ...ticketDateMismatches(entries, plans).map((change) => node('section', { className: 'inline-notice stack expense-date-mismatch' }, [
      text('strong', change.name + ' · ' + moneyIn(change.entry.amount, change.entry.currency)),
      paragraph('原费用日期 ' + change.from + ' → 当前到访日期 ' + change.to),
      change.conflict ? paragraph('目标日期已有费用记录，请核对后选择保留哪笔。') : null,
      actions(button(change.conflict ? '查看费用冲突' : '确认重新关联', () => openExpenseReassociation(change))),
    ])),
    ...entries.map((entry) => node('div', { className: 'stack expense-entry' }, [node('div', { className: 'section-heading' }, [
      text('strong', entry.name), expenseStatus(entry.state), badge(entry.target ? '覆盖原项目' : '独立费用'),
    ]), paragraph([expenseCategories[entry.category], moneyIn(entry.amount, entry.currency), expenseUnits[entry.unit],
      entry.quantity == null ? '' : '数量 ' + entry.quantity, entry.source, entry.checkedAt, entry.note].filter(Boolean).join(' · ')),
    link('查看费用来源', entry.sourceUrl),
    entry.history.length ? node('details', {}, [text('summary', '修改记录'),
      list(entry.history.map((prior) => [moneyIn(prior.amount, prior.currency), expenseStates[prior.state], prior.source,
        ticketExpenseTarget(prior.target)?.date,
        prior.reassociatedAt ? '改期确认于 ' + new Date(prior.reassociatedAt).toLocaleString('zh-CN') : '',
        prior.checkedAt, prior.note].filter(Boolean).join(' · ')))]) : null,
    entry.originalTarget ? paragraph('原始费用日期 ' + ticketExpenseTarget(entry.originalTarget)?.date) : null,
    actions(button('修改', () => openExpense(entry)), button('删除', () =>
      confirmRemove('删除这笔费用？', entry.target ? '删除补充记录后，原费用信息重新生效。' : '这笔费用将从计算中移除。',
        () => saveExpense({ ...entry, deleted: true, updatedAt: Date.now(), history: [...entry.history, entry] }))))])),
    removed.length ? node('details', {}, [text('summary', '已删除的费用记录'),
      list(removed.map((entry) => [entry.name, moneyIn(entry.amount, entry.currency), expenseStates[entry.state],
        entry.source, entry.checkedAt].filter(Boolean).join(' · ')))]) : null]);
}

function openExpenseReassociation(change) {
  const { entry, conflict, from, to, name } = change;
  const status = text('p', '', { role: 'status' });
  const describe = (record, date) => stack(text('strong', date + ' · ' + moneyIn(record.amount, record.currency)),
    paragraph('来源 ' + (record.source || (record.sourceUrl ? '见链接' : '未填写'))), link('查看来源', record.sourceUrl));
  const confirm = button(conflict ? '改期并停用目标费用' : '确认改期', async () => {
    confirm.disabled = true;
    try {
      const revised = reassociateTicketExpense(data.expenses, plans, change, Boolean(conflict));
      await saveExpenses(revised);
      dialog.close();
      render();
      report('已将 ' + name + ' 的费用关联到 ' + to + '。');
    } catch (error) {
      status.textContent = error.message;
      confirm.disabled = false;
    }
  }, true);
  openDialog(text('h2', conflict ? '选择要保留的费用' : '确认费用改期'),
    paragraph('原费用日期 ' + from + ' → 当前到访日期 ' + to),
    describe(entry, from),
    conflict ? stack(describe(conflict, to), paragraph('停用的目标费用仍会留在历史中。')) : null,
    status, actions(confirm, conflict ? button('保留目标费用和原日期', () => dialog.close()) : null,
      button('取消', () => dialog.close())));
}

function openExpense(base = {}) {
  const status = text('p', '', { role: 'status' });
  const state = select('state', Object.entries(expenseStates).filter(([key]) => key !== 'system' || base.state === 'system'), base.state || 'user');
  const amount = input('amount', base.amount, { type: 'number', min: 0, max: 10000000, step: '0.01' });
  const form = node('form', { className: 'stack' }, [
    field('费用名称', input('name', base.name, { required: true, maxLength: 120 })),
    grid(base.target ? paragraph(expenseCategories[base.category]) : field('费用类别', select('category', Object.entries(expenseCategories), base.category || 'lodging')),
      field('币种', input('currency', base.currency || 'CNY', { required: true, maxLength: 3 })),
      field('数据状态', state), field('金额', amount),
      field('计价方式', select('unit', Object.entries(expenseUnits), base.unit || 'group')),
      numberField('计价数量（例如两间三晚填 6）', 'quantity', base.quantity, { min: 1, max: 1000, step: 1 })),
    grid(field('来源或估算依据（选填）', input('source', base.source, { maxLength: 250 })),
      field('来源链接（选填）', input('sourceUrl', base.sourceUrl, { type: 'url' })),
      field('核实日期（已核实时必填）', input('checkedAt', base.checkedAt, { type: 'date' }))),
    field('备注（选填）', node('textarea', { value: base.note || '', rows: 2, maxLength: 500 })),
    status, actions(submit('保存费用'), button('取消', () => dialog.close())),
  ]);
  function updateAmount() {
    amount.disabled = state.value === 'missing';
    amount.required = !amount.disabled;
  }
  state.onchange = updateAmount;
  updateAmount();
  form.onsubmit = async (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const saveButton = form.querySelector('[type=submit]');
    saveButton.disabled = true;
    try {
      if (!base.target && !amount.disabled && /^(?:room|roomNight|vehicle)$/u.test(fieldValue('unit')) && !num(fields, 'quantity')) {
        throw new Error('独立费用按房间数、间夜数或车辆数计价时，请填写计价数量。');
      }
      await saveExpense({ id: base.id || id(), target: base.target, originalTarget: base.originalTarget, name: fieldValue('name'),
        category: base.target ? base.category : fieldValue('category'),
        currency: fieldValue('currency'), state: state.value, amount: amount.disabled ? null : num(fields, 'amount'),
        unit: fieldValue('unit'), quantity: num(fields, 'quantity'), source: fieldValue('source'),
        sourceUrl: fieldValue('sourceUrl'), checkedAt: fieldValue('checkedAt'), note: fieldValue('note'),
        updatedAt: Date.now(), history: base.id ? [...(base.history || []), base] : [] });
      dialog.close();
      render();
    } catch (error) { status.textContent = error.message; saveButton.disabled = false; }
    function fieldValue(name) { return val(fields, name); }
  };
  openDialog(text('h2', base.id ? '修改费用' : base.target ? '补充或修正费用' : '新增独立费用'), form);
}

async function saveExpense(entry) {
  const expenses = [...(data.expenses || [])];
  const index = expenses.findIndex((item) => item.id === entry.id);
  if (index === -1) expenses.push(entry);
  else expenses[index] = entry;
  await saveExpenses(expenses);
}

async function saveExpenses(expenses) {
  const previous = data;
  const previousPlans = plans;
  const previousSelected = selected;
  const next = { ...data, expenses: normalizeExpenses(expenses) };
  data = next;
  plans = plans.map((plan) => pricePlan(plan, trip, next));
  if (selected) selected = pricePlan(selected, trip, next);
  try { await persist({ propagateError: true }); }
  catch (error) {
    if (data === next) { data = previous; plans = previousPlans; selected = previousSelected; }
    throw error;
  }
}
function totalLabel(plan, includeCoverage = true) {
  const { currencies, pending } = plan.expenses;
  const amounts = Object.entries(currencies).map(([currency, subtotal]) => moneyIn(subtotal.total, currency) +
    (subtotal.max === subtotal.total ? '' : ' 至 ' + moneyIn(subtotal.max, currency)));
  return amounts.length ? amounts.join(' / ') + (pending && includeCoverage ? '（部分费用）' : '') : '暂无可计算预算';
}
function fillExpense(item) {
  openExpense({ target: item.key, name: item.name, category: item.category, amount: item.amount,
    currency: item.currency, state: 'user' });
}
function budgetList(plan, editable = false, comparison = false) {
  const { items, currencies, pending } = plan.expenses;
  return node('div', { className: 'stack budget-breakdown' }, [
    node('div', { className: 'section-heading' }, [text('h4', '费用明细'),
      paragraph('你的' + (trip.budgetKind === 'soft' ? '预算目标' : '预算上限') + ' · ' + (trip.budget == null ? '未设置' : money(trip.budget)))]),
    Object.keys(currencies).length > 1 ? paragraph('不同币种分别汇总。') : null,
    ...Object.entries(currencies).map(([currency, subtotal]) => node('div', { className: 'metrics budget-subtotals' }, [
      metric('已核实小计', moneyIn(subtotal.verified, currency)), metric(comparison ? '用户录入小计' : '用户估算小计', moneyIn(subtotal.user, currency)),
      metric('系统估算小计', moneyIn(subtotal.system, currency)),
      comparison ? metric('已有金额小计', moneyIn(subtotal.total, currency) +
        (subtotal.max > subtotal.total ? ' 至 ' + moneyIn(subtotal.max, currency) : '')) :
        metric(pending ? '人均可计算' : '人均费用', moneyIn(subtotal.total / trip.travelers, currency)),
    ])),
    comparison && plan.expenses.categories.lodging?.missing ? paragraph('住宿费用待补，未报价部分尚未计入。') : null,
    comparison && pending ? paragraph('其他待补项目 · ' + items.filter(({ category, amount }) => category !== 'lodging' && amount == null).length + ' 项，见下方分类。') : null,
    pending ? text('p', pending + ' 项待补充。当前合计仅包含已有金额的项目。', { className: 'inline-notice' }) :
      paragraph(items.length + ' 项有可计算费用。'),
    ...Object.entries(expenseCategories).map(([category, label]) => {
      const group = items.filter((item) => item.category === category);
      const missing = group.filter(({ amount }) => amount == null).length;
      return node('details', { className: 'expense-details' }, [
        text('summary', label + ' · ' + (group.length ? group.length + ' 项' : '本行程无此项') + (missing ? ' · ' + missing + ' 项待补充' : '')),
        ...group.map((item) => node('div', { className: 'stack expense-entry' }, [node('div', { className: 'section-heading' }, [text('strong', item.name),
          expenseStatus(item.state)]),
        paragraph([moneyIn(item.amount, item.currency) + (item.max > item.amount ? ' 至 ' + moneyIn(item.max, item.currency) : ''),
          item.source, item.checkedAt, item.note, datedTicketReminder(item)].filter(Boolean).join(' · ')),
        link('查看费用来源', item.sourceUrl),
        item.original ? paragraph('覆盖的原金额 · ' + moneyIn(item.original.amount, item.original.currency)) : null,
        item.packageOriginal ? paragraph('整段报价 ' + moneyIn(item.packageOriginal.amount, item.packageOriginal.currency) + ' 保留为参考，按各晚重新核算。') : null,
        editable ? node('div', { className: 'actions no-print' }, [
          item.id ? button('修改费用', () => openExpense(data.expenses.find(({ id }) => id === item.id))) :
            button(item.amount == null ? '补充费用' : '修正金额', () => fillExpense(item)),
        ]) : null,
        editable && item.alternatives?.length && !item.original ? node('details', { className: 'no-print' }, [
          text('summary', '按晚补充'), paragraph('整段报价不会平摊。补充某一晚后，其余晚次按各自可用的报价计算。'),
          ...item.alternatives.map((night) => button(night.name, () => fillExpense(night))),
        ]) : null])),
      ]);
    })]);
}
function clipDetails(plan) {
  const retained = planningClips().filter((clip) => clip.placeId && plan.chosen.includes(clip.placeId));
  const omitted = planningClips().filter((clip) => !clip.placeId || !plan.chosen.includes(clip.placeId));
  return stack(
    retained.length ? paragraph('保留收藏 · ' + retained.map((clip) => clip.reasons[0] || placeName(clip.placeId)).join('、')) : null,
    omitted.length ? paragraph('待安排或未关联 · ' + omitted.map((clip) => clip.reasons[0] || (clip.placeId ? placeName(clip.placeId) : clip.text.trim().slice(0, 18) || clipTypes[clip.type])).join('、')) : null,
  );
}
function openCasePreferences(target) {
  go(1);
  const section = document.querySelector(target);
  const control = section?.querySelector('button, input, select') || document.querySelector('#trip-preferences button');
  if (control) control.focus();
  else section?.focus();
}

function editCheckedExpense(item, defaults) {
  const saved = item.id && (data.expenses || []).find(({ id }) => id === item.id);
  if (saved) openExpense(saved);
  else if (defaults) openExpense({ target: item.key, name: item.name, category: item.category, currency: item.currency,
    state: 'user', ...defaults });
  else fillExpense(item);
}

function completenessPanel(comparison) {
  const result = checkCaseCompleteness(trip, data, comparison, plans);
  const panel = node('details', { className: 'card case-check', id: 'case-completeness',
    open: new URL(location.href).searchParams.get('case-check') === activePlan.id });
  panel.ontoggle = () => {
    if (!panel.isConnected) return;
    const url = new URL(location.href);
    if (panel.open) url.searchParams.set('case-check', activePlan.id);
    else url.searchParams.delete('case-check');
    if (url.href !== location.href) history.replaceState(null, '', url);
  };
  const jumpToStay = () => openCasePreferences('#trip-stay-choices');
  const group = (name, ...children) => node('section', { className: 'case-check-group stack' }, [text('h3', name), ...children]);
  const feeGroup = (name, keys) => keys.map((key) => {
    const category = result.categories.find((entry) => entry.key === key);
    const impacts = {
      tickets: '主要影响门票和全程预算。若两套路线不同，也会影响费用口径。',
      transit: '影响当地交通预算。会因住宿或交通方式改变的路段，也影响两套方案的通勤比较。',
      meals: '影响全程预算。共同餐饮支出通常不影响方案能否生成。',
      roundTrip: '影响全程预算。往返安排相同时，可稍后补充。',
    };
    return node('details', { className: 'case-check-fees' }, [
      text('summary', name + ' · ' + category.missing + ' 项待补充 / ' + category.rows.length + ' 项'),
      ...category.rows.map((item) => {
        const leg = result.transit.get(item.key);
        const summary = [moneyIn(item.amount, item.currency), leg ? duration(leg.minutes) : '',
          leg ? '交通方式：' + leg.mode : '', item.source, item.checkedAt, datedTicketReminder(item)].filter(Boolean).join(' · ');
        const gap = item.amount == null ? key === 'roundTrip' ? '待补：出发城市、交通方式、单双程及每人金额。' :
          key === 'meals' ? '待补：每日每人金额、币种和估算依据。' :
          key === 'transit' ? '待补：适用的费用、计价方式' + (leg?.minutes == null ? '和耗时' : '') + '。' :
          '待补：适用票价、计价单位和来源。' : leg && leg.minutes == null ? '待补：路段耗时。' : '';
        return node('article', { className: 'case-check-row stack' }, [
          node('div', { className: 'section-heading' }, [text('strong', item.name), expenseStatus(item.state)]),
          paragraph(summary), gap ? paragraph(gap + ' ' + impacts[key]) : null,
          actions(link('查看来源', item.sourceUrl),
            item.amount == null ? button('补充费用', () => editCheckedExpense(item, key === 'meals' ? { unit: 'personDay' } :
              key === 'roundTrip' ? { unit: 'person' } : undefined)) : null,
            key === 'transit' && leg && (leg.minutes == null || item.amount == null) && places().length > 1 ?
              button('添加或查询路段', addRoute) : null),
        ]);
      }),
    ]);
  });

  const accommodationFacts = ({ room, quote, fee }) => [room || quote?.room,
    (quote?.rooms ?? fee?.rooms) ? (quote?.rooms ?? fee?.rooms) + ' 间' : ''].filter(Boolean).join(' · ');
  function accommodationPrice({ hotel, quote, fee }) {
    if (quote) return { amount: moneyIn(quote.stayTotal, quote.currency), label: '有效报价 · 整段' };
    if (fee?.amount != null) {
      const fromReference = fee.state === 'system' && !fee.original && fee.source?.startsWith('演示估算');
      return { amount: moneyIn(fee.amount, fee.currency), label: expenseStates[fee.state] +
        (fee.nights > 1 ? ' · 整段' : '') + (fromReference ? ' · 依据为历史参考价' : '') };
    }
    if (hotel.nightly != null) return { amount: money(hotel.nightly) +
      (hotel.nightlyMax > hotel.nightly ? ' 至 ' + money(hotel.nightlyMax) : ''), label: '历史参考价 / 间夜' };
    return { amount: '', label: '' };
  }
  function priceLine(candidate) {
    const { amount, label } = accommodationPrice(candidate);
    return amount ? node('p', { className: 'case-stay-price' }, [text('strong', amount), ' · ', label]) : null;
  }
  function quoteDetails(candidate, showReference = false) {
    const quote = candidate.quote || candidate.partialQuote;
    return node('details', { className: 'case-stay-quote' }, [
      text('summary', '报价细节'),
      showReference && candidate.fee?.amount == null && !candidate.quote ? priceLine(candidate) : null,
      quote ? paragraph([
        quote.taxIncluded === true ? '含税' : '含税口径待核实',
        typeof quote.breakfast === 'boolean' ? (quote.breakfast ? '含早餐' : '不含早餐') : '',
        quote.cancellation, Number.isFinite(quote.at) && Number.isFinite(new Date(quote.at).valueOf()) ? new Date(quote.at).toLocaleDateString('zh-CN') : '',
      ].filter(Boolean).join(' · ')) : null,
      candidate.gaps.length ? paragraph('待核实：' + candidate.gaps.join('、')) : null,
      link('报价来源', quote?.url || candidate.fee?.sourceUrl),
    ]);
  }
  const nightRows = result.nights.map((night, index) => {
    const current = night.chosen;
    const other = night.candidates.filter((candidate) => !candidate.selected);
    return node('article', { className: 'case-check-night stack' }, [
      text('h4', '第 ' + (index + 1) + ' 晚 · ' + night.start + ' 至 ' + night.end),
      node('div', { className: 'case-stay-main' }, [
        node('div', { className: 'case-stay-summary' }, [
          node('div', { className: 'case-stay-name' }, [
            text('strong', current?.hotel.name || '住宿待选择'),
            current ? badge('用户已选定') : null,
          ]),
          current && accommodationFacts(current) ? paragraph(accommodationFacts(current)) : null,
          current ? (current.quote || current.fee?.amount != null ? priceLine(current) : null) : paragraph(night.candidates.length ?
            (night.flexible ? '已纳入系统推荐' : '尚无适用推荐') +
              (night.quoteCandidates.some(({ quote }) => !quote) ? ' · 报价待核实' : '') : '没有可用候选'),
          current && !current.quote ? text('p', '报价待核实', { className: 'case-stay-warning' }) : null,
        ]),
        current ? button(current.quote ? '查看 / 修改报价' : '补充报价', () => current.fee ?
          editCheckedExpense(current.fee) : jumpToStay(), true) : button('选择住宿', jumpToStay, true),
      ]),
      current ? quoteDetails(current, true) : null,
      other.length ? node('details', { className: 'case-stay-candidates' }, [
        text('summary', other.length + ' 家候选住宿'),
        ...other.map((candidate) => node('div', { className: 'case-check-row stack' }, [
          text('strong', candidate.hotel.name),
          accommodationFacts(candidate) ? paragraph(accommodationFacts(candidate)) : null,
          priceLine(candidate),
          !candidate.quote ? text('p', '报价待核实', { className: 'case-stay-warning' }) : null,
          quoteDetails(candidate),
        ])),
        current ? button('查看逐晚选择', jumpToStay) : null,
      ]) : null,
    ]);
  });
  panel.append(text('summary', '检查案例数据完整度'), node('div', { className: 'case-check-body stack' }, [
    text('h2', '青岛精选行程案例 · 数据检查'),
    paragraph(result.plan ? result.missing + ' 项费用待补充 · 以当前首个展示方案为准' : '生成方案后可读取实际费用明细。'),
    node('ul', { className: 'case-check-counts' }, result.categories.filter(({ key }) => key !== 'lodging')
      .map(({ label, missing }) => text('li', label + ' ' + missing + ' 项'))),
    group('住宿与酒店候选',
      node('ul', { className: 'case-check-counts case-stay-counts' }, [
        node('li', {}, ['已选住宿费用待补 ', text('strong', result.selectedLodgingMissing), ' 项']),
        node('li', {}, ['酒店有效报价待核实 ', text('strong', result.quotesToVerify), ' 项']),
      ]),
      paragraph('费用待补只统计已选住宿。报价待核实另计系统推荐使用的候选。'),
      ...nightRows),
    group('门票与景点费用', ...feeGroup('景点门票', ['tickets'])),
    group('当地交通与往返交通', ...feeGroup('当地交通', ['transit']), ...feeGroup('往返大交通', ['roundTrip'])),
    group('餐饮与体验偏好', ...feeGroup('餐饮', ['meals']),
      paragraph('已有偏好：' + (trip.experienceFocus === 'time' ? '减少赶路' : trip.experienceFocus === 'favorites' ? '保留更多收藏' : '体验重点待确认') +
        ' · ' + (rhythms[trip.rhythm] || '节奏待确认') + '。酒店位置与舒适度、通勤上限和餐饮体验尚无独立选项，可暂留。'),
      button('查看现有偏好', () => openCasePreferences('#trip-preferences'))),
    group('当前方案比较状态',
      paragraph(!result.plan || result.plan.violations.length ? '当前无满足硬条件的方案。' :
        result.options.length > 1 ? '可展示两套方案。' : '目前只展示一套可行方案。'),
      result.reason ? paragraph(result.reason) : null,
      paragraph(result.options.length > 1 ? '双方案已就绪，可以继续核实会影响取舍的报价和通勤。' :
        '若要形成两套方案，可补充可替换的住宿、景点或交通候选。'),
      paragraph('为了完善预算：按需补门票、餐饮、往返交通等共同费用。' +
        (result.totalComparable ? '当前方案总价可比较。' : '当前不展示完整总价差。'))),
  ]));
  return panel;
}

function comparison() {
  const comparisonResult = chooseStrategies(plans, planningClips(), trip.experienceFocus);
  const { options, reason, totalComparable, priceAdvantagePending } = comparisonResult;
  const [first, second] = options;
  const shownKeys = new Set(options.flatMap(({ plan }) => plan.expenses.items.map(({ key }) => key)));
  const otherFees = new Map();
  for (const plan of plans) {
    if (plan.violations.length) continue;
    for (const item of plan.expenses.items) {
      if (!shownKeys.has(item.key)) otherFees.set(item.key, item);
    }
  }
  const curated = curatedCase(activePlan?.id, data);
  const overview = node('header', { className: 'comparison-header trip-overview' }, [
    node('div', { className: 'trip-overview-title' }, [
      text('p', '比较方案', { className: 'editorial-kicker' }),
      text('h2', trip.destination + ' · 行程比较'),
      text('p', trip.start + ' 至 ' + dateAt(trip.start, trip.days - 1) + ' · ' + trip.days + ' 天',
        { className: 'trip-overview-dates' }),
      curated || data.demo ? text('p', (curated ? '精选行程案例 · ' : '示例行程 · ') + '部分费用为演示估算',
        { className: 'trip-overview-context' }) : null,
      text('a', '管理费用', { href: '#expense-editor', className: 'overview-fee-link', onclick: (event) => {
        event.preventDefault();
        document.querySelector('#expense-editor h2')?.focus();
      } }),
    ]),
    node('div', { className: 'trip-overview-numbers' }, [
      metric('出行人数', trip.travelers + ' 人'), metric('可选方案', options.length + ' 套'),
      ...(first && !second ? [metric('已有金额小计', totalLabel(first.plan, false)),
        metric('待补费用', first.plan.expenses.pending + ' 项')] : []),
    ]),
  ]);
  return node('div', { className: 'comparison-editorial stack' }, [overview,
    reason ? text('p', reason, { className: 'comparison-reason' }) : null,
    priceAdvantagePending && !reason ? text('p', '价格优势待核实。已知费用按各自口径展示。',
      { className: 'comparison-reason' }) : null,
    options.length ? routeComparison(options) : null,
    options.length ? node('section', { className: 'strategy-section stack' }, [
      text('h3', second ? '挑选本次方案' : '查看本次方案'),
      node('div', { className: 'grid strategy-grid' }, options.map(({ plan, label, strategyLabels = [], recommendation }) => node('article', {
        className: 'strategy-card stack' + (label === '体验优先' ? ' strategy-experience' : ''),
      }, [
      node('header', { className: 'strategy-top' }, [
        stack(text('h4', label), ...strategyLabels.slice(1).map((strategy) => badge(strategy)), recommendation ? paragraph(recommendation) : null),
        node('div', { className: 'strategy-cost' }, [metric('已有金额小计', totalLabel(plan, false)),
          plan.expenses.categories.lodging?.missing ? text('p',
            plan.expenses.categories.lodging.coveredCny ? '部分住宿费用待补，缺失金额尚未计入' : '住宿费用待补，尚未计入',
            { className: 'strategy-cost-note' }) : null]),
      ]),
      node('div', { className: 'strategy-facts' }, [metric('当地通勤', duration(plan.minutes)),
        metric('安排景点', plan.chosen.length + ' 站'), metric('待补费用', plan.expenses.pending + ' 项')]),
      node('div', { className: 'strategy-stays' }, [text('h5', '住宿安排'),
        ...(plan.stays?.length ? plan.stays.map((stay) => node('p', {}, [
          text('time', stay.checkIn.slice(5) + ' 至 ' + stay.checkOut.slice(5)), ' ', stay.hotel.name,
          text('small', [stayStatus(data, stay), stay.hotel.chosenRoom].filter(Boolean).join(' · ')),
        ])) : [paragraph(plan.lodging.name + (trip.days > 1 ? ' · ' + (plan.rooms == null ? '间数待确认' : plan.rooms + ' 间') : ''))])]),
      node('section', { className: 'strategy-itinerary stack' }, [text('h5', '每日路线'),
        ...plan.days.map(({ date, events }) => node('div', {}, [
          text('time', date.slice(5), { dateTime: date }),
          events.length ? node('ol', {}, events.map(({ spot }) => node('li', {}, [
            spot.name, spot.systemSuggested ? ' · 系统推荐' : '',
          ]))) : paragraph('景点待规划'),
        ])),
      ]),
      plan.issues.length ? node('details', { className: 'editorial-details' }, [
        text('summary', '待核实 · ' + plan.issues.length), list(plan.issues),
      ]) : null,
      node('details', { className: 'editorial-details' }, [text('summary', '费用、素材与来源'),
        trip.days > 1 && !plan.stays?.length ? bookingDetails(plan.lodging) : null,
        plan.lodging.source ? link('住宿来源', plan.lodging.source) : null,
        clipDetails(plan), budgetList(plan, true, true),
        plan.violations.length ? list(plan.violations) : null]),
      !plan.violations.length ? button('选择并生成攻略', async () => {
        selected = plan;
        draft = null;
        shopping = false;
        adjusted = false;
        go(3);
        await persist();
      }, true) : null,
      ]))),
    ]) : null,
    second ? comparisonLine(first, second, totalComparable && !priceAdvantagePending) : null,
    curatedCase(activePlan?.id, data) ? completenessPanel(comparisonResult) : null,
    otherFees.size ? card(node('details', {}, [text('summary', '其他候选的费用'),
      ...[...otherFees.values()].map((item) => actions(paragraph(item.name + ' · ' + moneyIn(item.amount, item.currency)),
        item.id ? button('修改费用', () => openExpense(data.expenses.find(({ id }) => id === item.id))) :
          button(item.amount == null ? '补充费用' : '修正金额', () => fillExpense(item))))])) : null,
    expenseEditor(), actions(button('修改本次条件', () => go(0)), button('修改偏好和资料', () => go(1)))]);
}

function routeComparison(options, initialDate) {
  if (options.length > 1 && options.every(({ label }) => label === options[0].label)) {
    options = options.map((option, index) => ({ ...option, label: option.label + ' ' + (index + 1) }));
  }
  const dates = [...new Set(options.flatMap(({ plan }) => plan.days.map(({ date }) => date)))].sort();
  if (!dates.length) return null;
  const city = trip.destination;
  const placeIndex = new Map(places().map((place) => [place.id, place]));
  const content = node('div', { className: 'journey-route-content' });
  const dateButtons = dates.map((date, index) => node('button', {
    type: 'button', className: 'journey-date', 'aria-pressed': 'false',
    'data-map-date': date,
    textContent: '第 ' + (index + 1) + ' 天 · ' + date.slice(5), onclick: () => showDay(date, index),
  }));
  let activeDay;
  function showDay(date, index) {
    displayedJourneyMap?.destroy();
    displayedJourneyMap = null;
    activeDay = date;
    dateButtons.forEach((control, position) => control.setAttribute('aria-pressed', String(index === position)));
    const model = compareDay(options, date, data.terminal, (key) => placeIndex.get(key));
    const anomaly = (point) => {
      const actual = point.kind === 'stay' && lodgingCity(point.place);
      return actual && !city.includes(actual) ? '跨城市住宿 · ' + actual + ' · 地图未标注' : '';
    };
    const canvas = node('div', { className: 'journey-map-canvas', hidden: true });
    const mapMessage = text('p', '正在核对当天的行程点位。', { role: 'status' });
    const inspector = node('div', { className: 'route-inspector' });
    const pointButtons = new Map();
    const pointStatus = new Map();
    const eligible = model.points.filter((point) => !anomaly(point));
    let shownOption = options.length === 1 ? null : 0;
    let focusId = null;
    let matched = new Map();
    let paths = [];
    let roadState = '待查询';
    let currentMap;
    const pin = (point) => journeyPin(point, options.length);
    const routes = model.sequences.map(({ label, stops, arrivals, closing, stay, hasNight, optionIndex }) => {
      const legs = [...arrivals, closing].filter(Boolean);
      const known = legs.filter(({ minutes }) => minutes != null);
      const modes = [...new Set(legs.map(({ mode }) => mode))];
      return node('section', { className: 'route-strip route-strip-' + optionIndex }, [
        text('h4', options.length === 1 ? '全天路线' : label),
        stops.length ? node('ol', { className: 'route-order', 'aria-label': '站点顺序' }, stops.map((point) =>
          node('li', {}, [node('button', { type: 'button', className: 'route-order-stop',
            title: point.place.name, 'aria-label': '第 ' + point.number + ' 号点 ' + point.place.name,
            onclick: () => selectPoint(point.id, true) }, [pin(point)])]))) : paragraph('当天暂无活动'),
        paragraph(modes.length ? modes.join('、') + (known.length ? ' · ' + duration(known.reduce((sum, leg) => sum + leg.minutes, 0)) +
          (known.length < legs.length ? ' 已知' : '') : '') : '交通待核实'),
        hasNight ? paragraph('当晚 · ' + (stay && !stay.hotel.pending ? stay.hotel.name : '住宿待定')) : null,
        legs.some(({ source }) => source?.includes('演示估算')) ? paragraph('时长与费用含演示估算') : null,
      ]);
    });
    const filters = options.length > 1 ? [null, 0, 1].map((value) => node('button', {
      type: 'button', 'aria-pressed': String(value === shownOption), className: 'route-filter',
      textContent: value == null ? '两套对照' : options[value].label,
      onclick: () => {
        shownOption = value;
        filters.forEach((item, position) => item.setAttribute('aria-pressed', String(position === (value == null ? 0 : value + 1))));
        updateVisibleRows();
        displayedJourneyMap?.filter(value);
        updateCoverage();
        if (!model.points.find((point) => point.id === focusId && (value == null || point.options.includes(value)))) {
          selectPoint(model.points.find((point) => value == null || point.options.includes(value))?.id);
        }
      },
    })) : [];
    function selectPoint(id, reveal = false) {
      const point = model.points.find((item) => item.id === id);
      if (!point) {
        inspector.replaceChildren(paragraph('当天暂无可查看的地点。'));
        return;
      }
      if (shownOption != null && !point.options.includes(shownOption)) filters[0].click();
      focusId = id;
      for (const [key, control] of pointButtons) control.setAttribute('aria-pressed', String(key === id));
      displayedJourneyMap?.focus(id);
      const evidence = point.verification.status === 'verified' ? point.verification : null;
      const photo = point.kind === 'stop' ? journeyPhoto(city, point.place) : licensedPlacePhoto(point.place);
      const visits = model.sequences.flatMap(({ label, stops, stay, hotelPoint, optionIndex }) => {
        if (shownOption != null && optionIndex !== shownOption) return [];
        const details = stops.flatMap((stop, position) => stop.id === id ? ['第 ' + (position + 1) + ' 站'] : []);
        if (hotelPoint?.id === id) {
          details.push(stay.checkIn + ' 入住 · ' + stay.checkOut + ' 离店', stayStatus(data, stay));
          if (stay.hotel.chosenRoom) details.push(stay.hotel.chosenRoom);
        }
        return details.length ? [paragraph((options.length > 1 ? label + ' · ' : '') + details.join(' / '))] : [];
      });
      inspector.replaceChildren(node('header', {}, [pin(point), text('h4', point.place.name)]),
        paragraph(anomaly(point) || evidence?.address || '位置待核实'),
        ...(point.verification.reason ? [paragraph(point.verification.reason)] : []),
        ...visits,
        ...(evidence ? [paragraph(evidence.crs + ' · 经度 ' + evidence.coordinates[0] + ' · 纬度 ' + evidence.coordinates[1])] : []),
        ...point.legs.filter(({ route, direction }) => direction === 'in' &&
          (shownOption == null || route.optionIndex === shownOption)).map(({ route }) => paragraph(route.label + ' · ' + route.mode +
            (route.minutes == null ? ' · 耗时待核实' : ' · ' + duration(route.minutes) + '（' +
              (route.source?.includes('估算') ? '估算' : '行程记录') + '）') +
            (route.source ? ' · ' + route.source : ''))),
        ...(photo ? [journeyVisitPhoto(photo, point.place.name)] : []),
        ...(evidence?.source ? [link('查看点位来源', evidence.source)].filter(Boolean) : []));
      if (reveal) pointButtons.get(id)?.focus({ preventScroll: true });
    }
    const rows = model.points.map((point) => {
      const label = pointStyle(point, options.length).label;
      const status = text('small', anomaly(point) || label + ' · 位置待核实', { className: 'journey-point-status' });
      const control = node('button', { type: 'button', 'aria-pressed': 'false', className: 'route-point-control',
        'data-map-point': point.visitId, 'data-place-id': point.pointId, 'data-point-kind': point.kind,
        onclick: () => selectPoint(point.id) }, [pin(point), node('span', {}, [text('strong', point.place.name), status])]);
      pointButtons.set(point.id, control);
      pointStatus.set(point.id, status);
      return { point, row: node('li', {}, [control]) };
    });
    const points = node('div', { className: 'route-point-buttons' });
    const unplaced = node('p', { className: 'map-caption', hidden: true });
    function updateVisibleRows() {
      const visible = (point) => shownOption == null || point.options.includes(shownOption);
      const groups = [['stop', '当天景点', '站'], ['stay', '当晚住宿', '处'], ['terminal', '交通端点', '处']];
      points.replaceChildren(...groups.flatMap(([kind, label, unit]) => {
        const items = rows.filter(({ point }) => point.kind === kind && visible(point));
        if (!items.length && kind !== 'stop') return [];
        return [node('section', { className: 'route-point-group' }, [
          text('h5', label + ' · ' + items.length + ' ' + unit),
          node('ul', {}, items.map(({ row }) => row)),
        ])];
      }));
      routes.forEach((section, position) => { section.hidden = shownOption != null && position !== shownOption; });
      const chosen = data.outingDays?.[date] || [];
      const scheduled = new Set(model.points.filter(visible).filter(({ kind }) => kind === 'stop').map(({ pointId }) => pointId));
      const absent = [...new Set(chosen.filter((id) => !scheduled.has(id)))].map((id) => placeIndex.get(id)?.name || id);
      unplaced.hidden = !absent.length;
      unplaced.textContent = absent.length ? '已选择但未排入当天方案 · ' + absent.join('、') : '';
    }
    const loadButton = button('重新加载地图', load);
    loadButton.hidden = true;
    const placeholder = node('div', { className: 'map-unavailable' }, [
      text('strong', city + ' · 当日地图'), mapMessage, loadButton,
    ]);
    let requestNumber = 0;
    const coverage = node('div', { className: 'map-caption map-coverage', role: 'status' });
    const missing = node('details', { className: 'map-missing' });
    function updateCoverage() {
      const counts = mapCoverage(model, [...matched.values()], paths, shownOption);
      coverage.replaceChildren(text('span', '景点位置已核实 ' + counts.stops.join('/'), { 'data-coverage': 'stops' }),
        text('span', '住宿点位 ' + counts.stays.join('/'), { 'data-coverage': 'stays' }),
        text('span', '道路路径 ' + counts.paths.join('/') + ' · ' + roadState, { 'data-coverage': 'paths' }));
      missing.hidden = !counts.missing.length || roadState === '查询中';
      missing.replaceChildren(text('summary', '查看缺失路段 · ' + counts.missing.length),
        list(counts.missing.map((route) => (options.length > 1 ? options[route.optionIndex].label + ' · ' : '') +
          route.label + ' · ' + route.mode)));
    }
    async function load() {
      if (!canvas.isConnected || !eligible.length) return;
      const current = ++requestNumber;
      const isCurrent = () => canvas.isConnected && activeDay === date && current === requestNumber;
      loadButton.hidden = true;
      canvas.hidden = true;
      placeholder.hidden = false;
      mapMessage.textContent = '正在核对当天的行程点位。';
      const input = { city, points: eligible.map(pointRequest), allowOpenMap: true };
      const pointIds = new Set(input.points.map(({ id }) => id));
      try {
        const result = await requestService(mapService, 'api/journey-map', { ...input, routes: [] });
        if (!isCurrent()) return;
        matched = new Map(result.points.filter(({ status, crs, coordinates, source, address }) =>
          status === 'verified' && crs === result.crs && isLonLat(coordinates) && source && address).map((point) => [point.id, point]));
        const pendingReasons = new Map(result.points.filter(({ status }) => status === 'unverified')
          .map(({ id, reason }) => [id, reason]));
        for (const point of model.points) {
          point.verification = matched.get(point.visitId) || { status: 'unverified', reason: pendingReasons.get(point.visitId) };
        }
        const routeRequests = model.routes.filter(({ from, to, mode }) => pointIds.has(from) && pointIds.has(to) &&
          matched.has(from) && matched.has(to) && mode !== '交通待核实' &&
          (result.provider !== 'osm' || ['自驾', '打车', '步行'].includes(mode)));
        for (const point of eligible) pointStatus.get(point.id).textContent = pointStyle(point, options.length).label +
          (matched.has(point.id) ? '' : ' · 位置待核实');
        if (focusId) selectPoint(focusId);
        roadState = routeRequests.length ? '查询中' : '已检查';
        updateCoverage();
        if (routeRequests.length) {
          void requestService(mapService, 'api/journey-map', { ...input, provider: result.provider, routes: routeRequests })
            .catch(() => null).then((resolved) => {
              if (!isCurrent()) return;
              paths = bindMapPaths(model.routes, resolved, result.crs, [...matched.values()]);
              roadState = resolved ? '已检查' : '查询失败';
              try { currentMap?.setPaths(paths, shownOption); }
              catch { paths = []; roadState = '绘制失败'; }
              updateCoverage();
            });
        }
        if (result.provider === 'osm' ? !result.center : !matched.size || !result.sdk) {
          throw new Error(result.provider === 'osm' ? '该目的地暂缺开放地图资料' : '当天缺少已核实的高德点位或地图配置');
        }
        canvas.hidden = false;
        const map = await showJourneyMap(canvas, model, { ...result, points: [...matched.values()] }, (id) => selectPoint(id, true));
        if (!map) return;
        if (!isCurrent()) { map.destroy(); return; }
        currentMap = map;
        displayedJourneyMap = map;
        map.filter(shownOption);
        map.setPaths(paths, shownOption);
        if (focusId) map.focus(focusId, false);
        placeholder.hidden = true;
        mapCaption.replaceChildren(result.provider === 'osm' ? '开放地图' : '高德地图',
          ...(result.provider === 'osm' ? [publicDemo ? ' · 预置 OSRM / FOSSGIS 道路 · ' : ' · OSRM / FOSSGIS · 公交及未核实路段留空 · ',
            link('报告地图问题', 'https://www.openstreetmap.org/fixthemap')] : []));
      } catch (error) {
        if (!isCurrent()) return;
        canvas.hidden = true;
        if (roadState === '待查询') roadState = '暂不可用';
        updateCoverage();
        mapMessage.textContent = error.message === '未配置高德地图服务' ? '缺少高德 Web 服务 Key，仍可浏览已排路线。' :
          error.message + '。可继续浏览已排路线。';
        loadButton.hidden = false;
      }
    }
    const mapCaption = text('p', '点位与道路以地图服务的核实结果为准。', { className: 'map-caption' });
    updateCoverage();
    updateVisibleRows();
    if (!eligible.length) mapMessage.textContent = '当天没有可绘制的地点。';
    content.replaceChildren(node('div', { className: 'route-atlas' }, [
      node('div', { className: 'route-map-stage' }, [placeholder, canvas, coverage, mapCaption, missing]),
      node('aside', { className: 'route-sidebar' }, [
        node('header', {}, [text('h4', '当天行程')]),
        points, unplaced, inspector,
      ]),
    ]), node('div', { className: 'route-strips' }, routes));
    selectPoint(model.points.find(({ kind, options: visible }) => kind === 'stop' &&
      (shownOption == null || visible.includes(shownOption)))?.id || model.points[0]?.id);
    routeFilter.replaceChildren(...filters);
    queueMicrotask(load);
  }
  const routeFilter = node('div', { className: 'actions route-filters', role: 'group', 'aria-label': '路线对照' });
  const start = Math.max(0, dates.indexOf(initialDate));
  showDay(dates[start], start);
  const compared = options.map((_, index) => index);
  return node('section', { className: 'journey-compare' }, [
    node('header', { className: 'atlas-header' }, [text('h3', '每日路线与住宿'), routeFilter]),
    node('div', { className: 'actions journey-day-picker', role: 'group', 'aria-label': '按天查看路线' }, dateButtons),
    node('div', { className: 'journey-map-legend', 'aria-label': '地图图例' }, [
      journeyPin({ kind: 'stop', number: '01', options: compared }, options.length), '景点站次',
      journeyPin({ kind: 'stay', options: compared }, options.length), '当晚住宿',
      ...(options.length > 1 ? [text('span', options[0].label, { className: 'legend-route legend-route-0' }),
        text('span', options[1].label, { className: 'legend-route legend-route-1' })] : []),
    ]),
    content,
  ]);
}

function comparisonLine(first, second, totalComparable) {
  const a = first.plan, b = second.plan;
  const amounts = totalComparable ? totalLabel(a, false) + ' / ' + totalLabel(b, false) : '价格优势待核实，暂不显示总价差';
  const differentStays = JSON.stringify((a.stays || []).map(({ hotel, checkIn, checkOut }) => [hotel.id, hotel.chosenRoom, checkIn, checkOut])) !==
    JSON.stringify((b.stays || []).map(({ hotel, checkIn, checkOut }) => [hotel.id, hotel.chosenRoom, checkIn, checkOut])) || a.lodging.id !== b.lodging.id;
  const dailyStops = (plan) => JSON.stringify(plan.days.map(({ events }) => events.map(({ spot }) => spot.id)));
  const differentSpots = dailyStops(a) !== dailyStops(b);
  return node('section', { className: 'difference-board' }, [
    text('h3', '关键差异'),
    node('div', { className: 'compare-summary' }, [
      metric('费用', amounts),
      metric('通勤', a.minutes == null || b.minutes == null ? '通勤差待核实' : duration(a.minutes) + ' / ' + duration(b.minutes) + '（行程记录）'),
      metric('景点', differentSpots ? '到访地点或顺序不同' : '每日景点与顺序相同'),
      metric('住宿', differentStays ? '酒店或房型不同' : '住宿一致'),
    ]),
  ]);
}

function bookingDetails(lodging) {
  const snapshot = lodging.snapshot;
  if (snapshot) {
    const applicable = trip.days > 1 && matchingHotelSnapshot(lodging, trip, dateAt(trip.start, trip.days - 1));
    return stack(badge('查价快照'), paragraph(snapshot.room + ' · ' + (applicable ? '整段含税 ' + money(snapshot.stayTotal) : '总价待核实') +
      ' · 采集于 ' + new Date(snapshot.at).toLocaleString('zh-CN')),
      snapshot.cancellation ? paragraph(snapshot.cancellation) : null, link('打开报价来源', lodging.source));
  }
  const quote = lodging.quote?.travelers === trip.travelers && lodging.quote.checkIn === trip.start
    && lodging.quote.checkOut === dateAt(trip.start, trip.days - 1) ? lodging.quote : null;
  return stack(lodging.pending || lodging.automatic ? badge(quote ? '平台报价已返回' : '实时房价待查询', !quote) : null,
    quote ? paragraph(quote.provider + ' · ' + quote.room + ' · 全程 1 间 · ' + money(quote.stayTotal) +
      (quote.tax == null ? ' · 税费明细待确认' : ' · 含税费 ' + money(quote.tax)) +
      ' · ' + quote.cancellation + ' · 查询于 ' + new Date(quote.at).toLocaleString('zh-CN')) : null,
    actions(quote ? link('查看携程报价', quote.url) : link('到携程查房', 'https://hotels.ctrip.com/'),
      link('到去哪儿查房', 'https://hotel.qunar.com/')));
}

function guide() {
  if (!selected) return comparison();
  const guidePlan = selected;
  const shoppingSection = shopping ? shoppingCards() : null;
  const knownDestination = destinationPhoto(trip.destination);
  const coverSpot = guidePlan.days.flatMap((day) => day.events).find(({ spot }) => licensedPlacePhoto(spot))?.spot;
  const cover = knownDestination ? destinationFigure(knownDestination, 'journal-cover-photo', true) :
    coverSpot ? journeyVisitPhoto(coverSpot.photo, coverSpot.name, 'journal-cover-photo') : null;
  const revision = travelPlans.find((plan) => plan.id === activePlan?.id)?.updated;
  const journal = travelJournal(trip, guidePlan, {
    planId: activePlan?.id, data, clips: planningClips(), terminal: data.terminal,
    revision: revision ? new Date(revision).toLocaleDateString('zh-CN') : '',
  });
  const printStatus = text('p', 'A4 旅行手册 · 可打印或在预览中另存为 PDF。', { className: 'note no-print', role: 'status' });
  const printButton = button('打印或保存 PDF', () => printJournal(journal, trip, printButton, printStatus), true);
  const stays = guidePlan.stays?.length ? guidePlan.stays : trip.days > 1 ? [{
    hotel: guidePlan.lodging, checkIn: trip.start, checkOut: dateAt(trip.start, trip.days - 1),
  }] : [];
  const chapterLinks = guidePlan.days.map(({ date }, index) => ['guide-day-' + date, '第 ' + (index + 1) + ' 天']);
  if (stays.length) chapterLinks.push(['guide-stays', '住宿']);
  chapterLinks.push(['guide-budget', '费用']);
  return node('div', { className: 'guide-view' }, [node('div', { className: 'guide-screen editorial-guide stack' }, [
    node('header', { className: 'journal-cover' + (cover ? ' has-cover' : '') }, [
      cover,
      node('div', { className: 'journal-cover-layout' }, [
        text('p', '拾途旅行手册', { className: 'editorial-kicker' }),
        text('h2', trip.destination),
        node('p', { className: 'journal-dates' }, [
          curatedCase(activePlan?.id, data) ? '精选行程案例 · ' : data.demo ? '示例行程 · ' : '',
          text('time', trip.start), ' 至 ', text('time', dateAt(trip.start, trip.days - 1)),
        ]),
        node('div', { className: 'journal-cover-facts' }, [
          metric('旅程', trip.days + ' 天'), metric('同行', trip.travelers + ' 人'), metric('已排景点', guidePlan.chosen.length + ' 处'),
        ]),
      ]),
    ]),
    node('div', { className: 'guide-toolbar no-print' }, [
      node('nav', { className: 'chapter-nav', 'aria-label': '攻略章节' }, chapterLinks.map(([id, label]) =>
        text('a', label, { href: '#' + id, onclick: (event) => {
          event.preventDefault(); document.getElementById(id)?.scrollIntoView({ block: 'start' });
        } }))),
      actions(printButton, button('编辑住宿与景点', () => go(1)), button('返回比较', () => go(2))),
    ]),
    adjusted ? paragraph('已应用模拟调整。') : null,
    printStatus,
    ...guidePlan.days.map(dayCard),
    stays.length ? node('section', { className: 'guide-stay-section stack', id: 'guide-stays' }, [
      text('h2', '旅途住宿'),
      node('div', { className: 'guide-stay-grid' }, stays.map((stay) => guideStayCard(stay, guidePlan))),
      !guidePlan.stays?.length ? bookingDetails(guidePlan.lodging) : null,
    ]) : null,
    node('section', { className: 'guide-cost-section stack', id: 'guide-budget' }, [
      text('h2', '旅行花费'), guideCosts(guidePlan),
      node('details', { className: 'editorial-details' }, [text('summary', '查看费用明细与来源'), budgetList(guidePlan, true)]),
    ]),
    node('section', { className: 'guide-reference-section stack' }, [
      text('h2', '出发前确认'),
      guidePlan.violations.length ? node('div', { className: 'inline-notice' }, [list(guidePlan.violations)]) : null,
      guidePlan.issues.length ? node('details', { className: 'editorial-details' }, [
        text('summary', '待核对事项 · ' + guidePlan.issues.length + ' 项'), list(guidePlan.issues),
      ]) : paragraph('请在出发前检查最终报价和开放公告。'),
      node('details', { className: 'editorial-details' }, [text('summary', '本次收藏与来源'),
        ...planningClips().map((clip) => node('div', {}, [
          badge((clip.sample ? '演示素材' : '用户收藏') + ' · ' + (guidePlan.chosen.includes(clip.placeId) ? '已参考' : '待匹配或核实')),
          paragraph((clip.reasons.length ? clip.reasons.join('、') + ' · ' : '') + (clip.text || clip.title || clipTypes[clip.type])),
          link('原笔记', clip.source),
        ])),
      ]),
    ]),
    node('section', { className: 'card stack no-print' }, [text('h2', '如果有一站临时关闭'), simulatePanel()]),
    node('section', { className: 'card stack no-print' }, [text('h2', '要看看这趟用得上的小红书商品吗？'),
      actions(button('看看', () => { shopping = true; render(); }), button('暂不需要', () => { shopping = false; render(); })), shoppingSection]),
  ]), journal]);
}

function guideStayCard(stay, plan) {
  const { hotel, checkIn, checkOut } = stay;
  const prices = plan.expenses.items.filter((item) => {
    if (item.category !== 'lodging') return false;
    try {
      const [category, from, to, id] = JSON.parse(item.key);
      return category === 'lodging' && id === hotel.id && from >= checkIn && to <= checkOut;
    } catch { return false; }
  });
  const rooms = [...new Set(prices.map((item) => item.rooms ?? item.original?.rooms).filter(Number.isInteger))];
  const room = hotel.chosenRoom || hotel.snapshot?.room || hotel.quote?.room;
  const matchingQuote = matchingHotelSnapshot(hotel, { ...trip, start: checkIn }, checkOut);
  const roomName = hotel.chosenRoom || matchingQuote?.room ||
    (hotel.quote?.checkIn === checkIn && hotel.quote?.checkOut === checkOut && hotel.quote?.travelers === trip.travelers ? room : '');
  const validPriceGroups = new Map();
  for (const entry of prices.filter(({ amount }) => amount != null)) {
    const key = entry.currency + ' ' + entry.state;
    const row = validPriceGroups.get(key) || { ...entry, amount: 0, max: 0 };
    row.amount += entry.amount;
    row.max += entry.max ?? entry.amount;
    validPriceGroups.set(key, row);
  }
  const photo = licensedPlacePhoto(hotel);
  return node('article', { className: 'journal-stay-card' }, [
    photo ? journeyVisitPhoto(photo, hotel.name) : null,
    text('p', checkIn + ' 至 ' + checkOut, { className: 'stay-date' }),
    text('h3', hotel.name),
    paragraph(stayStatus(data, stay)),
    node('div', { className: 'journal-stay-meta' }, [
      metric('房型', roomName || '待确认'),
      metric('房间', rooms.length ? rooms.join(' / ') + ' 间（按晚）' : '待确认'),
    ]),
    validPriceGroups.size ? node('div', { className: 'journal-stay-prices' }, [...validPriceGroups.values()].map((item) =>
      metric(expenseStates[item.state] + ' · 本入住段', moneyIn(item.amount, item.currency) +
        (item.max > item.amount ? ' 至 ' + moneyIn(item.max, item.currency) : '')))) : text('strong', '费用待补充'),
    validPriceGroups.size && prices.some(({ amount }) => amount == null) ? paragraph('部分晚次费用待补充') : null,
    link('查看住宿来源', hotel.source),
  ]);
}

function guideCosts(plan) {
  const { items, currencies, pending } = plan.expenses;
  const states = ['verified', 'user', 'system'];
  return node('div', { className: 'guide-cost-board' }, [
    node('div', { className: 'guide-cost-totals' }, [metric('全团可计算费用', totalLabel(plan)), metric('待补费用', pending + ' 项')]),
    ...Object.entries(currencies).map(([currency, subtotal]) => {
      const parts = states.map((state) => {
        const represented = items.some((item) => item.currency === currency && item.state === state && item.amount != null);
        return { state, sum: subtotal[state], represented };
      });
      return node('section', { className: 'guide-currency' }, [text('h3', currency),
        subtotal.total > 0 ? node('div', { className: 'guide-cost-bar', 'aria-hidden': 'true' },
          parts.filter(({ sum }) => sum > 0).map(({ state, sum }) => {
            const segment = node('span', { className: 'cost-band cost-' + state });
            segment.style.flexGrow = String(sum); return segment;
          })) : null,
        node('div', { className: 'guide-cost-legend' }, parts.map(({ state, sum, represented }) =>
          node('div', { className: 'cost-' + state }, [metric(expenseStates[state], represented ? moneyIn(sum, currency) : '暂无记录')]))),
        subtotal.max > subtotal.total ? paragraph('比例按已知金额下限绘制。') : null,
      ]);
    }),
  ]);
}

function dayCard(day, index) {
  const { arrivals, closing } = dayTraversal(day);
  const clipsForDay = planningClips();
  const photographs = [...new Map(day.events.map(({ spot }) => [spot.id, spot])).values()]
    .flatMap((spot) => { const photo = journeyPhoto(trip.destination, spot); return photo ? [{ spot, photo }] : []; });
  const minutes = day.legs.filter((leg) => leg.minutes != null).reduce((sum, leg) => sum + leg.minutes, 0);
  return node('section', { className: 'guide-day journal-day', id: 'guide-day-' + day.date }, [
    node('header', { className: 'journal-day-heading' }, [
      text('span', String(index + 1).padStart(2, '0'), { className: 'chapter-number', 'aria-hidden': 'true' }),
      node('div', {}, [text('h3', '第 ' + (index + 1) + ' 天'),
        text('time', day.date, { dateTime: day.date })]),
      node('div', { className: 'journal-day-facts' }, [
        metric('到访', day.events.length + ' 站'),
        metric(day.legs.some((leg) => leg.minutes == null) ? '已知路段耗时' : '路线耗时',
          day.legs.some((leg) => leg.minutes != null) ? duration(minutes) : '待核实'),
      ]),
    ]),
    day.legs.some(({ source }) => source?.includes('演示估算')) ? paragraph('当天部分交通时长为演示估算。') : null,
    node('div', { className: 'journal-day-layout' + (photographs.length ? ' with-day-photos' : '') }, [
      photographs.length ? node('aside', { className: 'journal-gallery', 'aria-label': '当天地点实拍' },
        photographs.map(({ spot, photo }) => journeyVisitPhoto(photo, spot.name, 'chapter-photo'))) : null,
      node('div', { className: 'journal-day-route' }, [
        !day.events.length ? text('p', '活动待确认。可补充目的地资料后重新生成。', { className: 'empty-state' }) : null,
        node('ol', { className: 'journey-timeline' }, day.events.map((event, position) => {
          const { spot } = event;
          const incoming = arrivals[position];
          const confirmed = spot.status === 'confirmed' && spot.validOn === day.date;
          const dwell = Number.isFinite(event.end - event.start) && event.end > event.start ? event.end - event.start : spot.duration;
          return node('li', { className: 'journey-visit' }, [
            incoming ? guideLeg(incoming) : null,
            node('article', { className: 'journey-visit-body' }, [
              text('span', String(position + 1).padStart(2, '0'), { className: 'journey-pin route-shared journey-visit-number', 'aria-hidden': 'true' }),
              node('div', { className: 'guide-stop-info' }, [
                text('h4', spot.name),
                node('p', {}, [dwell > 0 ? '建议停留 ' + duration(dwell) + ' · ' : '',
                  confirmed ? '开放信息已有来源' : '开放或预约待核实']),
                node('details', { className: 'guide-stop-details' }, [
                  text('summary', '门票与来源'),
                  paragraph(spotOrigin(data, day.date, spot) + ' · 门票 ' + money(spot.ticket) + ' / 人'),
                  spot.ticketState === 'verified' && spot.ticketCheckedAt ?
                    node('p', { className: 'note' }, ['已核实于 ' + spot.ticketCheckedAt + ' · 出行前请重新确认价格。 ',
                      link('门票公开来源', spot.ticketSourceUrl)]) : null,
                  ...(spot.evidence || []).map((item) => node('p', {}, [(item.subject || '') + ' · ' + item.fact +
                    (item.date ? ' · ' + item.date : '') + ' ', link('查看出处', item.source)])),
                  ...clipsForDay.filter((clip) => clip.placeId === spot.id && clip.source).map((clip) => link('查看收藏原笔记', clip.source)),
                ]),
              ]),
            ]),
          ]);
        })),
        closing ? guideLeg(closing, true) : null,
      ]),
    ]),
  ]);
}

function guideLeg(leg, closing = false) {
  return node('div', { className: 'journey-leg' + (closing ? ' journey-leg-final' : '') }, [
    text('strong', leg.mode + (leg.minutes == null ? '' : ' · ' + duration(leg.minutes))),
    text('span', placeName(leg.from) + ' → ' + placeName(leg.to)),
    leg.source ? text('span', leg.source.includes('演示估算') ? '演示估算' : leg.source, { className: 'leg-source' }) : null,
  ]);
}

function journeyVisitPhoto(photo, name, className = 'journey-visit-photo') {
  const src = /^\.\/journey-photos\/[a-z0-9-]+\.jpg$/u.test(photo.src) ? photo.src : safeUrl(photo.src)?.href;
  const figure = node('figure', { className });
  const source = node('figcaption', {}, [text('strong', photo.subject || name), link(photo.credit, photo.source), ' · ',
    link(src?.startsWith('./journey-photos/') ? '许可与裁切' : '图片许可', photo.license)]);
  const fallback = text('div', '照片暂不可用', { className: 'chapter-photo-placeholder', hidden: true });
  if (src) figure.append(node('img', { src, alt: name + '实拍', decoding: 'async',
    referrerPolicy: 'no-referrer', onload: () => { fallback.hidden = true; },
    onerror: (event) => { event.currentTarget.hidden = true; fallback.hidden = false; } }));
  else fallback.hidden = false;
  figure.append(fallback, source);
  return figure;
}

function simulatePanel() {
  const events = selected.days.flatMap((day) => day.events);
  if (!events.length) return paragraph('当前没有可替换的活动。');
  const control = select('closed', events.map((event) => [event.spot.id, event.spot.name]), events[0].spot.id);
  const out = draft ? stack(paragraph('本次仅为模拟。移除 · ' + placeName(draft.closed) + '。替代 · ' +
    (draft.plan.chosen.filter((place) => !selected.chosen.includes(place)).map(placeName).join('、') || '暂无可行替代，保留空档')),
    paragraph('调整后预计 ' + duration(draft.plan.minutes) + ' 当地通勤 · ' + totalLabel(draft.plan) + ' 全团预算'),
    draft.plan.issues.length ? list(draft.plan.issues) : null,
    draft.plan.violations.length ? list(draft.plan.violations) : null,
    actions(!draft.plan.violations.length ? button('应用调整', async () => {
      selected = draft.plan; draft = null; adjusted = true; render(); await persist();
    }, true) : null, button('取消预览', () => { draft = null; render(); }))) : null;
  return stack(actions(field('模拟临时关闭的活动', control), button('预览调整', () => {
    draft = { plan: replanTrip(trip, data, planningClips(), selected, control.value), closed: control.value };
    render();
  })), out);
}
function shoppingCards() {
  return stack(...shoppingIdeas(trip, selected, allClips().filter((clip) => !clip.excluded)).map((idea) => {
    const match = products.find((product) => product.category === idea.name);
    return card(text('h3', idea.name), paragraph(idea.reason),
      match ? link('在小红书查看 · ' + match.name, match.url) : paragraph('在小红书可搜索「' + idea.query + '」'));
  }));
}

function settings() {
  if (publicDemo) {
    openDialog(text('h2', '公开演示'),
      paragraph('当前案例来自公开资料与项目预置示例，交通与部分费用是演示估算。规划和费用编辑保存在当前浏览器。'),
      paragraph('网页采集扩展与实时 AI 服务在本地工作台使用。在线路线采用已核实的公开点位和预置算路结果。'),
      actions(button('恢复青岛预置案例', () => confirmRemove('恢复青岛预置案例？',
        '这会替换当前浏览器里对青岛预置案例的修改。其他计划会保留。', async () => {
          const seed = await getPublicDemo();
          await planWrites;
          await refreshWorkbench();
          const previous = travelPlans.find(({ id }) => id === seed.id);
          activate(await putTrip({ ...seed, revision: previous?.revision }));
        }, '确认恢复')), button('关闭', () => dialog.close())));
    return;
  }
  const status = text('p', '', { role: 'status' });
  const form = node('form', { className: 'stack' }, [
    field('AI 与地图服务地址（选填）', input('service', service, { type: 'url', placeholder: 'http://127.0.0.1:4173/' })),
    paragraph('连接后，收藏文字会发送到该服务生成理由。图片由你主动选择分析。'),
    text('h3', '可购链接'),
    paragraph('添加你已在小红书核实的商品。只有与攻略建议匹配时，才会显示链接。'),
    ...products.map((product) => actions(text('span', product.category + ' · ' + product.name), button('移除', async () => {
      products = products.filter((item) => item !== product);
      await save('products', products);
      settings();
    }))),
    field('相关品类', select('category', ['防水收纳袋', '便携补光灯', '便携水壶', '轻便日用包'].map((item) => [item, item]), '')),
    field('商品名称（选填）', input('productName', '', { maxLength: 80 })),
    field('已核实的小红书商品链接（选填）', input('productUrl', '', { type: 'url' })),
    status, actions(submit('保存设置'), button('关闭', () => dialog.close())),
  ]);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const candidate = val(values, 'service');
    const productUrl = val(values, 'productUrl');
    const name = val(values, 'productName');
    const category = val(values, 'category');
    if (!allowedService(candidate)) { status.textContent = '服务需使用 HTTPS 或本机 HTTP。'; return; }
    if (productUrl || name) {
      const url = safeUrl(productUrl);
      if (!name || !url || !['www.xiaohongshu.com', 'xiaohongshu.com', 'www.xiaohongshu.com.cn', 'xhslink.com', 'www.xhslink.com', 'ark.xiaohongshu.com'].includes(url.hostname)) {
        status.textContent = '请输入商品名和有效的小红书链接。'; return;
      }
      products = [...products.filter((item) => item.category !== category), { category, name, url: url.href }];
      await save('products', products);
    }
    service = candidate;
    await save('service', service);
    dialog.close();
    render();
  };
  openDialog(text('h2', '数据与服务'),
    workbenchOnline ? actions(button('连接浏览器采集插件', showPairCode)) : null, form);
}

render();
try {
  await refreshWorkbench();
  const legacy = publicDemo ? null : await oldData();
  if (legacy && !await load('workbench-web-imported', false)) {
    const result = await finishImport(legacy);
    if (!result.failed) await save('workbench-web-imported', true);
  }
  const params = new URL(location.href).searchParams;
  if (publicDemo && !travelPlans.some(({ id }) => id === qingdaoDemoId)) {
    await putTrip(await getPublicDemo());
    await refreshWorkbench();
  }
  const requested = params.get('plan') || (publicDemo && !params.has('home') ? qingdaoDemoId : null);
  const prior = requested && travelPlans.find((plan) => plan.id === requested);
  if (prior) activate(prior, false, params.has('step') ? Number(params.get('step')) : null);
  else if (requested) updatePlanAddress();
  render();
} catch (error) { report('工作台暂不可用。' + error.message); }
window.addEventListener('focus', () => void syncTripCollections());
document.addEventListener('visibilitychange', () => { if (!document.hidden) void syncTripCollections(); });
window.setInterval(() => { if (!document.hidden) void syncTripCollections(); }, 15000);
