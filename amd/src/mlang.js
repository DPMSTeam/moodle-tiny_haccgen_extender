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
 * Multi-language tag helpers ({mlang xx}...{mlang}, as read by filter_multilang2).
 *
 * @module tiny_haccgen_extender/mlang
 * @copyright 2026, Dynamic Pixel
 * @license http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * Moodle language pack codes for the languages offered by the translate dialog.
 *
 * The code must match the language pack code of the site (current_language()),
 * otherwise the filter hides the text. The user can change it in the dialog.
 */
export const LANGUAGE_CODES = {
  'English': 'en',
  'Albanian': 'sq',
  'Arabic': 'ar',
  'Bosnian': 'bs',
  'Bulgarian': 'bg',
  'Chinese': 'zh_cn',
  'Croatian': 'hr',
  'Czech': 'cs',
  'French': 'fr',
  'German': 'de',
  'Greek': 'el',
  'Hausa': 'ha',
  'Hindi': 'hi',
  'Hungarian': 'hu',
  'Igbo': 'ig',
  'Italian': 'it',
  'Kannada': 'kn',
  'Kurdish': 'ku',
  'Latin': 'la',
  'Nigerian Pidgin': 'pcm',
  'Pashto': 'ps',
  'Persian': 'fa',
  'Polish': 'pl',
  'Romanian': 'ro',
  'Russian': 'ru',
  'Serbian': 'sr',
  'Slovak': 'sk',
  'Spanish': 'es',
  'Tamil': 'ta',
  'Telugu': 'te',
  'Turkish': 'tr',
  'Ukrainian': 'uk',
  'Yorùbá': 'yo',
};

/**
 * @param {string} language Language name as shown in the translate dialog.
 * @returns {string} Language pack code, or '' when unknown.
 */
export const languageCodeFor = (language) => LANGUAGE_CODES[String(language || '')] || '';

/**
 * Clean a user-entered code. Accepts one code or a comma list ("en", "zh_cn", "de,de_du", "other").
 *
 * @param {string} code
 * @returns {string} Normalised code, or '' when it is not valid.
 */
export const normaliseMlangCode = (code) => {
  const c = String(code || '').toLowerCase().replace(/\s+/g, '');
  return /^[a-z0-9_-]+(,[a-z0-9_-]+)*$/.test(c) ? c : '';
};

// Blocks whose own text is wrapped. A block that contains another of these is skipped,
// so every tag pair opens and closes inside the same element.
const LEAF_BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, pre, dt, dd, figcaption';

/**
 * Wrap each text block of an HTML fragment in {mlang code}...{mlang}.
 *
 * Tagging block by block (instead of around the whole fragment) keeps the markup valid
 * and lets a "replace selection" inside a paragraph still produce a closed pair.
 *
 * @param {string} html HTML fragment.
 * @param {string} code Language code (already normalised).
 * @returns {string}
 */
export const wrapHtmlWithMlang = (html, code) => {
  const fragment = String(html || '');
  if (!fragment.trim() || !code) {
    return fragment;
  }
  const open = `{mlang ${code}}`;
  const close = '{mlang}';

  const tpl = document.createElement('template');
  tpl.innerHTML = fragment;
  const leaves = Array.from(tpl.content.querySelectorAll(LEAF_BLOCKS))
    .filter((el) => !el.querySelector(LEAF_BLOCKS) && el.textContent.trim() !== '');

  if (!leaves.length) {
    return open + fragment + close;
  }
  leaves.forEach((el) => {
    el.insertBefore(document.createTextNode(open), el.firstChild);
    el.appendChild(document.createTextNode(close));
  });
  return tpl.innerHTML;
};

/**
 * Inline version of an HTML fragment: paragraphs become lines joined by <br>.
 *
 * @param {string} html HTML fragment.
 * @returns {string}
 */
export const toInlineHtml = (html) => {
  const fragment = String(html || '').trim();
  if (!fragment) {
    return '';
  }
  const tpl = document.createElement('template');
  tpl.innerHTML = fragment;
  const nodes = Array.from(tpl.content.childNodes).filter((n) => n.nodeType !== 3 || n.textContent.trim() !== '');
  if (nodes.length && nodes.every((n) => n.nodeType === 1 && n.tagName === 'P')) {
    return nodes.map((n) => n.innerHTML).join('<br>');
  }
  return fragment;
};

/**
 * Put a translation where a "replace selection" marker is, without nesting {mlang} blocks.
 *
 * Language blocks cannot be nested: in {mlang en}..{mlang fr}..{mlang}..{mlang} the first {mlang}
 * closes the English block and the language switch breaks. So:
 * - inside an existing {mlang xx} block, the selected text stays and the translation is added
 *   as its own block right after that block;
 * - in untagged text, the selected text stays as the default version ({mlang other}) and the
 *   translation follows it, so both languages can still be shown.
 *
 * @param {string} html Editor content with the marker in place of the selection.
 * @param {string} marker The marker text.
 * @param {string} originalHtml The selected content (inline HTML).
 * @param {string} translatedHtml The translation (inline HTML).
 * @param {string} code Language code of the translation.
 * @returns {string|null} The new content, or null when the marker is not found.
 */
export const placeTranslationAtMarker = (html, marker, originalHtml, translatedHtml, code) => {
  const content = String(html || '');
  const at = content.indexOf(marker);
  if (at < 0) {
    return null;
  }
  const before = content.slice(0, at);
  const after = content.slice(at + marker.length);
  const original = String(originalHtml || '');
  const block = `{mlang ${code}}${translatedHtml}{mlang}`;

  // The last tag before the marker decides: {mlang xx} opens a block, {mlang} closes it.
  let insideBlock = false;
  const tags = /\{\s*mlang(\s+[a-z0-9_-]+(?:\s*,\s*[a-z0-9_-]+)*)?\s*\}/gi;
  let match;
  while ((match = tags.exec(before)) !== null) {
    insideBlock = Boolean(match[1]);
  }
  if (insideBlock) {
    const close = /\{\s*mlang\s*\}/i.exec(after);
    if (close) {
      const end = close.index + close[0].length;
      return before + original + after.slice(0, end) + block + after.slice(end);
    }
  }
  const keep = original.replace(/<br\s*\/?>|&nbsp;|\s/gi, '') !== '' ? `{mlang other}${original}{mlang}` : '';
  return before + keep + block + after;
};

