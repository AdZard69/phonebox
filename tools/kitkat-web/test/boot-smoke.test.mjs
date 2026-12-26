import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kitkatWww = path.resolve(__dirname, '../../../android/app/src/kitkat/assets/www');

function makeElement(tag = 'div', id = '', proto = null) {
  const classes = new Set();
  const children = [];
  const attrs = new Map();
  const styleProps = new Map();
  let htmlBuf = '';
  const el = Object.assign(proto ? Object.create(proto) : {}, {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id,
    hidden: false,
    textContent: '',
    value: '',
    dataset: {},
    children,
    childNodes: children,
    className: '',
    style: new Proxy({}, {
      set(_, k, v) { styleProps.set(k, v); return true; },
      get(_, k) {
        if (k === 'setProperty') return (p, v) => styleProps.set(p, v);
        if (k === 'getPropertyValue') return (p) => styleProps.get(p) || '';
        if (k === 'removeProperty') return (p) => styleProps.delete(p);
        if (k === 'getPropertyPriority') return () => '';
        return styleProps.get(k) || '';
      },
    }),
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? (classes.delete(c), false) : (classes.add(c), true)) : (f ? (classes.add(c), true) : (classes.delete(c), false))),
    },
    appendChild(n) { if (n) { n.parentNode = el; children.push(n); } return n; },
    insertBefore(n) { if (n) { n.parentNode = el; children.unshift(n); } return n; },
    removeChild(n) { const i = children.indexOf(n); if (i >= 0) children.splice(i, 1); return n; },
    replaceChild(n, o) { const i = children.indexOf(o); if (i >= 0) children[i] = n; return o; },
    contains(n) { return n === el || children.some((c) => c === n || (c.contains && c.contains(n))); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    querySelector(sel) { return makeElement(sel || 'div', '', proto); },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 800 }; },
    focus() {},
    blur() {},
    click() {},
  });
  Object.defineProperties(el, {
    innerHTML: {
      get: () => htmlBuf,
      set: (v) => {
        htmlBuf = String(v);
        if (v && !children.length) children.push(makeElement('svg', '', proto));
      },
    },
    firstChild: { get: () => children[0] || null },
    firstElementChild: { get: () => children[0] || null },
    content: { get: () => el },
  });
  return el;
}

