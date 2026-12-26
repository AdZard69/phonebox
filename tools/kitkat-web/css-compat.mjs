import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';

/**
 * Converts 8-digit (#RRGGBBAA) and 4-digit (#RGBA) hex colors (Chrome 62+) to rgba().
 */
export function convertHexAlphaToRgba(value) {
  return value
    .replace(/#([0-9a-fA-F]{8})\b/g, (_, hex) => {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = +(parseInt(hex.slice(6, 8), 16) / 255).toFixed(3);
      return `rgba(${r},${g},${b},${a})`;
    })
    .replace(/#([0-9a-fA-F]{4})\b/g, (_, hex) => {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = +(parseInt(hex[3] + hex[3], 16) / 255).toFixed(3);
      return `rgba(${r},${g},${b},${a})`;
    });
}

/**
 * Extracts CSS custom properties from :root (and optional html/body defaults).
 */
export function collectRootVars(css) {
  const vars = Object.create(null);
  const root = postcss.parse(css);
  root.walkRules((rule) => {
    if (!/(^|,)\s*(:root|html|body)\s*(,|$)/.test(rule.selector)) return;
    rule.walkDecls((decl) => {
      if (decl.prop.startsWith('--')) {
        vars[decl.prop] = decl.value.trim();
      }
    });
  });
  return vars;
}

/**
 * Recursively resolves var(--name, fallback) in CSS property values.
 */
export function resolveCssVars(value, vars, depth = 0) {
  if (!value.includes('var(') || depth > 8) return value;
  let out = '';
  let i = 0;
  while (i < value.length) {
    const idx = value.indexOf('var(', i);
    if (idx < 0) {
      out += value.slice(i);
      break;
    }
    out += value.slice(i, idx);
    let paren = 1;
    let j = idx + 4;
    let comma = -1;
    while (j < value.length && paren > 0) {
      const ch = value[j];
      if (ch === '(') paren++;
      else if (ch === ')') paren--;
      else if (ch === ',' && paren === 1 && comma < 0) comma = j;
      j++;
    }
    if (paren !== 0) {
      out += value.slice(idx);
      break;
    }
    const inner = value.slice(idx + 4, j - 1);
    const name = (comma >= 0 ? value.slice(idx + 4, comma) : inner).trim();
    const fallback = comma >= 0 ? value.slice(comma + 1, j - 1).trim() : null;
    let replacement = vars[name];
    if (replacement == null && fallback != null) replacement = fallback;
    if (replacement == null) {
      if (name === '--tile-fill' || name === '--widget-font-scale' || name === '--wp-zoom' || name === '--pb-zoom') replacement = '1';
      else if (name === '--accent' || name === '--k' || name === '--q' || name === '--qc') replacement = '#2dd4bf';
      else if (name === '--wp-blur' || name === '--pb-blur') replacement = '0px';
      else if (name === '--wp-dim' || name === '--pb-dim') replacement = '0.45';
      else if (name === '--wp-crop' || name === '--pb-crop') replacement = '50% 50%';
      else if (name === '--widget-radius') replacement = '14px';
      else if (name === '--widget-padding') replacement = '12px';
      else if (name === '--widget-font') replacement = 'Roboto, "Segoe UI", sans-serif';
      else replacement = 'inherit';
    }
    out += resolveCssVars(replacement, vars, depth + 1);
    i = j;
  }
  return out;
}

function splitTopLevel(str, sep) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === sep && depth === 0) {
      parts.push(str.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(str.slice(start));
  return parts;
}

/**
 * Rewrites selectors using :is(...) or multi-selector :not(a, b) for Chromium 30 compatibility.
 */
export function downlevelSelector(selector) {
  const topList = splitTopLevel(selector, ',').map((s) => s.trim()).filter(Boolean);
  if (topList.length > 1) {
    return topList.map(downlevelSelector).join(', ');
  }

  let out = selector.replace(/:not\(([^()]+)\)/g, (full, inner) => {
    const parts = inner.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length <= 1) return full;
    return parts.map((p) => `:not(${p})`).join('');
  });

  const idx = out.indexOf(':is(');
  if (idx >= 0) {
    let depth = 1;
    let j = idx + 4;
    while (j < out.length && depth > 0) {
      if (out[j] === '(') depth++;
      else if (out[j] === ')') depth--;
      j++;
    }
    if (depth === 0) {
      const inner = out.slice(idx + 4, j - 1);
      const parts = splitTopLevel(inner, ',').map((s) => s.trim()).filter(Boolean);
      const before = out.slice(0, idx);
      const after = out.slice(j);
      return parts.map((p) => downlevelSelector(before + p + after)).join(', ');
    }
  }
  return out;
}

