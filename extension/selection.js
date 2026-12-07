(() => {
  if (globalThis.travelSelectionLoaded) return;
  globalThis.travelSelectionLoaded = true;

  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'closed' });
  const surface = document.createElement('div');
  surface.setAttribute('popover', 'manual');
  Object.assign(surface.style, { position: 'fixed', inset: '0', margin: '0', padding: '0', border: '0',
    width: '100%', height: '100%', background: 'transparent', pointerEvents: 'none', zIndex: '2147483647' });
  const style = document.createElement('style');
  style.textContent = 'div::backdrop { pointer-events:none; background:transparent }';
  function createButton(label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.hidden = true;
    button.textContent = label;
    Object.assign(button.style, { position: 'fixed', pointerEvents: 'auto', border: '0', borderRadius: '9px',
      background: '#18584b', color: '#fff', padding: '9px 13px', font: '600 14px system-ui', cursor: 'pointer', boxShadow: '0 4px 14px #183f3b66' });
    button.addEventListener('pointerdown', (event) => event.preventDefault());
    surface.append(button);
    return button;
  }
  const words = createButton('加入心动片段');
  const media = createButton('收藏图片');
  shadow.append(style, surface);
  document.documentElement.append(host);
  let selected;
  let hovered;
  let pendingFrame;

  function open() {
    if (surface.showPopover && !surface.matches(':popover-open')) {
      try { surface.showPopover(); }
      catch { surface.removeAttribute('popover'); }
    }
  }
  function position(button, x, y) {
    open();
    button.hidden = false;
    button.style.left = Math.max(6, Math.min(x, innerWidth - button.offsetWidth - 8)) + 'px';
    button.style.top = Math.max(4, Math.min(y, innerHeight - 42)) + 'px';
  }

  const noteArea = '#noteContainer, [data-note-id], [class*="note-detail" i], [class*="note-container" i]';
  const notePath = /\/(?:explore|discovery\/item)\/([a-f0-9]{24})(?:\/|$)/iu;
  function noteInfo(element) {
    const note = element?.closest(noteArea);
    const current = new URL(location.href);
    const active = notePath.exec(current.pathname);
    const id = note?.getAttribute('data-note-id');
    const anchor = element?.closest('a[href]') || note?.querySelector('a[href*="/explore/"], a[href*="/discovery/item/"]');
    let linked;
    try { linked = anchor && new URL(anchor.href, current); } catch {}
    const sameSite = linked && /^(?:www\.)?xiaohongshu\.com$/u.test(linked.hostname);
    let source = current.href;
    if (!active && sameSite && notePath.test(linked.pathname)) source = linked.href;
    else if (!active && /^[a-f0-9]{24}$/iu.test(id || '')) source = new URL('/explore/' + id, current.origin).href;
    const title = (note?.querySelector('#detail-title, [class*="title" i]')?.textContent || document.title || '').trim().slice(0, 220);
    const content = (note || (active ? document : null))?.querySelector?.('#detail-desc,[class*="note-desc" i],[data-testid="note-content"]');
    const locationLabel = note?.querySelector('[class*="location-tag" i],[data-testid="location"]');
    const noteContext = [content?.textContent, locationLabel?.textContent].filter(Boolean).join('\n').trim().slice(0, 2400);
    return { source, title, noteContext };
  }
  function refreshText() {
    const selection = window.getSelection();
    const quote = selection?.toString().trim();
    const anchor = selection?.anchorNode instanceof Element ? selection.anchorNode : selection?.anchorNode?.parentElement;
    if (!quote || !selection.rangeCount || !anchor || anchor.closest('input, textarea, [contenteditable="true"]')) {
      words.hidden = true;
      selected = null;
      return;
    }
    const range = selection.getRangeAt(0);
    const rectangles = range.getClientRects();
    const rect = [...rectangles].find((item) => item.width > 0 && item.bottom > 0 && item.top < innerHeight);
    if (!rect) { words.hidden = true; return; }
    const comment = anchor.closest('[class*="comment-item" i], [data-comment-id], [class*="comment-content" i], [class*="comments-container" i]');
    const snapshot = { type: comment ? 'comment' : 'post', text: quote.slice(0, 6000),
      commentId: comment?.getAttribute('data-comment-id') || '', ...noteInfo(anchor) };
    const changed = snapshot.text !== selected?.text || snapshot.source !== selected?.source || snapshot.type !== selected?.type;
    if (changed) { words.textContent = '加入心动片段'; words.disabled = false; }
    selected = snapshot;
    position(words, rect.left, rect.top > 46 ? rect.top - 42 : rect.bottom + 6);
  }
  function updateSoon() {
    if (pendingFrame != null) cancelAnimationFrame(pendingFrame);
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = null;
      refreshText();
      if (hovered?.isConnected) locateMedia(hovered);
      else media.hidden = true;
    });
  }

  function candidateUrl(value) {
    try {
      const url = new URL(value, location.href);
      return url.protocol === 'https:' && /(?:^|\.)xhscdn\.com$/iu.test(url.hostname) ? url.href : '';
    } catch { return ''; }
  }
  function imageSource(image) {
    const explicit = ['data-original', 'data-original-src', 'data-raw-src', 'data-origin-src'].map((key) => candidateUrl(image.getAttribute(key))).find((url) => url && !/[!?]/u.test(new URL(url).pathname) && !/imageView|resize|thumbnail/iu.test(new URL(url).search));
    const srcset = (image.getAttribute('srcset') || image.getAttribute('data-srcset') || '').split(',')
      .map((item) => item.trim().split(/\s+/u)).map(([url, size]) => ({ url: candidateUrl(url), size: parseFloat(size) || 0 }))
      .filter((item) => item.url).sort((a, b) => b.size - a.size);
    const background = /url\(["']?([^"')]+)["']?\)/u.exec(getComputedStyle(image).backgroundImage)?.[1];
    const preview = srcset[0]?.url || [image.currentSrc, image.getAttribute('data-src'), image.src, background].map(candidateUrl).find(Boolean) || '';
    const identityUrl = explicit || preview;
    const mediaPath = identityUrl ? new URL(identityUrl).pathname.split('!')[0] : '';
    return { originalUrl: explicit || '', imageUrl: preview, displayUrl: image.currentSrc || image.src, imageKey: image.getAttribute('data-image-id') || mediaPath,
      description: (image.alt || image.title || image.getAttribute('aria-label') || '').trim(), ...noteInfo(image) };
  }
  function mediaAt(target) {
    const note = target?.closest?.(noteArea);
    if (!note && !notePath.test(location.pathname)) return null;
    const image = target?.closest?.('img') || target?.closest?.('[class*="swiper-slide" i], [class*="image-container" i]')?.querySelector('img') || target;
    if (!image?.getBoundingClientRect) return null;
    const rect = image.getBoundingClientRect();
    if (rect.width < 130 || rect.height < 110) return null;
    if (image.tagName !== 'IMG' && !imageSource(image).imageUrl) return null;
    return image;
  }
  function locateMedia(image) {
    const rect = image.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom < 0 || rect.top >= innerHeight) { media.hidden = true; return; }
    position(media, Math.max(rect.left + 8, rect.right - 115), rect.top + 8);
  }

  async function send(button, message, label) {
    if (button.disabled) return;
    button.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage(message);
      if (!result?.ok) throw new Error(result?.error || '保存失败，可重试');
      button.textContent = result.message || label;
    } catch (error) {
      const message = error.message || '';
      button.textContent = /context invalidated|receiving end does not exist/iu.test(message)
        ? '插件已更新，刷新笔记后重试' : message || '保存失败，可重试';
      button.disabled = false;
    }
  }
  words.onclick = () => {
    if (selected) void send(words, { type: 'save-selection', clip: { ...selected } }, '已加入心动片段');
  };
  media.onclick = () => {
    if (hovered) void send(media, { type: 'save-image', clip: imageSource(hovered) }, '已收藏图片');
  };
  document.addEventListener('pointerover', (event) => {
    if (event.target === host) return;
    const image = mediaAt(event.target);
    if (image !== hovered) { media.textContent = '收藏图片'; media.disabled = false; }
    hovered = image;
    if (hovered) locateMedia(hovered);
    else media.hidden = true;
  }, true);
  document.addEventListener('contextmenu', (event) => {
    refreshText();
    if (selected) chrome.runtime.sendMessage({ type: 'remember-text', clip: selected }).catch(() => {});
    const image = mediaAt(event.target);
    if (image) chrome.runtime.sendMessage({ type: 'remember-image', clip: imageSource(image) }).catch(() => {});
  }, true);
  document.addEventListener('selectionchange', updateSoon);
  document.addEventListener('pointerup', (event) => { if (event.target !== host) updateSoon(); }, true);
  document.addEventListener('keyup', (event) => {
    if (event.key === 'Escape') { words.hidden = true; media.hidden = true; return; }
    if (event.shiftKey) updateSoon();
  }, true);
  document.addEventListener('scroll', updateSoon, { capture: true, passive: true });
  window.addEventListener('resize', updateSoon);
})();
