// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

/**
 * Turn the <style> block of a generated interactive element into inline styles.
 *
 * The AI returns its colours as a <style> block inside the element. TinyMCE removes <style>
 * from the content the next time it saves or reloads it, so the element lost its colours
 * "after some time"; and while the block was there its rules also restyled other elements of
 * the same kind on the page. Inline styles survive the editor, belong to that element only,
 * and work the same on course pages, in the preview and in SCORM.
 *
 * @module tiny_haccgen_extender/steps/inlineStyles
 * @copyright 2026, Dynamic Pixel
 * @license http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

// States that change while the learner uses the element (hover, open, checked...) and
// pseudo-elements cannot be written on an element, so rules that need them are skipped.
const DYNAMIC = /::|:(hover|focus|focus-within|focus-visible|active|visited|link|checked|target|before|after|marker|placeholder|selection|disabled|enabled)\b|\[open\]/i;
// Selectors for the whole page: their properties (often colour variables) go on the element.
const PAGE_ROOT = /^\s*(:root|html|body)\s*$/i;

/**
 * Rough CSS specificity [ids, classes/attributes/pseudo-classes, elements].
 *
 * @param {string} selector One selector (no commas).
 * @returns {number}
 */
const specificity = (selector) => {
  const s = selector.replace(/"[^"]*"|'[^']*'/g, '');
  const ids = (s.match(/#[\w-]+/g) || []).length;
  const classes = (s.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) || []).length;
  const elements = (s.replace(/#[\w-]+|\.[\w-]+|\[[^\]]*\]|::?[\w-]+(\([^)]*\))?/g, ' ')
    .match(/[a-z][\w-]*/gi) || []).length;
  return ids * 10000 + classes * 100 + elements;
};

/**
 * Split a selector list on top-level commas.
 *
 * @param {string} text
 * @returns {string[]}
 */
const splitSelectors = (text) => {
  const out = [];
  let depth = 0;
  let current = '';
  for (const ch of String(text || '')) {
    if (ch === '(' || ch === '[') {
      depth++;
    } else if (ch === ')' || ch === ']') {
      depth--;
    }
    if (ch === ',' && depth === 0) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) {
    out.push(current.trim());
  }
  return out;
};

/**
 * Move <style> rules onto the matching elements as inline styles and remove the <style> blocks.
 *
 * Inline styles already in the HTML win over the rules, as they do in a browser. Rules that
 * only apply on hover, when open, when checked and the like are left out.
 *
 * @param {string} html Interactive element HTML.
 * @returns {string}
 */
export const inlineInteractiveStyles = (html) => {
  const source = String(html || '');
  if (!/<style[\s>]/i.test(source) || typeof CSSStyleSheet === 'undefined') {
    return source;
  }
  const tpl = document.createElement('template');
  tpl.innerHTML = source;
  const root = tpl.content;
  const styleEls = [...root.querySelectorAll('style')];
  const css = styleEls.map((el) => el.textContent || '').join('\n');
  styleEls.forEach((el) => el.remove());

  const sheet = new CSSStyleSheet();
  try {
    sheet.replaceSync(css);
  } catch (e) {
    return tpl.innerHTML;
  }

  const topLevel = [...root.children];
  const original = new Map([...root.querySelectorAll('*')].map((el) => [el, el.getAttribute('style') || '']));
  const matches = [];
  let order = 0;

  [...sheet.cssRules].forEach((rule) => {
    if (!rule.selectorText || !rule.style) {
      return; // @media, @keyframes and the like.
    }
    splitSelectors(rule.selectorText).forEach((selector) => {
      if (!selector || DYNAMIC.test(selector)) {
        return;
      }
      let targets = [];
      if (PAGE_ROOT.test(selector)) {
        targets = topLevel;
      } else {
        try {
          targets = [...root.querySelectorAll(selector)];
        } catch (e) {
          targets = [];
        }
      }
      const spec = specificity(selector);
      targets.forEach((el) => matches.push({ el, spec, order: order++, style: rule.style }));
    });
  });

  matches.sort((a, b) => (a.spec - b.spec) || (a.order - b.order));
  // Copy each rule's declarations as written (cssText), not property by property: a shorthand
  // that uses a variable, like "background: var(--soft)", has no per-property values to copy.
  const chunks = new Map();
  matches.forEach(({ el, style }) => {
    const text = String(style.cssText || '').trim();
    if (text) {
      chunks.set(el, (chunks.get(el) || []).concat(text));
    }
  });
  // Inline styles that were already in the HTML come last, so they keep winning.
  chunks.forEach((list, el) => {
    const inline = original.get(el) || '';
    el.setAttribute('style', list.concat(inline ? [inline] : [])
      .map((part) => part.replace(/;\s*$/, ''))
      .join('; ') + ';');
  });
  return tpl.innerHTML;
};