const WEBKIT_PROPS = new Set([
  'transform',
  'transform-origin',
  'filter',
  'backdrop-filter',
  'user-select',
  'flex',
  'flex-direction',
  'flex-wrap',
  'align-items',
  'justify-content',
]);

/**
 * Resolves env(...), clamp(a, b, c), max(a, b), and min(a, b) into Chromium 30 static values.
 */
export function resolveMathFunctions(value) {
  let out = value.replace(/env\(\s*[^,)]+(?:,\s*([^)]+))?\s*\)/gi, (_, fb) => (fb ? fb.trim() : '0px'));
  const fnRe = /\b(clamp|max|min)\(/i;
  let guard = 0;
  while (fnRe.test(out) && guard++ < 24) {
    const m = fnRe.exec(out);
    const fn = m[1].toLowerCase();
    const open = m.index + m[0].length - 1;
    let depth = 1;
    let j = open + 1;
    while (j < out.length && depth > 0) {
      if (out[j] === '(') depth++;
      else if (out[j] === ')') depth--;
      j++;
    }
    if (depth !== 0) break;
    const inner = out.slice(open + 1, j - 1);
    const parts = splitTopLevel(inner, ',').map((s) => s.trim());
    const a = parts[0] || '0px';
    const b = parts[parts.length - 1] || a;
    let rep = a;
    if (fn === 'clamp' && parts.length >= 3) {
      const ma = /^(-?\d*\.?\d+)px$/i.exec(a);
      const mb = /^(-?\d*\.?\d+)px$/i.exec(b);
      if (ma && mb) rep = `${Math.round((parseFloat(ma[1]) + parseFloat(mb[1])) / 2 * 10) / 10}px`;
    } else if (!/px$/i.test(a) && /px$/i.test(b)) {
      rep = b;
    }
    out = out.slice(0, m.index) + rep + out.slice(j);
  }
  return out;
}

