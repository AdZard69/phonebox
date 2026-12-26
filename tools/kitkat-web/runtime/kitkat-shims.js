// Chromium 30/33 (Android 4.4 KitKat) DOM shims, API 19 /agent proxy URL rewriting, and grid layout helper.
(function (root) {
  'use strict';

  var doc = root.document;
  if (!doc) return;

  // 1. CSS.supports stub + pb-no-grid marker class for CSS Grid fallback rules
  if (!root.CSS) root.CSS = {};
  if (typeof root.CSS.supports !== 'function') {
    root.CSS.supports = function () { return false; };
  }
  if (!root.CSS.supports('display', 'grid') && doc.documentElement && doc.documentElement.classList) {
    doc.documentElement.classList.add('pb-no-grid');
  }

  // 2. NodeList.prototype.forEach (Chromium 51)
  if (root.NodeList && !root.NodeList.prototype.forEach) {
    root.NodeList.prototype.forEach = Array.prototype.forEach;
  }

  // 3. Node.prototype.isConnected (Chromium 51)
  if (root.Node && root.Node.prototype && !('isConnected' in root.Node.prototype)) {
    Object.defineProperty(root.Node.prototype, 'isConnected', {
      get: function () { return !!(doc.contains && doc.contains(this)); },
      configurable: true,
    });
  }

  // 4. Element.prototype.matches / closest (Chromium 34 / 41)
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

  // 5. ChildNode / ParentNode helpers: append, prepend, remove, replaceWith, replaceChildren (Chromium 54-86)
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

  // 6. Element.prototype.scrollTo / scrollBy (Chromium 61)
  if (ep && typeof ep.scrollTo !== 'function') {
    ep.scrollTo = function (xOrOpts, y) {
      if (xOrOpts && typeof xOrOpts === 'object') {
        if (typeof xOrOpts.left === 'number') this.scrollLeft = xOrOpts.left;
        if (typeof xOrOpts.top === 'number') this.scrollTop = xOrOpts.top;
      } else {
        if (typeof xOrOpts === 'number') this.scrollLeft = xOrOpts;
        if (typeof y === 'number') this.scrollTop = y;
      }
    };
  }
  if (ep && typeof ep.scrollBy !== 'function') {
    ep.scrollBy = function (xOrOpts, y) {
      if (xOrOpts && typeof xOrOpts === 'object') {
        if (typeof xOrOpts.left === 'number') this.scrollLeft += xOrOpts.left;
        if (typeof xOrOpts.top === 'number') this.scrollTop += xOrOpts.top;
      } else {
        if (typeof xOrOpts === 'number') this.scrollLeft += xOrOpts;
        if (typeof y === 'number') this.scrollTop += y;
      }
    };
  }

  // 7. DOMTokenList.prototype.toggle(token, force) & multi-arg add/remove (Chromium 24-40 quirks)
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

  // 7b. SVGElement.prototype.classList (Chrome 46) & SVGElement.prototype.dataset (Chrome 55)
  var svgProto = root.SVGElement && root.SVGElement.prototype;
  if (svgProto && !('classList' in svgProto)) {
    Object.defineProperty(svgProto, 'classList', {
      get: function () {
        var el = this;
        var getList = function () {
          var raw = el.getAttribute ? (el.getAttribute('class') || '') : '';
          return raw ? raw.trim().split(/\s+/) : [];
        };
        var setList = function (arr) {
          if (el.setAttribute) el.setAttribute('class', arr.join(' '));
        };
        return {
          contains: function (c) { return getList().indexOf(c) >= 0; },
          add: function () {
            var arr = getList();
            for (var i = 0; i < arguments.length; i++) {
              if (arr.indexOf(arguments[i]) < 0) arr.push(arguments[i]);
            }
            setList(arr);
          },
          remove: function () {
            var arr = getList();
            for (var i = 0; i < arguments.length; i++) {
              var idx = arr.indexOf(arguments[i]);
              if (idx >= 0) arr.splice(idx, 1);
            }
            setList(arr);
          },
          toggle: function (c, force) {
            var has = this.contains(c);
            var on = force === undefined ? !has : !!force;
            if (on) { if (!has) this.add(c); }
            else { if (has) this.remove(c); }
            return on;
          },
        };
      },
      configurable: true,
    });
  }
  if (svgProto && !('dataset' in svgProto)) {
    Object.defineProperty(svgProto, 'dataset', {
      get: function () {
        var el = this;
        var ds = {};
        Object.defineProperty(ds, 'icon', {
          get: function () { return el.getAttribute ? (el.getAttribute('data-icon') || undefined) : undefined; },
          set: function (v) { if (el.setAttribute) el.setAttribute('data-icon', String(v)); },
          enumerable: true,
        });
        return ds;
      },
      configurable: true,
    });
  }

  // 8. CustomEvent constructor (Chromium 30)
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

  // 9. addEventListener { once, passive } options normalization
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

  // 10. performance.now, String.prototype.normalize, and ES5 RegExp flag guard
  if (!root.performance) root.performance = {};
  if (typeof root.performance.now !== 'function') {
    var perfStart = Date.now();
    root.performance.now = function () { return Date.now() - perfStart; };
  }
  if (root.String && root.String.prototype && typeof root.String.prototype.normalize !== 'function') {
    root.String.prototype.normalize = function () { return String(this); };
  }
  var needsRegExpFlagShim = false;
  try { new root.RegExp('', 'u'); } catch (_) { needsRegExpFlagShim = true; }
  if (needsRegExpFlagShim) {
    var NativeRegExp = root.RegExp;
    var SafeRegExp = function RegExp(pattern, flags) {
      if (typeof flags === 'string') flags = flags.replace(/[uysdv]/g, '');
      if (this instanceof SafeRegExp) return new NativeRegExp(pattern, flags);
      return NativeRegExp(pattern, flags);
    };
    SafeRegExp.prototype = NativeRegExp.prototype;
    SafeRegExp.prototype.constructor = SafeRegExp;
    root.RegExp = SafeRegExp;
  }

  // 11. AbortController / AbortSignal (Chromium 66)
  if (typeof root.AbortController !== 'function') {
    root.AbortController = function () {
      var listeners = [];
      var signal = {
        aborted: false,
        onabort: null,
        addEventListener: function (type, fn) {
          if (type === 'abort' && typeof fn === 'function') listeners.push(fn);
        },
        removeEventListener: function (type, fn) {
          if (type !== 'abort') return;
          listeners = listeners.filter(function (f) { return f !== fn; });
        },
      };
      this.signal = signal;
      this.abort = function () {
        if (signal.aborted) return;
        signal.aborted = true;
        var evt = { type: 'abort', target: signal };
        if (typeof signal.onabort === 'function') signal.onabort(evt);
        for (var i = 0; i < listeners.length; i++) listeners[i].call(signal, evt);
      };
    };
  }

  // 12. ResizeObserver fallback (Chromium 64) — triggers on window resize while observed
  if (typeof root.ResizeObserver !== 'function') {
    root.ResizeObserver = function (cb) {
      var targets = [];
      var timer = null;
      var notify = function () {
        if (!targets.length) return;
        var entries = [];
        for (var i = 0; i < targets.length; i++) {
          var t = targets[i];
          var r = t.getBoundingClientRect ? t.getBoundingClientRect() : { width: 0, height: 0 };
          entries.push({ target: t, contentRect: r });
        }
        cb(entries, self);
      };
      var onResize = function () {
        clearTimeout(timer);
        timer = setTimeout(notify, 60);
      };
      var self = this;
      this.observe = function (el) {
        if (targets.indexOf(el) < 0) targets.push(el);
        if (targets.length === 1 && root.addEventListener) root.addEventListener('resize', onResize);
        setTimeout(notify, 0);
      };
      this.unobserve = function (el) {
        var idx = targets.indexOf(el);
        if (idx >= 0) targets.splice(idx, 1);
        if (!targets.length && root.removeEventListener) root.removeEventListener('resize', onResize);
      };
      this.disconnect = function () {
        targets = [];
        clearTimeout(timer);
        if (root.removeEventListener) root.removeEventListener('resize', onResize);
      };
    };
  }

  // 12b. MutationObserver fallback (Chromium 26 unprefixed; WebKitMutationObserver on older WebViews)
  if (typeof root.MutationObserver !== 'function') {
    root.MutationObserver = root.WebKitMutationObserver || function () {
      this.observe = function () {};
      this.disconnect = function () {};
      this.takeRecords = function () { return []; };
    };
  }

  // 13. API 19 loopback proxy URL rewriter for fetch() and <img src="/agent/...">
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

  // 14. URL constructor polyfill (Chromium 32 added new URL; Chromium 30 only has createObjectURL)
  var urlNeedsPolyfill = false;
  try {
    if (typeof root.URL !== 'function') urlNeedsPolyfill = true;
    else new root.URL('http://a/');
  } catch (_) {
    urlNeedsPolyfill = true;
  }
  if (urlNeedsPolyfill && doc.createElement) {
    var NativeURL = root.URL || root.webkitURL;
    var URLPoly = function (url, base) {
      var a = doc.createElement('a');
      if (base) {
        var b = doc.createElement('a');
        b.href = String(base);
        var rel = String(url || '');
        if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) a.href = rel;
        else if (rel.indexOf('//') === 0) a.href = b.protocol + rel;
        else if (rel.indexOf('/') === 0) a.href = b.protocol + '//' + b.host + rel;
        else a.href = b.href.replace(/[^/]*$/, '') + rel;
      } else {
        a.href = String(url || '');
      }
      this.href = a.href;
      this.protocol = a.protocol || '';
      this.host = a.host || '';
      this.hostname = a.hostname || '';
      this.port = a.port || '';
      this.pathname = a.pathname || '/';
      this.search = a.search || '';
      this.hash = a.hash || '';
      this.origin = this.protocol && this.host ? (this.protocol + '//' + this.host) : '';
    };
    if (NativeURL) {
      if (typeof NativeURL.createObjectURL === 'function') URLPoly.createObjectURL = NativeURL.createObjectURL.bind(NativeURL);
      if (typeof NativeURL.revokeObjectURL === 'function') URLPoly.revokeObjectURL = NativeURL.revokeObjectURL.bind(NativeURL);
    }
    root.URL = URLPoly;
  }

  // 15. Single-page swipe / scroll fallback when CSS Grid or scroll-snap-type is unsupported (Chromium 30/33)
  var supportsGrid = !!(root.CSS && root.CSS.supports && root.CSS.supports('display', 'grid'));
  if (!supportsGrid) {
    root.__pbSinglePage = true;
    root.__pbFastMs = 1000;
  }
  if (!root.__pbSinglePage && !root.CSS.supports('scroll-snap-type', 'x mandatory') && root.addEventListener) {
    root.addEventListener('DOMContentLoaded', function () {
      var pager = doc.getElementById('pager');
      if (!pager || !pager.addEventListener) return;
      var snapTimer = 0;
      var touching = false;
      var snap = function () {
        if (touching) return;
        var w = pager.clientWidth || root.innerWidth || 0;
        if (w <= 0) return;
        var target = Math.round(pager.scrollLeft / w) * w;
        if (Math.abs(pager.scrollLeft - target) > 2) pager.scrollLeft = target;
      };
      pager.addEventListener('touchstart', function () { touching = true; clearTimeout(snapTimer); });
      pager.addEventListener('touchend', function () { touching = false; clearTimeout(snapTimer); snapTimer = setTimeout(snap, 120); });
      pager.addEventListener('touchcancel', function () { touching = false; clearTimeout(snapTimer); snapTimer = setTimeout(snap, 120); });
      pager.addEventListener('scroll', function () {
        if (touching) return;
        clearTimeout(snapTimer);
        snapTimer = setTimeout(snap, 140);
      });
    });
  }

  // 15b. Touch -> PointerEvent bridge for Chromium 30-54 (Pointer Events shipped in Chrome 55)
  if (typeof root.PointerEvent !== 'function' && doc.createEvent && doc.addEventListener) {
    if (ep) {
      if (typeof ep.setPointerCapture !== 'function') ep.setPointerCapture = function () {};
      if (typeof ep.releasePointerCapture !== 'function') ep.releasePointerCapture = function () {};
      if (typeof ep.hasPointerCapture !== 'function') ep.hasPointerCapture = function () { return false; };
      var ptrProps = ['onpointerdown', 'onpointermove', 'onpointerup', 'onpointercancel'];
      for (var pp = 0; pp < ptrProps.length; pp++) {
        (function (prop) {
          if (prop in ep) return;
          var evName = prop.slice(2);
          var getStore = function (el) {
            if (!el.__pbPtr) el.__pbPtr = {};
            return el.__pbPtr;
          };
          Object.defineProperty(ep, prop, {
            get: function () { return getStore(this)[prop] || null; },
            set: function (fn) {
              var s = getStore(this);
              if (s[prop]) this.removeEventListener(evName, s[prop]);
              s[prop] = typeof fn === 'function' ? fn : null;
              if (s[prop]) this.addEventListener(evName, s[prop]);
            },
            configurable: true,
          });
        })(ptrProps[pp]);
      }
    }
    var touchTargets = {};
    var emitPointer = function (type, touch, isPrimary, buttons, targetOverride) {
      var target = targetOverride || (touch && touch.target) || doc.body;
      if (!target || typeof target.dispatchEvent !== 'function') return;
      var evt;
      try {
        evt = doc.createEvent('Event');
        evt.initEvent(type, true, true);
      } catch (_) {
        return;
      }
      evt.pointerId = touch && typeof touch.identifier === 'number' ? touch.identifier : 1;
      evt.pointerType = 'touch';
      evt.isPrimary = !!isPrimary;
      evt.clientX = touch ? touch.clientX : 0;
      evt.clientY = touch ? touch.clientY : 0;
      evt.pageX = touch ? touch.pageX : 0;
      evt.pageY = touch ? touch.pageY : 0;
      evt.screenX = touch ? touch.screenX : 0;
      evt.screenY = touch ? touch.screenY : 0;
      evt.button = type === 'pointerup' || type === 'pointercancel' ? -1 : 0;
      evt.buttons = buttons;
      target.dispatchEvent(evt);
    };
    doc.addEventListener('touchstart', function (e) {
      var list = e.changedTouches || [];
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        var id = t.identifier != null ? t.identifier : 1;
        touchTargets[id] = t.target;
        emitPointer('pointerdown', t, !e.touches || e.touches.length <= 1 || i === 0, 1);
      }
    }, true);
    doc.addEventListener('touchmove', function (e) {
      var list = e.changedTouches || [];
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        var id = t.identifier != null ? t.identifier : 1;
        emitPointer('pointermove', t, i === 0, 1, touchTargets[id] || t.target);
      }
    }, true);
    doc.addEventListener('touchend', function (e) {
      var list = e.changedTouches || [];
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        var id = t.identifier != null ? t.identifier : 1;
        var tgt = touchTargets[id] || t.target;
        delete touchTargets[id];
        emitPointer('pointerup', t, i === 0, 0, tgt);
      }
    }, true);
    doc.addEventListener('touchcancel', function (e) {
      var list = e.changedTouches || [];
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        var id = t.identifier != null ? t.identifier : 1;
        var tgt = touchTargets[id] || t.target;
        delete touchTargets[id];
        emitPointer('pointercancel', t, i === 0, 0, tgt);
      }
    }, true);
  }

  // 16b. CSSStyleDeclaration custom-property (--var) fallback for Chromium 30-48
  var cssVarDefaults = {
    '--bg': '#06080b',
    '--card-rgb': '255, 255, 255',
    '--card-alpha': '.045',
    '--card': 'rgba(255, 255, 255, .045)',
    '--card-hi': 'rgba(255, 255, 255, 0.075)',
    '--line': 'rgba(255, 255, 255, 0.08)',
    '--text': '#eef2f6',
    '--muted': '#8a94a3',
    '--dim': '#5b6472',
    '--cpu': '#2dd4bf',
    '--gpu': '#84cc16',
    '--ram': '#a78bfa',
    '--swap': '#f472b6',
    '--net': '#f59e0b',
    '--up': '#60a5fa',
    '--ok': '#22c55e',
    '--err': '#ef4444',
    '--warn': '#f59e0b',
    '--info': '#60a5fa',
    '--ping': '#38bdf8',
    '--gputemp': '#f97316',
    '--hotspot': '#ef4444',
    '--gpupower': '#facc15',
    '--gpuclock': '#a78bfa',
    '--cputemp': '#fb7185',
    '--cpupower': '#a3e635',
    '--ambient': '45, 212, 191',
    '--accent': '#2dd4bf',
    '--pad-l': '14px',
    '--pad-r': '14px',
  };
  var cssProto = root.CSSStyleDeclaration && root.CSSStyleDeclaration.prototype;
  if (cssProto && typeof cssProto.getPropertyValue === 'function') {
    var rawGetProp = cssProto.getPropertyValue;
    var rawSetProp = cssProto.setProperty;
    var rawRemoveProp = cssProto.removeProperty;
    if (typeof rawSetProp === 'function') {
      cssProto.setProperty = function (prop, value, priority) {
        if (typeof prop === 'string' && prop.indexOf('--') === 0) {
          if (!this.__pbVars) this.__pbVars = {};
          this.__pbVars[prop] = String(value == null ? '' : value);
        }
        return rawSetProp.call(this, prop, value, priority);
      };
    }
    if (typeof rawRemoveProp === 'function') {
      cssProto.removeProperty = function (prop) {
        var prev = typeof prop === 'string' && this.__pbVars ? this.__pbVars[prop] : undefined;
        if (typeof prop === 'string' && prop.indexOf('--') === 0 && this.__pbVars) delete this.__pbVars[prop];
        var res = rawRemoveProp.call(this, prop);
        return typeof res === 'string' && res ? res : (prev || '');
      };
    }
    cssProto.getPropertyValue = function (prop) {
      var res = rawGetProp.call(this, prop);
      if (typeof prop === 'string' && prop.indexOf('--') === 0) {
        if (typeof res === 'string' && res.trim()) return res;
        if (this.__pbVars && this.__pbVars[prop] != null) return this.__pbVars[prop];
        if (Object.prototype.hasOwnProperty.call(cssVarDefaults, prop)) return cssVarDefaults[prop];
        return '';
      }
      return res == null ? '' : res;
    };
  }

  // 16. CSS Grid fallback helper for Chromium 30/33 (places grid children via absolute % coordinates)
  root.__pbPlaceGridCell = function (el, x, y, w, h, cols, rows, insetPx) {
    if (root.CSS && root.CSS.supports && root.CSS.supports('display', 'grid')) return false;
    var leftPct = (x * 100 / cols) + '%';
    var topPct = (y * 100 / rows) + '%';
    var widthPct = (w * 100 / cols) + '%';
    var heightPct = (h * 100 / rows) + '%';
    el.style.position = 'absolute';
    if (insetPx && insetPx > 0) {
      el.style.left = 'calc(' + leftPct + ' + ' + insetPx + 'px)';
      el.style.top = 'calc(' + topPct + ' + ' + insetPx + 'px)';
      el.style.width = 'calc(' + widthPct + ' - ' + (insetPx * 2) + 'px)';
      el.style.height = 'calc(' + heightPct + ' - ' + (insetPx * 2) + 'px)';
    } else {
      el.style.left = leftPct;
      el.style.top = topPct;
      el.style.width = widthPct;
      el.style.height = heightPct;
    }
    if (el.setAttribute && (w <= 4 || h <= 2) && w < cols) {
      el.setAttribute('data-compact', '1');
    }
    return true;
  };

  // Uniform row-major cell layout helper shared by Shortcuts and Processes widgets on Chromium 30/33
  root.__pbPlaceUniformGrid = function (container, cols, rows, insetPx) {
    if (!container || !container.children) return false;
    if (root.CSS && root.CSS.supports && root.CSS.supports('display', 'grid')) return false;
    var kids = container.children;
    for (var i = 0; i < kids.length; i++) {
      root.__pbPlaceGridCell(kids[i], i % cols, Math.floor(i / cols), 1, 1, cols, rows, insetPx);
    }
    return true;
  };

  // Valid rgba() converter for Canvas gradients/fills on Chromium 30 (rejects 8-digit #RRGGBBAA hex)
  root.__pbColorAlpha = function (hex, alpha) {
    var s = String(hex || '').replace('#', '').trim();
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (s.length < 6) return 'rgba(45,212,191,' + alpha + ')';
    var r = parseInt(s.slice(0, 2), 16);
    var g = parseInt(s.slice(2, 4), 16);
    var b = parseInt(s.slice(4, 6), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return 'rgba(45,212,191,' + alpha + ')';
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  };

  // 16c. Intl.DateTimeFormat formatToParts & hour12 fallback for Chromium 30-56 (World Clocks)
  if (root.Intl && typeof root.Intl.DateTimeFormat === 'function' &&
      root.Intl.DateTimeFormat.prototype && !root.Intl.DateTimeFormat.prototype.formatToParts) {
    var NativeDTF = root.Intl.DateTimeFormat;
    var PatchedDTF = function DateTimeFormat(locales, options) {
      var opts = options;
      if (opts && typeof opts === 'object' && 'hourCycle' in opts) {
        opts = Object.assign ? Object.assign({}, opts) : JSON.parse(JSON.stringify(opts));
        if (opts.hourCycle === 'h23' || opts.hourCycle === 'h24') opts.hour12 = false;
        delete opts.hourCycle;
      }
      if (this instanceof PatchedDTF) return new NativeDTF(locales, opts);
      return NativeDTF(locales, opts);
    };
    PatchedDTF.prototype = NativeDTF.prototype;
    PatchedDTF.supportedLocalesOf = NativeDTF.supportedLocalesOf;
    NativeDTF.prototype.formatToParts = function (date) {
      var str = String(this.format(date == null ? new Date() : date) || '');
      var m = /(\d{1,2})\D(\d{1,2})\D(\d{4})\D+(\d{1,2}):(\d{2})/.exec(str);
      if (m) {
        return [
          { type: 'day', value: m[1] },
          { type: 'month', value: m[2] },
          { type: 'year', value: m[3] },
          { type: 'hour', value: m[4] },
          { type: 'minute', value: m[5] },
        ];
      }
      var tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(str.trim());
      if (tm) {
        return [
          { type: 'hour', value: tm[1] },
          { type: 'minute', value: tm[2] },
          { type: 'second', value: tm[3] || '0' },
        ];
      }
      return [];
    };
    root.Intl.DateTimeFormat = PatchedDTF;
  }

  // Direct inline card/label accent tinting where Chromium 30 lacks CSS custom property resolution
  root.__pbTintCard = function (box, labelEl, hex) {
    if (!box || !hex) return;
    if (labelEl) labelEl.style.color = hex;
    box.style.borderColor = root.__pbColorAlpha(hex, 0.40);
    box.style.background = root.__pbColorAlpha(hex, 0.06);
  };

  // Responsive Media layout & aspect-ratio fit for Chromium 30 (which lacks object-fit and container units)
  root.__pbFitMediaLayout = function (box, img) {
    if (!box || !box.classList) return;
    if (root.CSS && root.CSS.supports && root.CSS.supports('height', '1cqh')) return;
    var hasArt = !!(img && img.classList && img.classList.contains('on'));
    box.classList.toggle('pb-no-art', !hasArt);
    var bw = box.clientWidth || 0;
    var bh = box.clientHeight || 0;
    if (!bw || !bh) return;
    var stack = bh >= 240;
    box.classList.toggle('pb-media-col', stack);
    box.classList.toggle('pb-media-lg', stack && bw >= 500 && bh >= 400);
    var wrap = box.querySelector && box.querySelector('.art-wrap');
    if (!wrap) return;
    if (!hasArt) {
      var idleSize = stack ? 64 : Math.max(48, Math.min(68, bh - 92));
      wrap.style.width = idleSize + 'px';
      wrap.style.height = idleSize + 'px';
      return;
    }
    var nw = img && img.naturalWidth > 0 ? img.naturalWidth : 16;
    var nh = img && img.naturalHeight > 0 ? img.naturalHeight : 9;
    var maxW, maxH;
    if (!stack) {
      maxW = maxH = Math.max(56, Math.min(108, bh - 92));
    } else if (bw >= 500 && bh >= 400) {
      maxW = Math.min(480, bw - 56);
      maxH = Math.min(258, bh - 230);
    } else {
      maxW = Math.min(360, bw - 36);
      maxH = Math.min(144, bh - 208);
    }
    var ratio = nw / nh;
    var w = maxW;
    var h = Math.round(w / ratio);
    if (h > maxH) {
      h = maxH;
      w = Math.round(h * ratio);
    }
    wrap.style.width = Math.max(64, w) + 'px';
    wrap.style.height = Math.max(64, h) + 'px';
  };

  // Dynamic <input type="range"> fill track for Chromium 30 (replaces CSS var(--p) inside ::-webkit-slider-runnable-track)
  root.__pbSyncRangeFill = function (inputEl, pctVal) {
    if (!inputEl || !inputEl.style) return;
    if (root.CSS && root.CSS.supports && root.CSS.supports('color', 'var(--test)')) return;
    var n = parseFloat(pctVal);
    var p = isNaN(n) ? 50 : Math.max(0, Math.min(100, n));
    var doc = inputEl.ownerDocument || root.document;
    var isWhite = doc && doc.body && doc.body.dataset && doc.body.dataset.theme === 'white';
    var fg = isWhite ? '#0f172a' : '#eef2f6';
    var bg = isWhite ? 'rgba(15,23,42,0.18)' : 'rgba(255,255,255,0.16)';
    var parent = inputEl.parentNode;
    if (parent && parent.classList && parent.classList.contains('vol-slide')) {
      var track = parent.querySelector && parent.querySelector('.pb-rtrack');
      if (!track && doc && doc.createElement) {
        track = doc.createElement('span');
        track.className = 'pb-rtrack';
        var fill = doc.createElement('i');
        track.appendChild(fill);
        parent.insertBefore(track, inputEl);
      }
      if (track) {
        track.style.background = bg;
        if (track.firstChild) {
          track.firstChild.style.background = fg;
          track.firstChild.style.width = p + '%';
        }
        return;
      }
    }
    inputEl.style.backgroundImage = '-webkit-linear-gradient(left, ' + fg + ' ' + p + '%, ' + bg + ' ' + p + '%)';
    inputEl.style.backgroundRepeat = 'no-repeat';
    inputEl.style.backgroundPosition = 'center';
    inputEl.style.backgroundSize = '100% 4px';
  };

  // Full-screen Split-Flap Flip Clock helper for Chromium 30/33 (Flip Clock UI, bold tiles, minute/hour flip only)
  root.__pbMountFlipClock = function (box) {
    if (!box || box.__pbFlipMounted) return;
    var doc = box.ownerDocument || root.document;
    if (!doc || !doc.createElement) return;
    box.__pbFlipMounted = true;
    box.classList.add('pb-flip-mode');

    var wrap = doc.createElement('div');
    wrap.className = 'pb-flip-wrap';

    var makeCard = function (kind) {
      var card = doc.createElement('div');
      card.className = 'pb-flip-card pb-flip-' + kind;

      var mkHalf = function (cls) {
        var el = doc.createElement('div');
        el.className = cls;
        var span = doc.createElement('span');
        span.className = 'pb-flip-num';
        span.textContent = '--';
        el.appendChild(span);
        return el;
      };

      var top = mkHalf('pb-flip-half top');
      var bot = mkHalf('pb-flip-half bot');
      var leafTop = mkHalf('pb-flip-leaf pb-flip-top');
      var leafBot = mkHalf('pb-flip-leaf pb-flip-bot');
      var hinge = doc.createElement('div');
      hinge.className = 'pb-flip-hinge';

      card.appendChild(top);
      card.appendChild(bot);
      card.appendChild(leafTop);
      card.appendChild(leafBot);
      card.appendChild(hinge);

      var apEl = null;
      if (kind === 'hh') {
        apEl = doc.createElement('div');
        apEl.className = 'pb-flip-ap';
        card.appendChild(apEl);
      }

      card.__parts = {
        top: top.firstChild,
        bot: bot.firstChild,
        leafTop: leafTop.firstChild,
        leafBot: leafBot.firstChild,
        ap: apEl,
      };
      card.__val = null;
      card.__timer = 0;
      return card;
    };

    var hhCard = makeCard('hh');
    var mmCard = makeCard('mm');
    wrap.appendChild(hhCard);
    wrap.appendChild(mmCard);
    box.appendChild(wrap);
    box.__pbFlipCards = { wrap: wrap, hh: hhCard, mm: mmCard, w: 0, h: 0 };
  };

  root.__pbUpdateFlipClock = function (box, hhText, mmText, apText) {
    if (!box || !box.__pbFlipCards) return;
    var state = box.__pbFlipCards;
    var bw = box.clientWidth || root.innerWidth || 1260;
    var bh = box.clientHeight || root.innerHeight || 740;
    if (bw !== state.w || bh !== state.h) {
      state.w = bw;
      state.h = bh;
      var cardW = Math.min(570, Math.max(180, Math.floor((bw - 56) / 2)));
      var cardH = Math.min(560, Math.max(180, Math.floor(bh * 0.84)));
      var fontPx = Math.round(Math.min(cardH * 0.74, cardW * 0.70));
      var cards = [state.hh, state.mm];
      for (var c = 0; c < cards.length; c++) {
        var card = cards[c];
        card.style.width = cardW + 'px';
        card.style.height = cardH + 'px';
        var nums = card.querySelectorAll('.pb-flip-num');
        for (var i = 0; i < nums.length; i++) {
          nums[i].style.fontSize = fontPx + 'px';
          nums[i].style.lineHeight = cardH + 'px';
        }
      }
      state.mm.style.marginLeft = Math.max(18, Math.round(bw * 0.022)) + 'px';
    }

    var flipCard = function (card, nextVal) {
      var val = String(nextVal == null ? '--' : nextVal);
      if (card.__val === val) return;
      var parts = card.__parts;
      if (card.__val === null || val === '--') {
        card.__val = val;
        parts.top.textContent = val;
        parts.bot.textContent = val;
        parts.leafTop.textContent = val;
        parts.leafBot.textContent = val;
        card.classList.remove('pb-flipping');
        return;
      }
      var prevVal = card.__val;
      card.__val = val;
      if (card.__timer) clearTimeout(card.__timer);
      card.classList.remove('pb-flipping');
      parts.top.textContent = val;
      parts.bot.textContent = prevVal;
      parts.leafTop.textContent = prevVal;
      parts.leafBot.textContent = val;
      void card.offsetWidth;
      card.classList.add('pb-flipping');
      card.__timer = setTimeout(function () {
        card.__timer = 0;
        parts.bot.textContent = val;
        parts.leafTop.textContent = val;
        card.classList.remove('pb-flipping');
      }, 500);
    };

    flipCard(state.hh, hhText);
    flipCard(state.mm, mmText);
    if (state.hh.__parts.ap) {
      var ap = String(apText || '').trim();
      state.hh.__parts.ap.textContent = ap;
      state.hh.__parts.ap.style.display = ap ? 'block' : 'none';
    }
  };
})(window);
