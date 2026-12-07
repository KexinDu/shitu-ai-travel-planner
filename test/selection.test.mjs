import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const script = readFileSync(new URL('../extension/selection.js', import.meta.url), 'utf8');

test('松开鼠标与滚动后定位浮钮，保存正文、评论与独立图片', async () => {
  const events = {};
  const sent = [];
  const buttons = [];
  class Element {
    style = {};
    attributes = {};
    addEventListener() {}
    append() {}
    attachShadow() { return this; }
    setAttribute(name, value) { this.attributes[name] = value; }
    getAttribute(name) { return this.attributes[name] || null; }
    get offsetWidth() { return 120; }
    get isConnected() { return true; }
  }
  const anchor = new Element();
  const image = new Element();
  image.tagName = 'IMG';
  image.currentSrc = 'https://sns-webpic-qc.xhscdn.com/image1!thumbnail';
  image.setAttribute('srcset', 'https://sns-webpic-qc.xhscdn.com/image1!thumb 200w, https://sns-webpic-qc.xhscdn.com/image1!view 900w');
  image.setAttribute('data-original', 'https://sns-webpic-qc.xhscdn.com/image1');
  image.closest = (selector) => selector === 'img' ? image : null;
  image.getBoundingClientRect = () => ({ left: 50, right: 350, top: 60, bottom: 260, width: 300, height: 200 });
  const location = new URL('https://www.xiaohongshu.com/explore/0123456789abcdef01234567');
  let comment = false;
  let top = 180;
  anchor.closest = (selector) => comment && selector.includes('comment') ? anchor : null;
  let quote = '想看看海边栈道';
  let frame;
  const sandbox = {
    Element, URL, innerWidth: 960, innerHeight: 640, location,
    requestAnimationFrame(fn) { frame = fn; return 1; },
    cancelAnimationFrame() {},
    getComputedStyle() { return {}; },
    document: { createElement(tag) {
      const element = new Element();
      if (tag === 'button') buttons.push(element);
      return element;
    }, documentElement: { append() {} }, addEventListener: (type, handler) => { events[type] = handler; } },
    window: { addEventListener() {}, getSelection: () => ({
      toString: () => quote, rangeCount: 1, anchorNode: anchor,
      getRangeAt: () => ({ getClientRects: () => [{ left: 22, top, bottom: top + 19, width: 150 }] }),
    }) },
    chrome: { runtime: { sendMessage: async (message) => { sent.push({ kind: message.type, ...message.clip }); return { ok: true }; } } },
  };
  runInNewContext(script, sandbox);
  const [words, media] = buttons;
  assert.equal(words.hidden, true);
  events.pointerup({ target: anchor }); frame();
  assert.equal(words.hidden, false);
  const old = words.style.top;
  top = 145;
  events.scroll(); frame();
  assert.equal(words.hidden, false);
  assert.notEqual(words.style.top, old);
  words.onclick();
  await Promise.resolve();
  assert.equal(sent[0].kind, 'save-selection');
  assert.equal(sent[0].source, location.href);
  assert.equal(sent[0].type, 'post');
  comment = true;
  quote = '评论：返程注意末班车';
  events.selectionchange(); frame();
  words.onclick();
  await Promise.resolve();
  assert.equal(sent[1].type, 'comment');
  events.pointerover({ target: image });
  assert.equal(media.hidden, false);
  media.onclick();
  await Promise.resolve();
  assert.equal(sent[2].kind, 'save-image');
  assert.match(sent[2].imageUrl, /!view$/u);
  assert.match(sent[2].originalUrl, /\/image1$/u);
});