export function transformCssForKitkat(css, rootVars) {
  const localVars = Object.assign(Object.create(null), rootVars, collectRootVars(css));
  const root = postcss.parse(css);

  root.walkAtRules('supports', (atRule) => {
    if (/cq(?:min|max|w|h|i|b)\b/i.test(atRule.params)) {
      if (/^\s*not\b/i.test(atRule.params) && atRule.nodes?.length) {
        atRule.replaceWith(atRule.nodes);
      } else {
        atRule.remove();
      }
    }
  });

  root.walkRules((rule) => {
    if (rule.selector.includes(':is(') || rule.selector.includes(':not(')) {
      rule.selector = downlevelSelector(rule.selector);
    }

    const toInsertBefore = [];
    const seenProps = new Set();
    let hasFlex = false;
    let isGrid = false;
    let isCol = false;
    let isWrap = false;
    let gapVal = null;

    rule.walkDecls((decl) => {
      if (decl.prop.startsWith('--')) {
        let varVal = resolveMathFunctions(resolveCssVars(decl.value, localVars));
        varVal = varVal.replace(/color-mix\(\s*in\s+srgb\s*,\s*#([0-9a-fA-F]{6})\s+(\d*\.?\d+)%\s*,\s*transparent\s*\)/gi, (_, hex, pct) => {
          const r = parseInt(hex.slice(0, 2), 16);
          const g = parseInt(hex.slice(2, 4), 16);
          const b = parseInt(hex.slice(4, 6), 16);
          const a = +(parseFloat(pct) / 100).toFixed(3);
          return `rgba(${r},${g},${b},${a})`;
        });
        decl.value = varVal;
        return;
      }

      const propKey = decl.prop.toLowerCase();
      let val = resolveCssVars(decl.value, localVars);
      const hasCqUnit = /cq(?:min|max|w|h|i|b)\b/i.test(val);
      if (decl.prop !== 'border-radius' && hasCqUnit && seenProps.has(propKey)) {
        decl.remove();
        return;
      }
      val = convertHexAlphaToRgba(val);
      val = resolveMathFunctions(val);

      if (decl.prop === 'border-radius' && /cqmin|cqw|cqh/i.test(val)) {
        val = '14px';
      } else if (/cqmin|cqw|cqh|cqi|cqb|cqmax/i.test(val)) {
        val = val.replace(/-?\d*\.?\d+cq(?:min|max|w|h|i|b)/gi, '14px');
      } else if (val.includes('color-mix(')) {
        if (decl.prop === 'background' || decl.prop === 'background-color') val = 'rgba(255,255,255,0.08)';
        else if (decl.prop === 'border-color') val = 'rgba(255,255,255,0.2)';
        else if (decl.prop === 'color') val = localVars['--text'] || '#eef2f6';
        else val = 'none';
      }

      seenProps.add(propKey);

      if (decl.prop === 'display') {
        const d = val.trim();
        if (d === 'flex') {
          hasFlex = true;
          toInsertBefore.push({ anchor: decl, prop: 'display', value: '-webkit-flex' });
        } else if (d === 'inline-flex') {
          hasFlex = true;
          toInsertBefore.push({ anchor: decl, prop: 'display', value: '-webkit-inline-flex' });
        } else if (d === 'grid') {
          isGrid = true;
        }
      }
      if (decl.prop === 'flex-direction' && val.trim().startsWith('column')) isCol = true;
      if (decl.prop === 'flex-wrap' && val.trim() === 'wrap') isWrap = true;
      if (decl.prop === 'gap') gapVal = val.trim();
      if (decl.prop === 'margin-inline-start') {
        toInsertBefore.push({ anchor: decl, prop: 'margin-left', value: val });
      }
      if (WEBKIT_PROPS.has(decl.prop)) {
        toInsertBefore.push({ anchor: decl, prop: `-webkit-${decl.prop}`, value: val });
      }
      decl.value = val;
    });

    for (const item of toInsertBefore) {
      item.anchor.cloneBefore({ prop: item.prop, value: item.value });
    }

    // Chromium 30 ignores `gap` on flex containers; emit `> * + *` margin fallback
    if (hasFlex && !isGrid && !isWrap && gapVal && !/^0(px)?$/.test(gapVal)) {
      const parts = gapVal.split(/\s+/);
      const rowGap = parts[0];
      const colGap = parts[1] || parts[0];
      const gapProp = isCol ? 'margin-top' : 'margin-left';
      const gapPx = isCol ? rowGap : colGap;
      if (gapPx && !/var\(|calc\(/i.test(gapPx)) {
        const childSelector = splitTopLevel(rule.selector, ',')
          .map((s) => `${s.trim()} > * + *`)
          .join(', ');
        const gapRule = postcss.rule({ selector: childSelector });
        gapRule.append({ prop: gapProp, value: gapPx });
        rule.parent.insertAfter(rule, gapRule);
      }
    }
  });

  return root.toString();
}

export function buildKitkatCss(wwwSrcDir, outDir, runtimeDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const styleRaw = fs.readFileSync(path.join(wwwSrcDir, 'style.css'), 'utf8');
  const rootVars = collectRootVars(styleRaw);

  for (const name of fs.readdirSync(wwwSrcDir)) {
    if (!name.endsWith('.css')) continue;
    const raw = fs.readFileSync(path.join(wwwSrcDir, name), 'utf8');
    const transformed = transformCssForKitkat(raw, rootVars);
    fs.writeFileSync(path.join(outDir, name), transformed, 'utf8');
  }

  const numpadCss = path.join(wwwSrcDir, 'widgets', 'numpad', 'widget.css');
  if (fs.existsSync(numpadCss)) {
    const numpadOut = path.join(outDir, 'widgets', 'numpad');
    fs.mkdirSync(numpadOut, { recursive: true });
    fs.writeFileSync(
      path.join(numpadOut, 'widget.css'),
      transformCssForKitkat(fs.readFileSync(numpadCss, 'utf8'), rootVars),
      'utf8',
    );
  }

  fs.copyFileSync(path.join(runtimeDir, 'kitkat-grid.css'), path.join(outDir, 'kitkat-grid.css'));
}
