import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const shimsSource = fs.readFileSync(path.join(__dirname, '../runtime/kitkat-shims.js'), 'utf8');

function runShims(extra = {}) {
  const ctx = {
    window: null,
    document: {
      documentElement: { classList: { add() {} } },
      contains: () => true,
      createDocumentFragment: () => ({ appendChild() {} }),
      createTextNode: (t) => ({ nodeType: 3, textContent: t }),
      createEvent: () => ({ initCustomEvent() {} }),
    },
    CSS: { supports: () => false },
    Node: function () {},
    Element: function () {},
    SVGElement: function () {},
    Document: function () {},
    DocumentFragment: function () {},
    NodeList: function () {},
    DOMTokenList: function () {},
    EventTarget: function () {},
    Event: function () {},
    Promise,
    setTimeout,
    clearTimeout,
    addEventListener() {},
    removeEventListener() {},
    ...extra,
  };
  ctx.Node.prototype = {};
  ctx.Element.prototype = {};
  ctx.SVGElement.prototype = {};
  ctx.Document.prototype = {};
  ctx.DocumentFragment.prototype = {};
  ctx.NodeList.prototype = {};
  ctx.DOMTokenList.prototype = { add() {}, remove() {}, toggle() {} };
  ctx.EventTarget.prototype = { addEventListener() {}, removeEventListener() {} };
  ctx.window = ctx;
  vm.runInNewContext(shimsSource, ctx);
  return ctx;
}

test('rewrites /agent/ URLs when __phoneboxAgentOrigin is set', () => {
  const ctx = runShims();
  assert.equal(ctx.__pbAgentUrl('/agent/api/state'), '/agent/api/state');
  ctx.__phoneboxAgentOrigin = 'http://127.0.0.1:41234/abc';
  assert.equal(ctx.__pbAgentUrl('/agent/api/state?x=1'), 'http://127.0.0.1:41234/abc/agent/api/state?x=1');
  assert.equal(ctx.__pbAgentUrl('/assets/www/style.css'), '/assets/www/style.css');
});

test('wraps fetch to forward /agent/ requests through __phoneboxAgentOrigin', async () => {
  let seenUrl = '';
  const ctx = runShims({
    fetch: async (url) => {
      seenUrl = url;
      return { ok: true };
    },
  });
  ctx.__phoneboxAgentOrigin = 'http://127.0.0.1:50000/tok';
  ctx.__pbInstallFetchProxy();
  await ctx.fetch('/agent/api/procs/kill?pid=1', { method: 'POST' });
  assert.equal(seenUrl, 'http://127.0.0.1:50000/tok/agent/api/procs/kill?pid=1');
});

