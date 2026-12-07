import { node } from './app/dom.mjs';
import { normalizeHotelQuote, parseHotelText } from './app/hotel-quote.mjs';

function sourceLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    return url.origin + url.pathname;
  } catch { return ''; }
}

export async function openHotelQuote(dialog, body, save) {
  if (dialog.open) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const [page] = tab?.id == null ? [] : await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => ({
      selected: String(window.getSelection()).slice(0, 6000),
      source: location.origin + location.pathname,
      hotel: /(^|\.)ctrip\.com$/iu.test(location.hostname) && /\/hotel(?:s|detail)?\//iu.test(location.pathname)
        ? document.querySelector('h1')?.innerText?.trim() || document.title.split('预订价格')[0].trim() : '',
    }),
  }).catch(() => []);
  const form = node('form', { className: 'stack' });
  const selected = node('textarea', { rows: 3, value: page?.result?.selected || '', placeholder: '可粘贴报价文字' });
  const fields = {};
  const field = (name, label, type = 'text', value = '') => {
    fields[name] = node('input', { type, value, maxLength: 160 });
    if (type === 'number') fields[name].step = name === 'stayTotal' ? '.01' : '1';
    return node('label', { className: 'field' }, [label, fields[name]]);
  };
  const tax = node('input', { type: 'checkbox' });
  const feedback = node('p', { role: 'status' });
  const submit = node('button', { className: 'primary', type: 'submit', textContent: '确认并保存' });
  const fill = () => {
    for (const [name, value] of Object.entries(parseHotelText(selected.value))) {
      if (value && !fields[name].value) fields[name].value = value;
    }
  };
  form.append(
    node('h2', {}, ['保存酒店报价']),
    node('label', { className: 'field' }, ['报价文字', selected]),
    node('button', { type: 'button', textContent: '提取文字中的字段', onclick: fill }),
    field('hotel', '酒店名称', 'text', page?.result?.hotel || ''),
    field('room', '房型'),
    field('checkIn', '入住日期', 'date'), field('checkOut', '退房日期', 'date'),
    field('travelers', '人数', 'number'), field('rooms', '间数', 'number'),
    field('stayTotal', '整段住宿总价（人民币）', 'number'),
    node('label', { className: 'chip' }, [tax, '确认这是全团整段住宿含税总价']),
    field('cancellation', '取消条件（可选）'),
    field('source', '报价来源链接', 'url', sourceLink(page?.result?.source || tab?.url)),
    feedback, node('div', { className: 'actions' }, [
      submit, node('button', { type: 'button', textContent: '取消', onclick: () => dialog.close() }),
    ]),
  );
  fill();
  form.onsubmit = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(Object.entries(fields).map(([name, input]) => [name, input.value]));
    const quote = normalizeHotelQuote({ ...values, at: Date.now(), currency: 'CNY', taxIncluded: tax.checked,
      travelers: Number(values.travelers), rooms: Number(values.rooms), stayTotal: Number(values.stayTotal) });
    const source = sourceLink(values.source);
    if (!quote || !source) { feedback.textContent = '请填写酒店、房型和有效的 HTTPS 来源链接。'; return; }
    submit.disabled = true;
    try {
      await save({ type: 'hotel-quote', quote, source, text: quote.hotel + ' · ' + quote.room });
      dialog.close();
    } catch {
      feedback.textContent = '报价暂未保存，请重试。';
      submit.disabled = false;
    }
  };
  body.replaceChildren(form);
  dialog.showModal();
}
