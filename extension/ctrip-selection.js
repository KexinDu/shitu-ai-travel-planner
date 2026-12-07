(() => {
  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = ':host{position:fixed;z-index:2147483647;font:14px system-ui;color:#222}button{cursor:pointer;padding:8px 12px}dialog{border:1px solid #a78e73;padding:20px;max-width:min(390px,90vw)}form,label{display:grid;gap:10px}label{gap:4px}p{margin:0;overflow-wrap:anywhere}';
  const button = document.createElement('button');
  button.textContent = '收藏到拾途';
  const dialog = document.createElement('dialog');
  shadow.append(style, button, dialog);
  document.documentElement.append(host);
  host.hidden = true;
  let selected;
  function hotelById(id) {
    return /^\d{1,20}$/u.test(id || '') ? { id, source: 'https://hotels.ctrip.com/hotels/' + id + '.html' } : null;
  }
  function hotelLink(value) {
    if (!value) return null;
    try {
      const url = new URL(value, location.href);
      if (url.protocol !== 'https:' || url.username || url.password ||
          !/(^|\.)ctrip\.com$/u.test(url.hostname)) return null;
      const pathId = /\/(?:hotels|hoteldetail)\/(\d+)\.html\/?$/iu.exec(url.pathname)?.[1];
      const queryId = /\/(?:hotelDetail|hotel-detail|hotels\/detail)(?:\.html)?\/?$/iu.test(url.pathname) ?
        [...url.searchParams].find(([key]) => key.toLowerCase() === 'hotelid')?.[1] : '';
      return hotelById(pathId || queryId);
    } catch { return null; }
  }
  const hotelMarkers = 'a[href],[data-href],[data-url],[data-hotel-id],[data-hotelid]';
  function markerHotel(element) {
    const ids = ['data-hotel-id', 'data-hotelid'].map((key) => hotelById(element.getAttribute(key)));
    const links = ['href', 'data-href', 'data-url'].map((key) => hotelLink(element.getAttribute(key)));
    const found = new Map([...ids, ...links].filter(Boolean).map((hotel) => [hotel.id, hotel]));
    return found.size === 1 ? found.values().next().value : null;
  }
  const nameKey = (value) => value.normalize('NFKC').replace(/[\p{P}\s]/gu, '');
  function matchingTitle(raw, element) {
    const key = nameKey(raw);
    if (key.length < 6) return null;
    for (let section = element; section; section = section.parentElement) {
      const links = [...(section.matches(hotelMarkers) ? [section] : []), ...section.querySelectorAll(hotelMarkers)];
      const matches = new Map();
      for (const link of links) {
        const hotel = markerHotel(link);
        const name = [link.querySelector('h2,h3,[class*="hotelName" i],[class*="hotel-name" i]')?.textContent, link.innerText, link.getAttribute('aria-label'), link.getAttribute('title')]
          .find((value) => value && nameKey(value) === key);
        if (hotel && name) matches.set(hotel.id, { ...hotel, name: name.trim(), section });
      }
      if (matches.size) return matches.size === 1 ? matches.values().next().value : null;
      if (section === document.body) break;
    }
    return null;
  }
  function detailHotel() {
    const hotel = hotelLink(location.href) || hotelLink(document.querySelector('link[rel="canonical"]')?.href) ||
      hotelLink(document.querySelector('meta[property="og:url"]')?.content);
    const detailTitle = /预订价格|联系电话位置地址|预订[-－]|价格、点评/u.test(document.title) || /^\/hotels\/detail\/?$/iu.test(location.pathname);
    if (!hotel && !detailTitle) return null;
    const pageTitle = document.title.split(/预订价格|预订[-－]|\s*[【〖]携程/u)[0].trim();
    const heading = document.querySelector('[itemprop="name"],h1,[class*="hotelName" i],[class*="hotel-name" i],[class*="hotelTitle" i]')?.textContent?.trim();
    const name = (/预订价格|联系电话位置地址|预订[-－]|价格、点评/u.test(document.title) && pageTitle ? pageTitle : heading || pageTitle).slice(0, 120);
    return name ? { ...hotel, name, section: null } : null;
  }
  const roomArea = 'tr,[role="dialog"],[class*="roomItem" i],[class*="roomRow" i],[class*="ratePlan" i],[class*="roomName" i],[class*="roomList" i]';
  const recommendation = '[class*="recommendHotel" i],[class*="hotelRecommend" i],[class*="recommend-hotel" i],[class*="nearbyHotel" i],[class*="nearby-hotel" i],[class*="similarHotel" i],[class*="similar-hotel" i]';
  function context(element) {
    const detail = detailHotel();
    if (detail && !element.closest(recommendation) && element.closest(roomArea)) return detail;
    for (let section = element; section && section !== document.body; section = section.parentElement) {
      const own = section.matches(hotelMarkers) ? [section] : [];
      const links = [...own, ...section.querySelectorAll(hotelMarkers)].map((link) => ({ link, hotel: markerHotel(link) })).filter((item) => item.hotel);
      const ids = new Set(links.map((item) => item.hotel.id));
      if (ids.size > 1) break;
      if (ids.size === 1) {
        const { hotel, link } = links[0];
        const title = section.querySelector('h2,h3,[class*="hotelName"],[class*="hotel-name"]')?.textContent || link.textContent;
        if (title?.trim()) return { ...hotel, name: title.trim().slice(0, 120), section };
      }
    }
    return element.closest(recommendation) ? null : detail;
  }
  const roomTitle = '[itemprop="name"][class*="room" i],[data-room-name],[class*="roomName" i],[class*="room-name" i],[class*="roomTitle" i],[class*="room-title" i]';
  const roomPattern = /^[^\n¥￥\d]{2,55}(?:床房|双床|大床|套房|家庭房|亲子房|榻榻米|标准间|单人间|双人间|三人间|客房|房间)(?:\s*[（(][^）)]+[）)])?$/u;
  function roomHeadings(root) {
    const candidates = root.querySelectorAll(roomTitle + ',h2,h3,h4,h5,strong,[role="heading"],span,div');
    return [...candidates].filter((node) => node.getClientRects().length && !/^(?:选择|查看|预订|筛选|更换|全部|更多|可订)(?:房间|房型|客房)$/u.test(node.textContent.trim()) &&
      (node.matches(roomTitle) || (!node.children.length && roomPattern.test(node.textContent.trim()))));
  }
  function roomForPrice(start, end) {
    for (let area = start; area && area !== document.body; area = area.parentElement) {
      if (!area.contains(end) || area.closest(recommendation)) continue;
      const headings = [...(area.matches(roomTitle) ? [area] : []), ...roomHeadings(area)];
      const names = [...new Set(headings.map((heading) => heading.textContent.trim()).filter(Boolean))];
      if (names.length > 1) return '';
      if (names.length === 1) return names[0].slice(0, 120);
    }
    return '';
  }
  function samePriceRooms(amount) {
    const value = amount.replace(/[^\d.]/gu, '');
    const names = new Set();
    for (const heading of roomHeadings(document)) {
      if (!heading.getClientRects().length || heading.closest(recommendation)) continue;
      for (let area = heading.parentElement; area && area !== document.body; area = area.parentElement) {
        const headings = roomHeadings(area);
        if (new Set(headings.map((node) => node.textContent.trim())).size > 1) break;
        const prices = [...area.innerText.matchAll(/[¥￥]\s*([\d,.]+)/gu)];
        if (!prices.length) continue;
        if (prices.some((price) => price[1].replaceAll(',', '') === value)) names.add(heading.textContent.trim());
        break;
      }
    }
    return [...names].filter(Boolean).slice(0, 20);
  }
  function partialPrice(range, raw) {
    if (!/^[¥￥]?\s*[\d,.]+\s*(?:起)?$/u.test(raw)) return false;
    const start = range.startContainer;
    const end = range.endContainer;
    const left = start.nodeType === 3 ? start.textContent.slice(0, range.startOffset) : '';
    const right = end.nodeType === 3 ? end.textContent.slice(range.endOffset) : '';
    if (/\d[,.]?$/u.test(left) || /^[,.]?\d/u.test(right)) return true;
    const wrapper = start.parentElement === end.parentElement ? start.parentElement : null;
    if (!wrapper) return false;
    const full = wrapper.textContent.trim();
    return /^[¥￥]\s*[\d,.]+\s*(?:起)?$/u.test(full) &&
      full.replace(/[^\d.]/gu, '') !== raw.replace(/[^\d.]/gu, '');
  }
  function completedName(raw, start, end, hotel, roomName) {
    if (raw.length < 2 || !/[\p{L}]/u.test(raw) || /[¥￥]/u.test(raw)) return raw;
    const title = start.closest(roomTitle + ',h1,a[href],[class*="hotelName" i],[class*="hotel-name" i]');
    if (!title?.contains(end)) return raw;
    const text = title.textContent.trim();
    const names = [roomName, hotel?.name, roomPattern.test(text) ? text : ''].filter(Boolean);
    return names.find((name) => nameKey(name) === nameKey(text) && nameKey(name).includes(nameKey(raw))) || raw;
  }
  function refresh(fallback) {
    if (dialog.open) return;
    const sel = getSelection();
    const raw = sel?.toString().trim() || fallback?.textContent?.trim();
    const element = (node) => node instanceof Element ? node : node?.parentElement;
    const hasSelection = Boolean(sel?.toString().trim() && sel.rangeCount);
    const start = hasSelection ? element(sel.anchorNode) : fallback;
    const end = hasSelection ? element(sel.focusNode) : fallback;
    host.hidden = true;
    if (!raw || !start || !end || start.closest('input,textarea,[contenteditable]')) return;
    if (hasSelection && partialPrice(sel.getRangeAt(0), raw)) { selected = null; return; }
    const startHotel = context(start);
    const endHotel = context(end);
    const rangeElement = hasSelection ? element(sel.getRangeAt(0).commonAncestorContainer) : start;
    const scopedRoom = rangeElement?.closest(roomArea);
    const hotel = scopedRoom && !start.closest(recommendation) && !end.closest(recommendation) && detailHotel() ||
      (startHotel && endHotel && (startHotel.id ? endHotel.id === startHotel.id : !endHotel.id && endHotel.name === startHotel.name) ? startHotel :
        startHotel && endHotel ? null : matchingTitle(raw, start));
    if (!hotel && !hasSelection) return;
    const roomRow = start.closest('tr,[class*="roomItem" i],[class*="roomRow" i],[class*="ratePlan" i]');
    const lines = roomRow?.contains(end) ? roomRow.innerText : hotel?.section?.innerText || '';
    const address = hotel?.section?.querySelector('[class*="address"],[class*="location"]')?.textContent ||
      (!hotel?.section && hotel && document.querySelector('[class*="hotelAddress"],[class*="hotel-address"]')?.textContent);
    const nearbyText = start.parentElement?.innerText || '';
    const visiblePrices = [...(lines || nearbyText).matchAll(/[¥￥]\s*[\d,.]+(?:\s*起)?/gu)];
    const selectedNumber = /^\d[\d,]*(?:\.\d{1,2})?$/u.test(raw) ? raw.replaceAll(',', '') : '';
    const hint = /[¥￥]/u.test(raw) ? [...raw.matchAll(/[¥￥]\s*[\d,.]+(?:\s*起)?/gu)] : selectedNumber
      ? [...new Set(visiblePrices.map(([price]) => price).filter((price) => price.replace(/[^\d.]/gu, '') === selectedNumber))].map((price) => [price])
      : visiblePrices;
    const roomName = hotel ? roomForPrice(start, end) || (roomPattern.test(raw) ? raw : '') : '';
    const roomOptions = hotel && detailHotel()?.name === hotel.name && hint.length === 1 ? samePriceRooms(hint[0][0]) : [];
    if (roomName && !roomOptions.includes(roomName)) roomOptions.unshift(roomName);
    selected = { roomName, roomOptions, hotelId: hotel?.id, source: hotel?.source, name: hotel?.name, text: completedName(raw, start, end, hotel, roomName).slice(0, 500),
      address: address?.trim().slice(0, 160) || '', priceHint: hint.length === 1 ? hint[0][0] : '' };
    const rect = hasSelection ? sel.getRangeAt(0).getBoundingClientRect() : fallback.getBoundingClientRect();
    host.style.left = Math.max(8, Math.min(innerWidth - 135, rect.left)) + 'px';
    host.style.top = Math.max(8, Math.min(innerHeight - 50, rect.bottom + 7)) + 'px';
    host.hidden = false;
  }
  let timer;
  document.addEventListener('selectionchange', () => { clearTimeout(timer); timer = setTimeout(refresh, 120); });
  document.addEventListener('pointerup', (event) => {
    if (event.target === host) return;
    clearTimeout(timer);
    timer = setTimeout(refresh, 80);
  });
  document.addEventListener('pointerover', (event) => {
    if (dialog.open || getSelection()?.toString().trim() || !(event.target instanceof Element)) return;
    const target = event.target.closest('a[href],h1,[class*="roomName" i],[class*="hotelName" i]');
    if (target && (hotelLink(target.href) || target.matches('h1,[class*="roomName" i],[class*="hotelName" i]'))) refresh(target);
  });
  button.addEventListener('mousedown', (event) => event.preventDefault());
  const make = (tag, text = '') => { const el = document.createElement(tag); el.textContent = text; return el; };
  button.onclick = async () => {
    const item = selected;
    if (!item || dialog.open) return;
    const form = make('form');
    const feedback = make('p');
    const choice = make('select');
    choice.setAttribute('aria-label', '入住安排');
    const placeholder = new Option('请选择入住时间', '');
    placeholder.disabled = true;
    choice.add(placeholder);
    choice.add(new Option('还不确定', 'unknown'));
    choice.value = '';
    choice.add(new Option('选择入住和退房日期', 'date'));
    const first = make('input');
    const last = make('input');
    first.type = last.type = 'date';
    const dates = make('div');
    const field = (label, input) => { const wrapper = make('label', label); wrapper.append(input); return wrapper; };
    const nextDay = (date) => new Date(Date.parse(date + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
    dates.append(field('入住日期', first), field('退房日期（选填，默认次日）', last));
    choice.onchange = () => { dates.hidden = choice.value !== 'date'; };
    choice.onchange();
    const shortcuts = make('div');
    dates.prepend(shortcuts);
    const save = make('button', '确认收藏');
    const cancel = make('button', '取消');
    cancel.type = 'button';
    cancel.onclick = () => dialog.close();
    const name = make('input');
    const source = make('input');
    name.required = !item.hotelId;
    name.value = item.name || '';
    const roomName = make('input');
    roomName.value = item.roomName || '';
    roomName.placeholder = '未识别时可留空';
    if (!item.hotelId && /^[^\n\r]{6,100}$/u.test(item.text) && /酒店|宾馆|民宿|客栈|公寓/u.test(item.text) && !/[¥￥]/u.test(item.text)) {
      name.value = item.text;
    }
    source.type = 'url';
    const manual = item.hotelId ? null : make('div');
    if (manual) manual.append(make('p', '可先按名称收藏。提供详情链接后，才会与该酒店的已确认资料归并。'),
      field('酒店名称', name), field('携程酒店详情链接（选填）', source));
    form.append(make('h2', item.name || '确认所属酒店'), make('p', item.text), make('p', [item.address, item.priceHint].filter(Boolean).join(' · ')),
      choice, dates, feedback, save, cancel);
    if (manual) form.insertBefore(manual, choice);
    if (item.priceHint || /^\d[\d,.]*$/u.test(item.text)) {
      const options = make('select');
      const manualRoom = field('手动填写房型', roomName);
      options.onchange = () => {
        manualRoom.hidden = options.value !== '__manual__';
        manualRoom.style.display = manualRoom.hidden ? 'none' : '';
        roomName.value = options.value === '__manual__' ? '' : options.value;
      };
      for (const label of item.roomOptions) options.add(new Option(label, label));
      options.add(new Option('其他房型，手动填写', '__manual__'));
      options.selectedIndex = item.roomOptions.length === 1 ? 0 : -1;
      options.onchange();
      form.insertBefore(field('选择房型', options), choice);
      form.insertBefore(manualRoom, choice);
    }
    dialog.replaceChildren(form);
    dialog.showModal();
    chrome.runtime.sendMessage({ type: 'ctrip-known-hotel', hotelId: item.hotelId }).then((known) => {
      if (known?.nights?.length) {
        shortcuts.append(make('p', '最近编辑行程的住宿日期'));
        for (const night of known.nights) {
          const checkout = nextDay(night);
          const option = make('button', night + ' 至 ' + checkout);
          option.type = 'button';
          option.onclick = () => { first.value = night; last.value = checkout; };
          shortcuts.append(option);
        }
      }
      if (known?.ok && !choice.value && !first.value && known.firstNight) {
        first.value = known.firstNight;
        last.value = known.lastNight > known.firstNight ? known.lastNight : nextDay(known.firstNight);
      }
    }).catch(() => { feedback.textContent = '无法读取此前的入住安排。'; });
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (!choice.value) { feedback.textContent = '请选择入住时间，或选择还不确定。'; return; }
      if (choice.value === 'date' && (!first.value || (last.value && last.value <= first.value))) {
        feedback.textContent = '请选择入住日期，退房日期必须晚于入住日期。'; return;
      }
      const hotel = item.hotelId ? { id: item.hotelId, source: item.source } : hotelLink(source.value);
      if (source.value && !hotel) { feedback.textContent = '请输入有效的携程酒店详情链接，或留空先收藏。'; return; }
      save.disabled = true;
      try {
        const result = await chrome.runtime.sendMessage({ type: 'ctrip-save-hotel', item: { ...item, hotelId: hotel?.id || '', source: hotel?.source || location.origin + location.pathname, name: name.value || item.name, roomName: roomName.value,
          firstNight: choice.value === 'date' ? first.value : '', lastNight: choice.value === 'date' ? last.value || nextDay(first.value) : '' } });
        if (!result?.ok) throw new Error(result?.error);
        dialog.close();
        getSelection()?.removeAllRanges();
        host.hidden = true;
      } catch { feedback.textContent = '未能保存，请重新加载扩展并刷新页面后重试。'; save.disabled = false; }
    };
  };
})();
