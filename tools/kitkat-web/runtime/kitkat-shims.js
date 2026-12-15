// Chromium 30/33 (Android 4.4 KitKat) DOM shims, API 19 /agent proxy URL rewriting, and grid layout helper.
(function (root) {
  'use strict';

  var doc = root.document;
  if (!doc) return;

  // 1. CSS.supports stub (Chromium 28+ has CSS.supports, but guard defensively)
  if (!root.CSS) root.CSS = {};
  if (typeof root.CSS.supports !== 'function') {
    root.CSS.supports = function () { return false; };
  }

  // 2. NodeList.prototype.forEach (Chromium 51)
  if (root.NodeList && !root.NodeList.prototype.forEach) {
    root.NodeList.prototype.forEach = Array.prototype.forEach;
  }

  // 3. Element.prototype.matches / closest (Chromium 34 / 41)
  var ep = root.Element && root.Element.prototype;
  if (ep && !ep.matches) {
    ep.matches = ep.webkitMatchesSelector || ep.msMatchesSelector || function () { return false; };
  }
  if (ep && !ep.closest) {
    ep.closest = function (selector) {
      var cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
      return null;
    };
  }

  // 4. ChildNode / ParentNode helpers: append, prepend, remove, replaceWith, replaceChildren (Chromium 54-86)
  function toFragment(nodes) {
    var frag = doc.createDocumentFragment();
    for (var i = 0; i < nodes.length; i++) {
      var item = nodes[i];
      if (item === null || item === undefined) continue;
      frag.appendChild(typeof item === 'object' && item.nodeType ? item : doc.createTextNode(String(item)));
    }
    return frag;
  }

  var parentCtors = [root.Element, root.Document, root.DocumentFragment];
  for (var p = 0; p < parentCtors.length; p++) {
    var proto = parentCtors[p] && parentCtors[p].prototype;
    if (!proto) continue;
    if (typeof proto.append !== 'function') {
      proto.append = function () { this.appendChild(toFragment(arguments)); };
    }
    if (typeof proto.prepend !== 'function') {
      proto.prepend = function () { this.insertBefore(toFragment(arguments), this.firstChild || null); };
    }
    if (typeof proto.replaceChildren !== 'function') {
      proto.replaceChildren = function () {
        while (this.firstChild) this.removeChild(this.firstChild);
        if (arguments.length) this.append.apply(this, arguments);
      };
    }
  }

  if (ep && typeof ep.remove !== 'function') {
    ep.remove = function () { if (this.parentNode) this.parentNode.removeChild(this); };
  }
  if (ep && typeof ep.replaceWith !== 'function') {
    ep.replaceWith = function () {
      if (!this.parentNode) return;
      this.parentNode.replaceChild(toFragment(arguments), this);
    };
  }
  if (ep && typeof ep.toggleAttribute !== 'function') {
    ep.toggleAttribute = function (name, force) {
      var has = this.hasAttribute(name);
      var on = force === undefined ? !has : Boolean(force);
      if (on) { if (!has) this.setAttribute(name, ''); }
      else { if (has) this.removeAttribute(name); }
      return on;
    };
  }

  // 5. DOMTokenList.prototype.toggle(token, force) & multi-arg add/remove (Chromium 24-40 quirks)
  var dtl = root.DOMTokenList && root.DOMTokenList.prototype;
  if (dtl) {
    var origAdd = dtl.add;
    dtl.add = function () {
      for (var i = 0; i < arguments.length; i++) origAdd.call(this, arguments[i]);
    };
    var origRemove = dtl.remove;
    dtl.remove = function () {
      for (var i = 0; i < arguments.length; i++) origRemove.call(this, arguments[i]);
    };
    var origToggle = dtl.toggle;
    dtl.toggle = function (token, force) {
      if (force === undefined) return origToggle.call(this, token);
      if (force) { origAdd.call(this, token); return true; }
      origRemove.call(this, token);
      return false;
    };
  }

  // 6. CustomEvent constructor (Chromium 30 needs polyfill if CustomEvent is non-constructible)
  try {
    new root.CustomEvent('pb-test');
  } catch (_) {
    var CustomEvt = function (event, params) {
      params = params || { bubbles: false, cancelable: false, detail: undefined };
      var evt = doc.createEvent('CustomEvent');
      evt.initCustomEvent(event, !!params.bubbles, !!params.cancelable, params.detail);
      return evt;
    };
    CustomEvt.prototype = root.Event && root.Event.prototype;
    root.CustomEvent = CustomEvt;
  }

  // 7. addEventListener { once, passive } options normalization for older WebViews
  var et = root.EventTarget && root.EventTarget.prototype;
  var passiveSupported = false;
  try {
    var opts = Object.defineProperty({}, 'passive', { get: function () { passiveSupported = true; } });
    root.addEventListener('pb-passive-test', null, opts);
    root.removeEventListener('pb-passive-test', null, opts);
  } catch (_) {}
  if (!passiveSupported && et && et.addEventListener) {
    var rawAdd = et.addEventListener;
    var rawRem = et.removeEventListener;
    et.addEventListener = function (type, listener, options) {
      if (options && typeof options === 'object') {
        var capture = !!options.capture;
        if (options.once && typeof listener === 'function') {
          var target = this;
          var wrapped = function (e) {
            rawRem.call(target, type, wrapped, capture);
            return listener.call(this, e);
          };
          return rawAdd.call(this, type, wrapped, capture);
        }
        return rawAdd.call(this, type, listener, capture);
      }
      return rawAdd.call(this, type, listener, options);
    };
    et.removeEventListener = function (type, listener, options) {
      return rawRem.call(this, type, listener, options && typeof options === 'object' ? !!options.capture : options);
    };
  }

  // 8. API 19 loopback proxy URL rewriter for fetch() and <img src="/agent/...">
  root.__pbAgentUrl = function (url) {
    var s = String(url || '');
    var origin = root.__phoneboxAgentOrigin;
    if (origin && s.indexOf('/agent/') === 0) return origin + s;
    return s;
  };

  if (root.HTMLImageElement && root.HTMLImageElement.prototype) {
    var imgProto = root.HTMLImageElement.prototype;
    var desc = Object.getOwnPropertyDescriptor(imgProto, 'src');
    if (desc && desc.set && desc.configurable) {
      Object.defineProperty(imgProto, 'src', {
        get: desc.get,
        set: function (v) { return desc.set.call(this, root.__pbAgentUrl(v)); },
        enumerable: desc.enumerable,
        configurable: true,
      });
    }
    var rawSetAttr = imgProto.setAttribute;
    imgProto.setAttribute = function (name, value) {
      if (String(name).toLowerCase() === 'src') value = root.__pbAgentUrl(value);
      return rawSetAttr.call(this, name, value);
    };
  }

  root.__pbInstallFetchProxy = function () {
    if (typeof root.fetch !== 'function' || root.fetch.__pbWrapped) return;
    var origFetch = root.fetch;
    var wrappedFetch = function (input, init) {
      if (typeof input === 'string') {
        input = root.__pbAgentUrl(input);
      } else if (input && typeof input.url === 'string' && input.url.indexOf('/agent/') === 0 && typeof root.Request === 'function') {
        input = new root.Request(root.__pbAgentUrl(input.url), input);
      }
      return origFetch.call(this, input, init);
    };
    wrappedFetch.__pbWrapped = true;
    root.fetch = wrappedFetch;
  };

  // 9. CSS Grid fallback helper for Chromium 30/33 (places grid children via absolute % coordinates)
  root.__pbPlaceGridCell = function (el, x, y, w, h, cols, rows) {
    if (root.CSS && root.CSS.supports && root.CSS.supports('display', 'grid')) return false;
    el.style.position = 'absolute';
    el.style.left = (x * 100 / cols) + '%';
    el.style.top = (y * 100 / rows) + '%';
    el.style.width = (w * 100 / cols) + '%';
    el.style.height = (h * 100 / rows) + '%';
    return true;
  };
})(window);
