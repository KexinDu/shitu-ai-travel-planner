import { node, safeUrl } from './dom.mjs';
import { exampleReasons, requestService, imageData } from './storage.mjs';
import { groundedRouteStops, normalizeRouteSpots, selectedSpotNames } from './spot-collection.mjs';

export function showReasons(dialog, body, clip, endpoint, onSave) {
  const description = node('p', { className: 'muted', textContent: '片段已保存。可以多选，也可以跳过。' });
  const status = node('p', { className: 'note', role: 'status' });
  const choices = node('div', { className: 'chips' });
  const otherField = node('input', { placeholder: '我的理由', maxLength: 80, value: clip.customReason || '' });
  const other = node('input', { type: 'checkbox', checked: Boolean(clip.customReason) });
  const otherLabel = node('label', { className: 'field', hidden: !other.checked }, ['自定义收藏理由', otherField]);
  other.onchange = () => { otherLabel.hidden = !other.checked; if (other.checked) otherField.focus(); };
  const extracted = node('textarea', { rows: 2, value: clip.text, maxLength: 6000 });
  const extractedLabel = node('label', { className: 'field' }, ['图中文字，可修改', extracted]);
  const sourceField = node('input', { type: 'url', value: clip.source || '', placeholder: 'https://…' });
  const sourceLabel = node('label', { className: 'field' }, [clip.sourceNeedsReview ? '确认笔记来源链接' : '来源链接（选填）', sourceField]);
  const confirmed = new Set((clip.reasons || []).filter((reason) => reason !== clip.customReason));
  function fill(items) {
    choices.replaceChildren(...[...new Set([...items, ...confirmed])].map((reason) => {
      const input = node('input', { type: 'checkbox', checked: confirmed.has(reason) });
      input.onchange = () => { if (input.checked) confirmed.add(reason); else confirmed.delete(reason); };
      return node('label', { className: 'chip' }, [input, reason]);
    }), node('label', { className: 'chip' }, [other, '其他']));
  }
  const spotChoices = node('select');
  const spotName = node('input', { maxLength: 100, placeholder: '输入景点名称' });
  const spotField = node('label', { className: 'field', hidden: true }, ['景点名称', spotName]);
  const localSpots = selectedSpotNames(clip.text);
  const savedSpots = normalizeRouteSpots(clip.routeSpots);
  const routeSpots = savedSpots.length || clip.spotName ? savedSpots : localSpots;
  const routeEditor = node('textarea', { rows: Math.max(3, Math.min(8, routeSpots.length)), value: routeSpots.join('\n'), maxLength: 1800 });
  const routeField = node('label', { className: 'field', hidden: routeSpots.length < 2 },
    ['路线景点（从上到下为前往顺序，每行一站）', routeEditor]);
  const singleField = node('label', { className: 'field', hidden: !routeField.hidden }, ['对应景点', spotChoices]);
  const manualRoute = node('button', { type: 'button', textContent: '手动整理为路线',
    hidden: !clip.text || !routeField.hidden, onclick: () => {
      associationEdited = true;
      const name = spotChoices.value === '__manual__' ? spotName.value.trim() : spotChoices.value;
      showRoute(name ? [name] : []);
      routeEditor.focus();
    } });
  const routeEvidence = node('div', { className: 'stack', hidden: true });
  let associationEdited = false;
  routeEditor.oninput = () => { associationEdited = true; };
  function showRoute(names) {
    routeEditor.value = names.join('\n');
    routeField.hidden = false;
    singleField.hidden = true;
    spotField.hidden = true;
    manualRoute.hidden = true;
  }
  function showRouteSuggestion(stops) {
    const names = stops.map(({ name }) => name);
    const preview = node('ol', {}, stops.map(({ name, evidence, uncertain }) =>
      node('li', { textContent: name + (uncertain ? '（待确认）' : '') + ' · 原文「' + evidence + '」' })));
    const keepCurrent = associationEdited || savedSpots.length > 0 || Boolean(clip.spotName);
    routeEvidence.replaceChildren(node('p', { textContent: 'AI 提取的路线依据' }), preview,
      ...(keepCurrent ? [node('button', { type: 'button', textContent: '采用这条路线', onclick: () => showRoute(names) })] : []));
    routeEvidence.hidden = false;
    if (!keepCurrent) showRoute(names);
  }
  function fillSpots(candidates = []) {
    const previous = spotChoices.options?.length ? spotChoices.value : null;
    const direct = localSpots.length === 1 ? localSpots[0] : '';
    const exact = (clip.text || '').trim();
    const selectedText = /^[\p{L}\p{N}·・（）() ]{2,30}$/u.test(exact) ? exact : '';
    const names = [...new Set([clip.spotName, direct, selectedText, ...candidates].filter(Boolean))];
    spotChoices.replaceChildren(node('option', { value: '', textContent: '暂不确定' }),
      ...names.map((name) => node('option', { value: name, textContent: name +
        (name === direct || name === clip.spotName ? '' : name === selectedText ? '（所选文字）' : '（AI 猜测）') })),
      node('option', { value: '__manual__', textContent: '其他，手动输入景点名' }));
    spotChoices.value = previous ?? (clip.spotName || direct);
    spotField.hidden = !routeField.hidden || spotChoices.value !== '__manual__';
  }
  spotChoices.onchange = () => {
    associationEdited = true;
    spotField.hidden = spotChoices.value !== '__manual__';
  };
  fillSpots();
  fill(exampleReasons(clip));
  status.textContent = '以下是本地建议。';
  async function suggest() {
    const extractRoute = Boolean(!clip.image && clip.text?.trim());
    status.textContent = extractRoute ? '正在分析路线和收藏理由…' : '正在生成候选理由…';
    try {
      let image = clip.image;
      if (image?.startsWith('/api/materials/')) {
        const file = await fetch(image);
        if (!file.ok) throw new Error('图片文件暂不可用');
        image = await imageData(await file.blob());
      }
      const response = await requestService(endpoint, 'api/analyze', { type: clip.type, text: (clip.type === 'image-text' ? extracted.value : clip.text) || clip.description || clip.title, title: clip.title, context: clip.noteContext, image, extractRoute });
      if (!dialog.open || !body.contains(choices) || submit.disabled) return;
      if (clip.type === 'image-text' && response.ocr && !extracted.value.trim()) extracted.value = response.ocr;
      if (response.reasons?.length) fill(response.reasons);
      fillSpots(response.spots || []);
      const stops = extractRoute ? groundedRouteStops(response.route, clip.text) : [];
      if (stops.length) showRouteSuggestion(stops);
      status.textContent = 'AI 建议，选中后才会用于本次规划。';
    } catch (error) {
      status.textContent = error.message + '，仍可用本地建议。';
    }
  }
  const submit = node('button', { type: 'submit', className: 'primary', textContent: '保存理由或校对' });
  const form = node('form', { className: 'stack' }, [
    node('h2', { textContent: '为什么想留这段？' }), description,
    clip.image ? node('img', { className: 'clip', src: clip.image, alt: '已收藏图片' }) : null,
    clip.type === 'image-text' ? extractedLabel : null,
    sourceLabel, singleField, spotField, routeField, routeEvidence, choices, otherLabel, status,
    node('div', { className: 'actions' }, [submit, node('button', { type: 'button', textContent: '跳过', onclick: () => dialog.close() }),
      manualRoute,
      endpoint && clip.image ? node('button', { type: 'button', textContent: '用 AI 分析这张图', onclick: suggest }) : null]),
  ]);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (sourceField.value && !safeUrl(sourceField.value)) { status.textContent = '请输入有效的 HTTPS 来源链接。'; return; }
    const customReason = other.checked ? otherField.value.trim() : '';
    submit.disabled = true;
    try {
      const isRoute = !routeField.hidden;
      const stops = isRoute ? normalizeRouteSpots(routeEditor.value.split('\n')) : [];
      const chosenSpot = isRoute ? stops[0] || '' : spotChoices.value === '__manual__' ? spotName.value.trim() : spotChoices.value;
      await onSave({ ...clip, spotName: stops.length > 1 ? '' : chosenSpot, routeSpots: stops.length > 1 ? stops : [],
        reasons: [...confirmed, ...(customReason ? [customReason] : [])], customReason,
        source: sourceField.value.trim(), sourceNeedsReview: sourceField.value.trim() === clip.source && clip.sourceNeedsReview,
        text: clip.type === 'image-text' ? extracted.value.trim() : clip.text });
      dialog.close();
    } catch (error) {
      status.textContent = error.message;
      submit.disabled = false;
    }
  };
  body.replaceChildren(form);
  if (!dialog.open) dialog.showModal();
  if (endpoint && !clip.image && clip.text) void suggest();
}