test('kitkat JS bundle boots to window.__pbUp === true without Chromium 31+ globals', () => {
  assert.ok(fs.existsSync(path.join(kitkatWww, 'main.bundle.js')), 'run npm run build first');

  const elemProto = {};
  const elementsById = new Map();
  const rootEl = makeElement('html', '', elemProto);
  const bodyEl = makeElement('body', '', elemProto);
  const headEl = makeElement('head', '', elemProto);

  const getById = (id) => {
    if (!elementsById.has(id)) elementsById.set(id, makeElement('div', id, elemProto));
    return elementsById.get(id);
  };

  const doc = {
    documentElement: rootEl,
    head: headEl,
    body: bodyEl,
    activeElement: bodyEl,
    hidden: false,
    visibilityState: 'visible',
    readyState: 'complete',
    styleSheets: [],
    contains: () => true,
    getElementById: getById,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => makeElement(tag, '', elemProto),
    createElementNS: (_, tag) => makeElement(tag, '', elemProto),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    createDocumentFragment: () => makeElement('fragment', '', elemProto),
    createEvent: () => ({ initCustomEvent() {} }),
    addEventListener() {},
    removeEventListener() {},
  };

  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  const HostRegExp = RegExp;
  const StrictEs5RegExp = function RegExp(pattern, flags) {
    if (typeof flags === 'string' && /[uysdv]/.test(flags)) {
      throw new SyntaxError("Invalid flags supplied to RegExp constructor '" + flags + "'");
    }
    if (this instanceof StrictEs5RegExp) return new HostRegExp(pattern, flags);
    return HostRegExp(pattern, flags);
  };
  StrictEs5RegExp.prototype = HostRegExp.prototype;

  function MockCSSStyleDeclaration() {}
  MockCSSStyleDeclaration.prototype = {
    getPropertyValue: () => undefined,
    setProperty() {},
    removeProperty() { return undefined; },
  };
  const computedStyle = new MockCSSStyleDeclaration();

  // Intentionally omit Promise, fetch, AbortController, ResizeObserver, Map, Set, WeakSet, URLSearchParams
  // and enforce ES5/Chrome-30 RegExp flags and CSS custom property undefined behavior
  const ctx = {
    CSSStyleDeclaration: MockCSSStyleDeclaration,
    getComputedStyle: () => computedStyle,
    RegExp: StrictEs5RegExp,
    window: null,
    self: null,
    globalThis: null,
    document: doc,
    navigator: {
      userAgent: 'Mozilla/5.0 (Linux; Android 4.4.2; SM-T530 Build/KOT49H) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/30.0.0.0 Safari/537.36',
      language: 'en-US',
      languages: ['en-US'],
    },
    location: { href: 'http://appassets.androidplatform.net/assets/www/index.html', origin: 'http://appassets.androidplatform.net', search: '', pathname: '/assets/www/index.html', protocol: 'http:' },
    history: { replaceState() {}, pushState() {} },
    localStorage: storage,
    sessionStorage: storage,
    CSS: { supports: () => false },
    XMLHttpRequest: function () {
      this.open = () => {};
      this.setRequestHeader = () => {};
      this.send = () => { if (typeof this.onerror === 'function') this.onerror(new Error('offline')); };
      this.abort = () => {};
      this.getAllResponseHeaders = () => '';
    },
    Node: function () {},
    Element: function () {},
    HTMLElement: function () {},
    HTMLImageElement: function () {},
    Document: function () {},
    DocumentFragment: function () {},
    NodeList: function () {},
    DOMTokenList: function () {},
    EventTarget: function () {},
    Event: function () {},
    CustomEvent: function () { throw new Error('legacy non-constructible CustomEvent'); },
    Image: function () { return makeElement('img'); },
    URL: { createObjectURL: () => 'blob:1', revokeObjectURL() {} },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {} }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    console,
    __phoneboxKey: 'test-key',
    __phoneboxAgentOrigin: 'http://127.0.0.1:45678/secret',
    __phoneboxLanguages: ['en-US'],
    Android: {
      graphics: () => '{"mode":"auto","safe":false,"tripped":false}',
      systemTheme: () => 'dark',
      pluginRecovery: () => '{"supported":false}',
      version: () => '0.11.5',
      transport: () => 'none',
      is24Hour: () => false,
      pcs: () => '[]',
    },
  };
  ctx.Node.prototype = elemProto;
  ctx.Element.prototype = elemProto;
  ctx.HTMLElement.prototype = elemProto;
  ctx.HTMLImageElement.prototype = Object.assign(Object.create(elemProto), { setAttribute() {} });
  ctx.Document.prototype = elemProto;
  ctx.DocumentFragment.prototype = elemProto;
  ctx.NodeList.prototype = {};
  ctx.DOMTokenList.prototype = { add() {}, remove() {}, toggle() {} };
  ctx.EventTarget.prototype = { addEventListener() {}, removeEventListener() {} };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;

  vm.createContext(ctx);

  const html = fs.readFileSync(path.join(kitkatWww, 'index.html'), 'utf8');
  const scriptSrcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.ok(scriptSrcs.includes('kitkat-shims.js'));
  assert.ok(scriptSrcs.includes('polyfills-kitkat.js'));
  assert.ok(scriptSrcs.includes('main.bundle.js'));

  for (const src of scriptSrcs) {
    const code = fs.readFileSync(path.join(kitkatWww, src), 'utf8');
    vm.runInContext(code, ctx, { filename: src, timeout: 5000 });
  }

  assert.equal(ctx.__pbUp, true, 'main.bundle.js should finish booting and set window.__pbUp = true');
  assert.equal(rootEl.classList.contains('pb-no-grid'), true, 'pb-no-grid class should be applied');
});
