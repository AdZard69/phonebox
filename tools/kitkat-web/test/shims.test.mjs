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