test('computes percentage absolute bounds when CSS grid is unsupported', () => {
  const ctx = runShims();
  const el = { style: {} };
  const applied = ctx.__pbPlaceGridCell(el, 3, 2, 6, 4, 12, 6);
  assert.equal(applied, true);
  assert.equal(el.style.position, 'absolute');
  assert.equal(el.style.left, '25%');
  assert.equal(el.style.width, '50%');

  const insetEl = { style: {} };
  ctx.__pbPlaceGridCell(insetEl, 0, 0, 6, 4, 12, 6, 3);
  assert.equal(insetEl.style.left, 'calc(0% + 3px)');
  assert.equal(insetEl.style.width, 'calc(50% - 6px)');

  const kid1 = { style: {}, setAttribute() {} };
  const kid2 = { style: {}, setAttribute() {} };
  const kid3 = { style: {}, setAttribute() {} };
  ctx.__pbPlaceUniformGrid({ children: [kid1, kid2, kid3] }, 2, 2, 3);
  assert.equal(kid2.style.left, 'calc(50% + 3px)');
  assert.equal(kid2.style.top, 'calc(0% + 3px)');
  assert.equal(kid3.style.left, 'calc(0% + 3px)');
  assert.equal(kid3.style.top, 'calc(50% + 3px)');

  assert.equal(ctx.__pbColorAlpha('#2dd4bf', 0.22), 'rgba(45,212,191,0.22)');
  assert.equal(ctx.__pbColorAlpha('#fff', 0.1), 'rgba(255,255,255,0.1)');
  assert.equal(ctx.__pbSinglePage, true);
  assert.equal(ctx.__pbFastMs, 1000);

  const tBox = { style: {} };
  const tLbl = { style: {} };
  ctx.__pbTintCard(tBox, tLbl, '#f59e0b');
  assert.equal(tLbl.style.color, '#f59e0b');
  assert.equal(tBox.style.borderColor, 'rgba(245,158,11,0.4)');
  assert.equal(tBox.style.background, 'rgba(245,158,11,0.06)');

  const wrap = { style: {} };
  const toggled = {};
  const mediaBox = {
    clientWidth: 617,
    clientHeight: 537,
    classList: { toggle(c, on) { toggled[c] = !!on; } },
    querySelector: (s) => (s === '.art-wrap' ? wrap : null),
  };
  ctx.__pbFitMediaLayout(mediaBox, { naturalWidth: 336, naturalHeight: 188, classList: { contains: (c) => c === 'on' } });
  assert.equal(toggled['pb-media-col'], true);
  assert.equal(toggled['pb-media-lg'], true);
  assert.equal(toggled['pb-no-art'], false);
  assert.ok(parseInt(wrap.style.width, 10) >= 400);
  assert.ok(parseInt(wrap.style.height, 10) >= 220);

  ctx.__pbFitMediaLayout(mediaBox, { naturalWidth: 0, naturalHeight: 0, classList: { contains: () => false } });
  assert.equal(toggled['pb-no-art'], true);
  assert.equal(wrap.style.width, '64px');

  const fillBar = { style: {} };
  const trackEl = { style: {}, firstChild: fillBar };
  const volSlide = {
    classList: { contains: (c) => c === 'vol-slide' },
    querySelector: (s) => (s === '.pb-rtrack' ? trackEl : null),
  };
  const volInput = { parentNode: volSlide, style: {} };
  ctx.__pbSyncRangeFill(volInput, 82);
  assert.equal(fillBar.style.width, '82%');

  if (typeof Intl === 'object' && Intl.DateTimeFormat) {
    const FakeIntl = {
      DateTimeFormat: function (_loc, opts) {
        this._opts = opts;
        this.format = () => '25/12/2026 03:48';
      },
    };
    FakeIntl.DateTimeFormat.prototype = {};
    FakeIntl.DateTimeFormat.supportedLocalesOf = () => ['en-GB'];
    const ctxIntl = runShims({ Intl: FakeIntl });
    const dtf = new ctxIntl.Intl.DateTimeFormat('en-GB', { hourCycle: 'h23' });
    assert.equal(dtf._opts.hour12, false);
    const parts = Object.fromEntries(dtf.formatToParts(new Date()).map((x) => [x.type, x.value]));
    assert.equal(parts.hour, '03');
    assert.equal(parts.minute, '48');
  }
});

test('provides AbortController, performance.now, isConnected, and scrollTo shims', async () => {
  const ctx = runShims();
  const ctl = new ctx.AbortController();
  let aborted = false;
  ctl.signal.addEventListener('abort', () => { aborted = true; });
  ctl.abort();
  assert.equal(ctl.signal.aborted, true);
  assert.equal(aborted, true);

  assert.equal(typeof ctx.performance.now(), 'number');

  const el = { scrollLeft: 10, scrollTop: 0 };
  ctx.Element.prototype.scrollTo.call(el, { left: 100, top: 20 });
  assert.equal(el.scrollLeft, 100);
  ctx.Element.prototype.scrollBy.call(el, { left: 25 });
  assert.equal(el.scrollLeft, 125);

  const attrs = {};
  const svg = Object.assign(Object.create(ctx.SVGElement.prototype), {
    getAttribute: (k) => attrs[k] ?? null,
    setAttribute: (k, v) => { attrs[k] = String(v); },
  });
  svg.classList.add('ico', 'spin');
  assert.equal(svg.classList.contains('spin'), true);
  svg.classList.toggle('spin', false);
  assert.equal(attrs.class, 'ico');
  svg.dataset.icon = 'clock';
  assert.equal(attrs['data-icon'], 'clock');
});

