import { node, link, safeUrl } from './dom.mjs';
import { expenseCategories, expenseStates } from './expenses.mjs';
import { dateAt } from './planner.mjs';
import { destinationPhoto } from './home.mjs';
import { curatedCase, datedTicketReminder, spotOrigin, stayStatus } from './plan-presentation.mjs';

const format = (amount, currency = 'CNY') => amount == null ? '待补充' :
  new Intl.NumberFormat('zh-CN', { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(amount);
const caption = (value) => node('p', { className: 'journal-note', textContent: value });
const heading = (title) => node('h2', { textContent: title });
const paragraphs = (values) => values.filter(Boolean).map(caption);

function sourceLink(value, label) {
  const url = safeUrl(value);
  if (!url) return null;
  for (const key of [...url.searchParams.keys()]) {
    if (/^(?:xsec_|utm_|session|token|auth|signature)/iu.test(key)) url.searchParams.delete(key);
  }
  return link(label || url.hostname, url.href);
}

function useImage(source) {
  return safeUrl(source)?.href || (/^\/api\/materials\/[\w.%~-]+\/image$/u.test(source || '') ||
    /^data:image\/(?:jpe?g|png|webp|gif);base64,[\w+/=]+$/iu.test(source || '') ? source : '');
}

function photoFigure(src, alt, source, credit, license) {
  const photo = node('figure', { className: 'journal-photo' }, [
    node('img', { src, alt, decoding: 'async', referrerPolicy: 'no-referrer' }),
    node('figcaption', {}, [sourceLink(source, credit || '图片来源'), license ? sourceLink(license, '图片许可') : null]),
  ]);
  photo.querySelector('img').addEventListener('error', () => { photo.hidden = true; });
  return photo;
}

function fromPlace(photo, name) {
  const src = useImage(photo?.src);
  return src ? photoFigure(src, name + '实拍', photo.source, photo.credit, photo.license) : null;
}

function rangeLabel(start, end) {
  return [start, end && start !== end ? end : ''].filter(Boolean).join(' 至 ') || '日期待确认';
}

export function journalSnapshot(trip, plan) {
  const days = plan.days || [];
  const start = trip.start || days[0]?.date || '';
  const nights = Math.max(0, (trip.days ?? days.length) - 1);
  const end = days.at(-1)?.date || (start && Number.isFinite(Date.parse(start)) && nights ? dateAt(start, nights) : start);
  const { items = [], currencies = {}, pending = 0 } = plan.expenses || {};
  const stays = plan.stays?.length ? plan.stays : (nights && start && Number.isFinite(Date.parse(start)) && plan.lodging ?
    [{ hotel: plan.lodging, checkIn: start, checkOut: days.length > 1 ? end : dateAt(start, nights) }] : []);
  return {
    dates: rangeLabel(start, end), start, end, nights, days, pending, currencies,
    fees: Object.entries(expenseCategories).map(([key, label]) => ({ label, items: items.filter((item) => item.category === key) })),
    stays: stays.map((stay) => ({
      ...stay, fees: items.filter((item) => {
        if (item.category !== 'lodging') return false;
        try {
          const [, from, to, hotel] = JSON.parse(item.key);
          return hotel === stay.hotel.id && from >= stay.checkIn && to <= stay.checkOut;
        } catch { return false; }
      }),
    })),
  };
}

function currencyTotals(view) {
  return Object.entries(view.currencies).map(([currency, total]) => {
    const range = total.max > total.total ? ' 至 ' + format(total.max, currency) : '';
    return currency + ' ' + format(total.total, currency) + range;
  });
}

function totals(view) {
  const amounts = currencyTotals(view);
  return amounts.length ? amounts.join(' / ') : '暂无可计算费用';
}

function feeAmount(fee) {
  return fee.amount == null ? '待补充' : fee.currency + ' ' + format(fee.amount, fee.currency) +
    (fee.max > fee.amount ? ' 至 ' + format(fee.max, fee.currency) : '');
}

function transportLabel(leg, places) {
  return [places.get(leg.from) || '上一站', leg.mode, leg.minutes == null ? '耗时待确认' : '约 ' + leg.minutes + ' 分钟',
    leg.source].filter(Boolean).join(' · ');
}

function budgetSheet(view, trip) {
  const budget = trip.budget == null ? '未设置' : format(trip.budget);
  return node('section', { className: 'journal-section journal-budget' }, [
    heading('预算与费用'),
    caption((trip.budgetKind === 'soft' ? '用户预算目标 · ' : '用户预算上限 · ') + budget),
    caption((view.pending ? '当前可计算费用 · ' : '可计算费用 · ') + totals(view)),
    view.pending ? caption(view.pending + ' 项待补充，当前小计仅包含已有金额。') : null,
    ...Object.entries(view.currencies).map(([currency, total]) => caption(currency + ' · 已核实 ' + format(total.verified, currency) +
      ' · 用户估算 ' + format(total.user, currency) + ' · 系统估算 ' + format(total.system, currency))),
    ...view.fees.map(({ label, items }) => node('section', { className: 'journal-fees' }, [
      node('h3', { textContent: label }),
      !items.length ? caption('本行程无此项') : node('table', {}, [
        node('thead', {}, [node('tr', {}, ['项目与来源', '金额', '状态'].map((name) => node('th', { textContent: name, scope: 'col' })))]),
        node('tbody', {}, items.map((fee) => node('tr', {}, [
          node('td', {}, [node('strong', { textContent: fee.name }),
            ...paragraphs([fee.source, fee.checkedAt ? '查询或核实于 ' + fee.checkedAt : '', fee.note, datedTicketReminder(fee)]),
            sourceLink(fee.sourceUrl, '查看费用来源')]),
          node('td', { textContent: feeAmount(fee) }),
          node('td', {}, [node('span', { className: 'journal-status status-' + fee.state, textContent: expenseStates[fee.state] || '待补充' })]),
        ]))),
      ]),
    ])),
  ]);
}

export function travelJournal(trip, plan, { planId, data, clips = [], terminal, revision } = {}) {
  const view = journalSnapshot(trip, plan);
  const destination = trip.destination || '我的旅行';
  const places = new Map([terminal, ...view.stays.map((stay) => stay.hotel),
    ...view.days.flatMap((day) => day.events.map(({ spot }) => spot))].filter(Boolean).map(({ id, name }) => [id, name]));
  const savedByPlace = new Map();
  for (const clip of clips.filter(({ placeId }) => placeId)) {
    const related = savedByPlace.get(clip.placeId) || [];
    related.push(clip);
    savedByPlace.set(clip.placeId, related);
  }
  const sources = new Map(clips.filter(({ source }) => safeUrl(source)).map((clip) => [clip.source, clip.title || places.get(clip.placeId) || '旅行收藏']));
  const notes = [...new Set([...(plan.violations || []), ...(plan.issues || [])])];
  const stops = view.days.flatMap((day) => day.events.map(({ spot }) => spot));
  const savedCover = stops.flatMap((spot) => (savedByPlace.get(spot.id) || []).map((clip) => ({ spot, clip })))
    .find(({ clip }) => useImage(clip.image));
  const photographedStop = stops.find((spot) => useImage(spot.photo?.src));
  const cityPhoto = destinationPhoto(destination);
  const featured = curatedCase(planId, data);
  const cityCover = cityPhoto ? photoFigure(cityPhoto.local, cityPhoto.subject + '实拍', cityPhoto.source,
    cityPhoto.credit + ' · 裁切展示', cityPhoto.license) : null;
  const cover = featured && cityCover ? cityCover : savedCover ? photoFigure(useImage(savedCover.clip.image),
    savedCover.spot.name + '的收藏图片', savedCover.clip.source, '图片原笔记') : photographedStop ?
    fromPlace(photographedStop.photo, photographedStop.name) : cityCover;
  const days = trip.days ?? view.days.length;
  const amounts = currencyTotals(view);
  const budgetType = trip.budgetKind === 'soft' ? '用户预算目标' : '用户预算上限';
  const titleBlock = node('div', { className: 'journal-cover-title' }, [
    featured || cityPhoto ? node('p', { className: 'journal-city-en', lang: 'en', textContent: featured?.english || cityPhoto.english }) : null,
    node('h1', { textContent: destination }),
    featured ? node('p', { className: 'journal-cover-subtitle', textContent: featured.subtitle }) : null,
  ]);
  const visual = node('div', { className: 'journal-cover-visual' }, [cover,
    node('div', { className: 'journal-cover-placeholder', 'aria-hidden': 'true', textContent: '拾途' }),
  ]);
  return node('article', { className: 'print-journal', 'aria-label': '旅行手册打印版' }, [
    node('section', { className: 'journal-cover' + (featured ? ' journal-cover-curated' : '') }, [
      node('header', { className: 'journal-mast' }, [
        node('span', { textContent: featured ? 'SHITU / TRAVEL STUDIO' : '拾途 / SHITU TRAVEL JOURNAL' }),
        node('span', { textContent: featured?.label || (data?.demo ? '演示案例' : '私人旅行手册') }),
      ]),
      ...(featured ? [visual, titleBlock] : [titleBlock, visual]),
      node('div', { className: 'journal-cover-meta' }, [
        node('p', { className: 'journal-cover-dates', textContent: view.dates }),
        node('p', { className: 'journal-cover-facts', textContent: days + ' 天 / ' + view.nights + ' 晚 / ' + trip.travelers + ' 人' }),
        featured ? caption(featured.feature) : null,
      ]),
    ]),
    node('section', { className: 'journal-section journal-overview' }, [
      node('header', { className: 'journal-overview-intro' }, [
        heading('旅行概览'),
        node('p', { className: 'journal-overview-destination', textContent: destination }),
        node('p', { className: 'journal-overview-dates', textContent: view.dates }),
        caption(days + ' 天 · 住宿 ' + view.nights + ' 晚 · 同行 ' + trip.travelers + ' 人'),
        revision ? caption('计划更新时间 · ' + revision) : null,
      ]),
      featured ? node('p', { className: 'journal-case-intro', textContent: featured.description }) : null,
      node('section', { className: 'journal-overview-cost' }, [
        node('div', {}, [node('h3', { textContent: '已知费用小计' }),
          ...amounts.map((amount) => node('p', { className: 'journal-overview-amount', textContent: amount })),
          caption(amounts.length ? (view.pending ? '部分金额 · ' + view.pending + ' 项待补充' : '现有费用项目均已有金额') :
            '暂无可计算费用' + (view.pending ? ' · ' + view.pending + ' 项待补充' : ''))]),
        node('div', {}, [node('h3', { textContent: budgetType }),
          node('p', { className: 'journal-overview-amount', textContent: trip.budget == null ? '未设置' : format(trip.budget) })]),
      ]),
      node('h3', { className: 'journal-route-title', textContent: '路线概览' }),
      ...view.days.map((day, index) => node('div', { className: 'journal-overview-day' }, [
        node('h3', { textContent: '第 ' + (index + 1) + ' 天 · ' + day.date }),
        caption(day.events.map(({ spot }) => spot.name).join(' → ') || '活动待确认'),
      ])),
    ]),
    ...view.days.map((day, index) => node('section', { className: 'journal-section journal-day' }, [
      node('header', { className: 'journal-day-title' }, [heading('第 ' + (index + 1) + ' 天'), caption(day.date)]),
      !day.events.length ? caption('活动待确认') : node('ol', { className: 'journal-stops' }, day.events.map(({ spot }) => {
        const related = savedByPlace.get(spot.id) || [];
        const image = related.find((clip) => useImage(clip.image));
        const incoming = day.legs?.find((leg) => leg.to === spot.id);
        const intro = spot.description || related.find((clip) => clip.text && clip.text !== spot.name && !clip.routeSpots?.length)?.text;
        const confirmed = spot.status === 'confirmed' && spot.validOn === day.date;
        return node('li', {}, [
          node('h3', { textContent: spot.name }),
          caption(spotOrigin(data, day.date, spot)),
          ...paragraphs([spot.duration > 0 ? '预计停留 ' + spot.duration + ' 分钟' : '', intro ? intro.slice(0, 170) : '',
            incoming ? transportLabel(incoming, places) : '', confirmed ? '' : '开放或预约待核实']),
          image ? photoFigure(useImage(image.image), spot.name + '的收藏图片', image.source, '图片原笔记') : fromPlace(spot.photo, spot.name),
          ...(spot.evidence || []).map((item) => node('p', { className: 'journal-note' }, [
            [item.fact, item.date].filter(Boolean).join(' · '), ' ', sourceLink(item.source, '查看出处'),
          ])),
          sourceLink(related.find(({ source }) => safeUrl(source))?.source || spot.source, '地点或笔记来源'),
        ]);
      })),
      day.legs?.length && !day.events.some(({ spot }) => spot.id === day.legs.at(-1).to) ?
        caption(transportLabel(day.legs.at(-1), places) + ' → ' + (places.get(day.legs.at(-1).to) || '当日终点')) : null,
    ])),
    view.stays.length ? node('section', { className: 'journal-section journal-stays' }, [
      heading('住宿安排'),
      ...view.stays.map(({ hotel, checkIn, checkOut, fees }) => {
        const roomCount = fees.find(({ rooms }) => Number.isInteger(rooms))?.rooms;
        return node('article', { className: 'journal-stay' }, [
          caption(rangeLabel(checkIn, checkOut)), node('h3', { textContent: hotel.name }),
          caption(stayStatus(data, { hotel, checkIn, checkOut })),
          ...paragraphs([hotel.address, hotel.chosenRoom || '房型待确认', roomCount ? roomCount + ' 间' : '房间数量待确认']),
          ...(fees.length ? fees.map((fee) => caption(fee.name + ' · ' + feeAmount(fee) + ' · ' + expenseStates[fee.state] +
            (fee.source ? ' · ' + fee.source : ''))) : [caption('住宿费用待补充')]),
          ...[...new Set([...(hotel.snapshots || []), hotel.snapshot, hotel.quote].filter((quote) =>
            quote?.cancellation && quote.checkIn >= checkIn && quote.checkOut <= checkOut &&
            quote.travelers === trip.travelers && (!hotel.chosenRoom || hotel.chosenRoom === quote.room))
            .map(({ cancellation }) => cancellation))].map((rule) => caption('报价取消条件 · ' + rule)),
          fromPlace(hotel.photo, hotel.name), sourceLink(hotel.source, '查看住宿来源'),
        ]);
      }),
    ]) : null,
    budgetSheet(view, trip),
    (notes.length || sources.size) ? node('section', { className: 'journal-section journal-sources' }, [
      heading('出发前核对与来源'),
      notes.length ? node('ul', { className: 'journal-checklist' }, notes.map((note) => node('li', { textContent: note }))) : null,
      ...[...sources].map(([url, label]) => node('p', { className: 'journal-note' }, [sourceLink(url, label)])),
    ]) : null,
  ]);
}

export function journalFilename(trip) {
  const destination = (trip.destination || '我的旅行').replace(/[<>:"/\\|?*\u0000-\u001f]/gu, ' ').trim().slice(0, 80);
  const date = /^\d{4}-\d{2}-\d{2}$/u.test(trip.start || '') ? trip.start : '';
  return ['拾途', destination || '我的旅行', date, '旅行手册'].filter(Boolean).join(' - ');
}

export async function printJournal(journal, trip, trigger, status) {
  trigger.disabled = true;
  status.textContent = '正在准备旅行手册和图片…';
  const images = [...journal.querySelectorAll('img')];
  const previousTitle = document.title;
  let timeout;
  const skipped = [];
  const restore = () => {
    document.title = previousTitle;
    trigger.disabled = false;
    for (const image of skipped) {
      if (!image.complete || image.naturalWidth) image.closest('figure').hidden = false;
    }
  };
  const afterPrint = () => {
    restore();
    status.textContent = '已关闭打印预览。保存位置和结果以浏览器为准。';
  };
  try {
    await Promise.race([
      Promise.allSettled([document.fonts?.ready, ...images.map((image) => image.decode())]),
      new Promise((resolve) => { timeout = setTimeout(resolve, 2200); }),
    ]);
    for (const image of images) {
      if (!image.naturalWidth) {
        image.closest('figure').hidden = true;
        skipped.push(image);
      }
    }
    if (typeof window.print !== 'function') throw new Error('当前浏览器未提供打印功能。');
    document.title = journalFilename(trip);
    status.textContent = skipped.length ? '手册已就绪，暂不可用的图片已略过。' : '手册已就绪，在打印预览中选择「另存为 PDF」。';
    window.addEventListener('afterprint', afterPrint, { once: true });
    window.print();
  } catch (error) {
    window.removeEventListener('afterprint', afterPrint);
    restore();
    status.textContent = '无法打开打印预览。' + error.message;
  } finally {
    clearTimeout(timeout);
  }
}
