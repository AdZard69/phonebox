(function () {
  'use strict';

  var PACK = window.PhoneBoxLocaleData || {};
  var LANGUAGES = Object.freeze(PACK.languages || [{ code: 'en', name: 'English', nativeName: 'English', locale: 'en-GB' }]);
  var BY_CODE = {};
  var BY_CODE_LOWER = {};
  for (var li = 0; li < LANGUAGES.length; li++) {
    var langObj = LANGUAGES[li];
    BY_CODE[langObj.code] = langObj;
    BY_CODE_LOWER[langObj.code.toLowerCase()] = langObj.code;
  }

  var STRINGS = {};
  var CATALOG = {};
  var PANEL = {};
  var loaded = {};
  if (PACK.locales) {
    var initKeys = Object.keys(PACK.locales);
    for (var ik = 0; ik < initKeys.length; ik++) {
      var code = initKeys[ik];
      var entry = PACK.locales[code] || {};
      STRINGS[code] = entry.strings || {};
      CATALOG[code] = entry.catalog || {};
      PANEL[code] = entry.panel || {};
      loaded[code] = true;
    }
  }
  if (!STRINGS.en) STRINGS.en = {};
  if (!CATALOG.en) CATALOG.en = {};
  if (!PANEL.en) PANEL.en = {};
  loaded.en = true;

  delete window.PhoneBoxLocaleData;

  function ensureLocale(code) {
    if (!code || loaded[code]) return;
    loaded[code] = true;
    if (typeof XMLHttpRequest !== 'function') return;
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', 'locales/' + encodeURIComponent(code) + '.json', false);
      xhr.send();
      if ((xhr.status === 200 || xhr.status === 0) && xhr.responseText) {
        var parsed = JSON.parse(xhr.responseText);
        if (parsed && typeof parsed === 'object') {
          STRINGS[code] = parsed.strings || {};
          CATALOG[code] = parsed.catalog || {};
          PANEL[code] = parsed.panel || {};
        }
      }
    } catch (_) {}
  }

  var pref = 'auto';
  var active = 'en';
  var OVERRIDES = {};
  var OVERRIDE_MAX = 1500;
  var PLACEHOLDER = /\{\w+\}/g;
  var TAG = /<\/?[A-Za-z][^<>]*>/;

  try {
    var saved = localStorage.getItem('pb-lang');
    if (saved) pref = saved;
  } catch (_) {}

  function resolveLang(p) {
    if (typeof p === 'string') {
      var explicit = BY_CODE_LOWER[p.toLowerCase()];
      if (explicit) return explicit;
    }
    var navs = typeof navigator !== 'undefined' && Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en'];
    var nativeLangs = Array.isArray(window.__phoneboxLanguages) ? window.__phoneboxLanguages : [];
    var all = nativeLangs.concat(navs);
    for (var i = 0; i < all.length; i++) {
      var raw = all[i];
      if (!raw) continue;
      var lower = String(raw).toLowerCase().replace(/_/g, '-');
      var exact = BY_CODE_LOWER[lower];
      if (exact) return exact;
      if (/^zh-(?:hant|tw|hk|mo)(?:-|$)/.test(lower)) return 'zh-Hant';
      var base = lower.split('-')[0];
      if (base === 'in') return 'id';
      var match = BY_CODE_LOWER[base];
      if (match) return match;
    }
    return 'en';
  }

  function applyLanguageAttributes() {
    if (typeof document === 'undefined' || !document.documentElement) return;
    var info = BY_CODE[active] || BY_CODE.en || {};
    document.documentElement.lang = active === 'zh' ? 'zh-Hans' : active;
    document.documentElement.dir = info.dir || 'ltr';
  }

  function setLang(nextPref) {
    pref = (typeof nextPref === 'string' && BY_CODE_LOWER[nextPref.toLowerCase()]) || 'auto';
    var prev = active;
    active = resolveLang(pref);
    ensureLocale(active);
    try { localStorage.setItem('pb-lang', pref); } catch (_) {}
    applyLanguageAttributes();
    return active !== prev;
  }

  function getLang() { return active; }
  function getPref() { return pref; }
  function getLocale() { return (BY_CODE[active] || BY_CODE.en || { locale: 'en-GB' }).locale; }

  function englishOf(key) {
    if (typeof key !== 'string') return undefined;
    if (key.indexOf('tc:') === 0 || key.indexOf('tp:') === 0) return key.length > 3 ? key.slice(3) : undefined;
    return Object.prototype.hasOwnProperty.call(STRINGS.en, key) ? STRINGS.en[key] : undefined;
  }

  function countPlaceholders(s) {
    var counts = Object.create(null);
    var m = s.match(PLACEHOLDER);
    if (!m) return counts;
    for (var i = 0; i < m.length; i++) {
      counts[m[i]] = (counts[m[i]] || 0) + 1;
    }
    return counts;
  }

  function opensMarkup(s) {
    return /<(?:[A-Za-z/!?]|$)/.test(s);
  }

  function braces(s) {
    var m = s.match(/[{}]/g);
    return m ? m.length : 0;
  }

  function overrideProblem(english, text) {
    if (typeof english !== 'string' || typeof text !== 'string') return { kind: 'empty', tokens: [] };
    if (TAG.test(english)) return { kind: 'html', tokens: [] };
    if (!text) return { kind: 'empty', tokens: [] };
    if (text.length > OVERRIDE_MAX) return { kind: 'long', tokens: [], max: OVERRIDE_MAX };
    var want = countPlaceholders(english);
    var have = countPlaceholders(text);
    var lost = [];
    var wk = Object.keys(want);
    for (var wi = 0; wi < wk.length; wi++) {
      var p = wk[wi];
      if ((have[p] || 0) < want[p]) lost.push(p);
    }
    if (lost.length) return { kind: 'keep', tokens: lost };
    var extra = [];
    var hk = Object.keys(have);
    for (var hi = 0; hi < hk.length; hi++) {
      var hp = hk[hi];
      if ((want[hp] || 0) < have[hp]) extra.push(hp);
    }
    if (extra.length) return { kind: 'remove', tokens: extra };
    var rest = text.replace(PLACEHOLDER, '');
    if (opensMarkup(rest)) return { kind: 'markup', tokens: [] };
    if (braces(rest) > braces(english.replace(PLACEHOLDER, ''))) return { kind: 'unclosed', tokens: [] };
    return null;
  }

  function setOverrides(all) {
    var before = JSON.stringify(OVERRIDES[active] || {});
    var next = {};
    var src = all && typeof all === 'object' ? all : {};
    var langs = Object.keys(src);
    for (var i = 0; i < langs.length; i++) {
      var lang = langs[i];
      if (lang === 'en' || !BY_CODE[lang]) continue;
      var map = src[lang];
      if (!map || typeof map !== 'object') continue;
      var kept = {};
      var hasKept = false;
      var keys = Object.keys(map);
      for (var j = 0; j < keys.length; j++) {
        var key = keys[j];
        var val = map[key];
        var text = typeof val === 'string' ? val : (val && typeof val.text === 'string' ? val.text : undefined);
        var english = englishOf(key);
        if (english !== undefined && text !== undefined && !overrideProblem(english, text)) {
          kept[key] = text;
          hasKept = true;
        }
      }
      if (hasKept) next[lang] = kept;
    }
    OVERRIDES = next;
    return JSON.stringify(OVERRIDES[active] || {}) !== before;
  }

  function overrideOf(key) {
    var map = OVERRIDES[active];
    return map && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
  }

  function t(key, vars) { return translate(key, vars, true); }

  function translate(key, vars, own) {
    var dict = STRINGS[active] || STRINGS.en;
    var s = own ? overrideOf(key) : undefined;
    if (s === undefined) s = dict[key];
    if (s === undefined) s = STRINGS.en[key];
    if (s === undefined) return key;
    if (vars) {
      var isRtl = (BY_CODE[active] || {}).dir === 'rtl';
      var keys = Object.keys(vars);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = vars[k];
        var text = v == null ? '' : String(v);
        var val = text && isRtl ? '\u2068' + text + '\u2069' : text;
        s = s.split('{' + k + '}').join(val);
      }
    }
    return s;
  }

  function tc(text) {
    if (!text) return text;
    var own = overrideOf('tc:' + text);
    if (own !== undefined) return own;
    var dict = CATALOG[active];
    if (!dict || !Object.prototype.hasOwnProperty.call(dict, text)) return text;
    return dict[text];
  }

  function tp(text) {
    if (!text) return text;
    var own = overrideOf('tp:' + text);
    if (own !== undefined) return own;
    var dict = PANEL[active];
    if (!dict || !Object.prototype.hasOwnProperty.call(dict, text)) return text;
    return dict[text];
  }

  function applyDom(root) {
    if (!root) root = document;
    if (!root || !root.querySelectorAll) return;
    var els, i, el, k, html;
    els = root.querySelectorAll('[data-i18n]');
    for (i = 0; i < els.length; i++) { el = els[i]; el.textContent = t(el.getAttribute('data-i18n')); }
    els = root.querySelectorAll('[data-i18n-html]');
    for (i = 0; i < els.length; i++) {
      el = els[i];
      k = el.getAttribute('data-i18n-html');
      html = translate(k, undefined, false);
      if (html !== k) el.innerHTML = html;
    }
    els = root.querySelectorAll('[data-i18n-placeholder]');
    for (i = 0; i < els.length; i++) { el = els[i]; el.placeholder = t(el.getAttribute('data-i18n-placeholder')); }
    els = root.querySelectorAll('[data-i18n-title]');
    for (i = 0; i < els.length; i++) { el = els[i]; el.title = t(el.getAttribute('data-i18n-title')); }
    els = root.querySelectorAll('[data-i18n-aria]');
    for (i = 0; i < els.length; i++) { el = els[i]; el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria'))); }
  }

  function populateSelect(sel, includeAuto) {
    if (!sel) return;
    if (includeAuto === undefined) includeAuto = true;
    var prev = sel.value;
    while (sel.firstChild) sel.removeChild(sel.firstChild);
    if (includeAuto) {
      var optAuto = document.createElement('option');
      optAuto.value = 'auto';
      optAuto.textContent = t('lang.auto');
      sel.appendChild(optAuto);
    }
    for (var i = 0; i < LANGUAGES.length; i++) {
      var lang = LANGUAGES[i];
      var opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = lang.nativeName;
      opt.lang = lang.code === 'zh' ? 'zh-Hans' : lang.code;
      opt.dir = lang.dir || 'ltr';
      sel.appendChild(opt);
    }
    if (prev && sel.options) {
      for (var j = 0; j < sel.options.length; j++) {
        if (sel.options[j].value === prev) { sel.value = prev; break; }
      }
    }
  }

  active = resolveLang(pref);
  ensureLocale(active);
  applyLanguageAttributes();

  window.PhoneBoxI18n = Object.freeze({
    LANGUAGES: LANGUAGES,
    STRINGS: STRINGS,
    CATALOG: CATALOG,
    PANEL: PANEL,
    resolveLang: resolveLang,
    setLang: setLang,
    getLang: getLang,
    getPref: getPref,
    getLocale: getLocale,
    t: t,
    tc: tc,
    tp: tp,
    applyDom: applyDom,
    populateSelect: populateSelect,
    setOverrides: setOverrides,
    overrideProblem: overrideProblem,
    englishOf: englishOf,
    deriveStrings: function () {},
    keepActiveOnly: function () {},
  });
})();