test('polyfills new URL(url, base) when native URL is not constructible', () => {
  const ctx = runShims({
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    document: {
      documentElement: { classList: { add() {} } },
      contains: () => true,
      createDocumentFragment: () => ({ appendChild() {} }),
      createTextNode: (t) => ({ nodeType: 3, textContent: t }),
      createEvent: () => ({ initCustomEvent() {} }),
      createElement: () => ({
        set href(v) {
          const m = /^(https?:)\/\/([^/:]+(?::\d+)?)(\/[^?#]*)?(\?[^#]*)?(#.*)?$/.exec(v) || [];
          this.protocol = m[1] || '';
          this.host = m[2] || '';
          this.hostname = (this.host || '').split(':')[0];
          this.pathname = m[3] || '/';
          this.search = m[4] || '';
          this.hash = m[5] || '';
          this._href = v;
        },
        get href() { return this._href; },
      }),
    },
  });
  const u = new ctx.URL('/api/test?a=1', 'https://example.com:8080/page');
  assert.equal(u.origin, 'https://example.com:8080');
  assert.equal(u.hostname, 'example.com');
  assert.equal(u.pathname, '/api/test');
  assert.equal(ctx.URL.createObjectURL(), 'blob:x');
});

test('synthesizes pointer events from touch events when PointerEvent is absent', () => {
  const docListeners = {};
  const dispatched = [];
  const target = { dispatchEvent: (e) => dispatched.push(e) };
  const ctx = runShims({
    document: {
      documentElement: { classList: { add() {} } },
      body: target,
      contains: () => true,
      createDocumentFragment: () => ({ appendChild() {} }),
      createTextNode: (t) => ({ nodeType: 3, textContent: t }),
      createEvent: () => ({ initEvent(type, b, c) { this.type = type; this.bubbles = b; this.cancelable = c; } }),
      addEventListener: (type, fn) => { docListeners[type] = fn; },
    },
  });
  assert.equal(typeof ctx.Element.prototype.setPointerCapture, 'function');
  docListeners.touchstart({ changedTouches: [{ identifier: 7, target, clientX: 10, clientY: 20 }], touches: [{}] });
  docListeners.touchend({ changedTouches: [{ identifier: 7, target, clientX: 10, clientY: 20 }] });
  assert.equal(dispatched.length, 2);
  assert.equal(dispatched[0].type, 'pointerdown');
  assert.equal(dispatched[0].pointerId, 7);
  assert.equal(dispatched[1].type, 'pointerup');
});

test('falls back cleanly when CSSStyleDeclaration.getPropertyValue returns undefined for CSS vars', () => {
  function FakeStyle() {}
  FakeStyle.prototype = {
    getPropertyValue: () => undefined,
    setProperty() {},
    removeProperty() { return undefined; },
  };
  const ctx = runShims({ CSSStyleDeclaration: FakeStyle });
  const style = new ctx.CSSStyleDeclaration();
  assert.equal(style.getPropertyValue('--cpu'), '#2dd4bf');
  assert.equal(style.getPropertyValue('--unknown-var'), '');
  style.setProperty('--custom', ' #123456 ');
  assert.equal(style.getPropertyValue('--custom').trim(), '#123456');
  style.removeProperty('--custom');
  assert.equal(style.getPropertyValue('--custom'), '');
});

test('kitkat-i18n supports deriveStrings and translation overrides', () => {
  const i18nCode = fs.readFileSync(path.resolve(__dirname, '../runtime/kitkat-i18n.js'), 'utf8');
  const ctx = {
    window: null,
    navigator: { languages: ['tr-TR'], language: 'tr-TR' },
    document: { documentElement: {} },
    PhoneBoxLocaleData: {
      languages: [
        { code: 'en', name: 'English', nativeName: 'English', locale: 'en-GB' },
        { code: 'tr', name: 'Turkish', nativeName: 'Türkçe', locale: 'tr-TR' },
      ],
      locales: {
        en: { strings: { 'panel.allowedTool': 'Allowed: {tool}' }, catalog: {}, panel: {} },
        tr: { strings: { 'panel.allowedTool': 'İzin: {tool}' }, catalog: { Clock: 'Saat' }, panel: { Done: 'Bitti' } },
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(i18nCode, ctx);
  const I = ctx.window.PhoneBoxI18n;
  assert.equal(typeof I.deriveStrings, 'function');
  I.deriveStrings();
  assert.equal(I.englishOf('panel.allowedTool'), 'Allowed: {tool}');
  assert.equal(I.overrideProblem('Allowed: {tool}', 'Missing placeholder')?.kind, 'keep');
  assert.equal(I.setOverrides({ tr: { 'panel.allowedTool': 'Onaylandı: {tool}', 'tc:Clock': 'Zaman', 'tp:Done': 'Tamam' } }), true);
  assert.equal(I.t('panel.allowedTool', { tool: 'ls' }), 'Onaylandı: ls');
  assert.equal(I.tc('Clock'), 'Zaman');
  assert.equal(I.tp('Done'), 'Tamam');
});

test('mounts split-flap flip clock and flips only when hour or minute changes', async () => {
  function mkClassList() {
    const set = new Set();
    return {
      add: (...cs) => cs.forEach((c) => set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      contains: (c) => set.has(c),
    };
  }
  function mkEl(tag) {
    const el = {
      tagName: tag,
      className: '',
      classList: mkClassList(),
      style: {},
      children: [],
      textContent: '',
      clientWidth: 1256,
      clientHeight: 720,
      offsetWidth: 570,
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      querySelectorAll(sel) {
        const cls = sel.startsWith('.') ? sel.slice(1) : sel;
        const hits = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if ((ch.className || '').split(/\s+/).includes(cls)) hits.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return hits;
      },
      get firstChild() {
        return this.children[0] || null;
      },
    };
    el.ownerDocument = fakeDoc;
    return el;
  }
  const fakeDoc = {
    documentElement: { classList: { add() {} } },
    contains: () => true,
    createDocumentFragment: () => ({ appendChild() {} }),
    createTextNode: (t) => ({ nodeType: 3, textContent: t }),
    createEvent: () => ({ initCustomEvent() {} }),
    createElement: (tag) => mkEl(tag),
  };

  const ctx = runShims({ document: fakeDoc, innerWidth: 1280, innerHeight: 800 });
  const box = mkEl('div');
  ctx.__pbMountFlipClock(box);
  assert.equal(box.classList.contains('pb-flip-mode'), true);
  assert.ok(box.__pbFlipCards.hh && box.__pbFlipCards.mm);

  ctx.__pbUpdateFlipClock(box, '02', '49', '');
  const hh = box.__pbFlipCards.hh;
  const mm = box.__pbFlipCards.mm;
  assert.equal(hh.classList.contains('pb-flipping'), false);
  assert.equal(mm.classList.contains('pb-flipping'), false);
  assert.equal(hh.__parts.top.textContent, '02');
  assert.equal(mm.__parts.top.textContent, '49');
  assert.ok(parseInt(mm.style.height, 10) >= 500);
  assert.equal(mm.__parts.top.style.lineHeight, mm.style.height);

  // Same minute should not trigger animation
  ctx.__pbUpdateFlipClock(box, '02', '49', '');
  assert.equal(mm.classList.contains('pb-flipping'), false);

  // Changing minute flips only the minute card, keeping hours stationary
  ctx.__pbUpdateFlipClock(box, '02', '50', '');
  assert.equal(hh.classList.contains('pb-flipping'), false);
  assert.equal(mm.classList.contains('pb-flipping'), true);
  assert.equal(mm.__parts.top.textContent, '50');
  assert.equal(mm.__parts.bot.textContent, '49');
  assert.equal(mm.__parts.leafTop.textContent, '49');
  assert.equal(mm.__parts.leafBot.textContent, '50');

  await new Promise((r) => setTimeout(r, 560));
  assert.equal(mm.classList.contains('pb-flipping'), false);
  assert.equal(mm.__parts.bot.textContent, '50');
  assert.equal(mm.__parts.leafTop.textContent, '50');
});
