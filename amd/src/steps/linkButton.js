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
 * "Link button" interactive element: a button that opens a HACC Gen subtopic, a course activity
 * or a web address.
 *
 * It is built in the browser from the form; no AI request is made.
 *
 * @module tiny_haccgen_extender/steps/linkButton
 * @copyright 2026, Dynamic Pixel
 * @license http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import { get_string as getString } from 'core/str';
import { alert as moodleAlert } from 'core/notification';
import { getContextId } from 'editor_tiny/options';
import { fetchCourseActivities } from '../repository';
import { component } from '../common';
import { escapeHtml } from './resultDialog/utils';
import { insertInteractiveHtml, replaceInteractiveNode } from './resultDialog/editorInsert';

export const LINK_BUTTON_TYPE = 'linkbutton';
const CUSTOM = 'custom';
const PREVIEW_ID = 'dp-ai-linkbtn-preview';
// Placeholder for a link to a HACC Gen subtopic. HACC Gen replaces it with the subtopic's page
// address when it creates the course, and with a jump to its slide in a SCORM package.
const SUBTOPIC_HREF = '#haccgen-subtopic=';
const DEFAULT_COLOR = '#0f6cbf';

/**
 * Normalise a colour from the colour picker to #rrggbb.
 *
 * @param {string} value #rgb, #rrggbb or rgb(r, g, b).
 * @returns {string} #rrggbb, or '' when it is not a colour.
 */
const normaliseColor = (value) => {
  const v = String(value || '').trim().toLowerCase();
  let m = v.match(/^#([0-9a-f]{6})$/);
  if (m) {
    return `#${m[1]}`;
  }
  m = v.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/);
  if (m) {
    return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  }
  m = v.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
  if (m) {
    return '#' + m.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('');
  }
  return '';
};

/**
 * White or dark text, whichever is easier to read on the button colour (WCAG contrast).
 *
 * @param {string} hex #rrggbb
 * @returns {string}
 */
const textColorOn = (hex) => {
  const channel = (i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  const dark = '#111827';
  const darkLum = 0.0137;
  const contrastWhite = 1.05 / (lum + 0.05);
  const contrastDark = (lum + 0.05) / (darkLum + 0.05);
  return contrastWhite >= contrastDark ? '#ffffff' : dark;
};

/**
 * The button's look, written on the link itself so it is the same in the editor, on course
 * pages, in the HACC Gen preview and in SCORM, whatever style sheets are loaded there.
 *
 * @param {string} style filled|outline
 * @param {string} color #rrggbb
 * @returns {string}
 */
const buttonInlineStyle = (style, color) => {
  const base = 'display:inline-block;padding:10px 22px;border:2px solid ' + color + ';border-radius:999px;' +
    'font-size:16px;font-weight:600;line-height:1.3;text-align:center;text-decoration:none;cursor:pointer;';
  return style === 'outline'
    ? `${base}background-color:#ffffff;color:${color};`
    : `${base}background-color:${color};color:${textColorOn(color)};`;
};

/**
 * Load the editor course's activities. Returns [] outside a course or on any error,
 * so the form still works with a custom link.
 *
 * @param {Object} editor TinyMCE editor.
 * @returns {Promise<Array>}
 */
const loadCourseActivities = async (editor) => {
  try {
    const contextid = Number(getContextId(editor) || 0);
    if (!contextid) {
      return [];
    }
    const resp = await fetchCourseActivities(contextid);
    return Array.isArray(resp && resp.activities) ? resp.activities : [];
  } catch (e) {
    return [];
  }
};

/**
 * Strings used by the link button form.
 *
 * @returns {Promise<Object>}
 */
export const loadLinkButtonStrings = async () => {
  const keys = [
    'linkbutton_text', 'linkbutton_text_default', 'linkbutton_target', 'linkbutton_choose',
    'linkbutton_custom', 'linkbutton_url', 'linkbutton_url_placeholder',
    'linkbutton_style', 'linkbutton_style_filled',
    'linkbutton_style_outline', 'linkbutton_preview', 'linkbutton_hidden', 'linkbutton_no_activities',
    'linkbutton_insert', 'linkbutton_save', 'linkbutton_edit_title', 'linkbutton_prompt_disabled', 'err_linkbutton_text',
    'err_linkbutton_target', 'err_linkbutton_url', 'btn_cancel', 'modal_title',
    'linkbutton_subtopic', 'linkbutton_subtopic_missing', 'linkbutton_color',
  ];
  const values = await Promise.all(keys.map((k) => getString(k, component)));
  return Object.fromEntries(keys.map((k, i) => [k, values[i]]));
};

/**
 * Accept only absolute http(s) addresses, so a button can never run script.
 *
 * @param {string} value
 * @returns {string} The cleaned URL, or ''.
 */
const safeHttpUrl = (value) => {
  const raw = String(value || '').trim();
  if (!raw) {
    return '';
  }
  try {
    const url = new URL(raw);
    return (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : '';
  } catch (e) {
    return '';
  }
};

const subtopicKey = (title) => String(title || '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Subtopics of the course being built, read from the HACC Gen step 4 outline menu on this page.
 * Empty on any other page. Quizzes are left out, and each title is listed once.
 *
 * @returns {Array<{topic: string, title: string}>}
 */
const readHaccgenSubtopics = () => {
  const seen = new Set();
  const out = [];
  document.querySelectorAll('.menu-topic-item').forEach((topicEl) => {
    const topic = String(topicEl.getAttribute('data-topic-title') || '').trim();
    topicEl.querySelectorAll('.menu-subtopic-item[data-subtopic-title]').forEach((subEl) => {
      if (subEl.getAttribute('data-type') === 'quiz') {
        return;
      }
      const title = String(subEl.getAttribute('data-subtopic-title') || '').trim();
      const key = subtopicKey(title);
      if (!title || seen.has(key)) {
        return;
      }
      seen.add(key);
      out.push({ topic, title });
    });
  });
  return out;
};

/**
 * Where a button opens. A custom link is another website, so it opens in a new tab; a
 * subtopic or course activity is part of the same course, so it opens in the same window
 * (in SCORM a subtopic becomes the next slide of the package).
 *
 * @param {string} target Link target value.
 * @returns {string} new|same
 */
const openModeFor = (target) => (target === CUSTOM ? 'new' : 'same');

const subtopicTarget = (title, label) => ({
  value: `sub:${title}`,
  label,
  href: SUBTOPIC_HREF + encodeURIComponent(title),
});

/**
 * Everything a button can link to: the HACC Gen subtopics (on the step 4 page), then the
 * course's activities. Each target is {value, label, href}.
 *
 * @param {Object} editor TinyMCE editor.
 * @param {Object} s Strings from loadLinkButtonStrings().
 * @returns {Promise<Array>}
 */
export const loadLinkTargets = async (editor, s) => {
  const subtopics = readHaccgenSubtopics().map((sub) => subtopicTarget(
    sub.title,
    `${sub.topic ? `${sub.topic} › ` : ''}${s.linkbutton_subtopic}: ${sub.title}`
  ));
  const activities = (await loadCourseActivities(editor)).map((a) => ({
    value: `cm:${a.cmid}`,
    label: `${a.sectionname} › ${a.modtype}: ${a.name}${a.visible ? '' : ` (${s.linkbutton_hidden})`}`,
    href: safeHttpUrl(a.url),
  })).filter((t) => t.href);
  return subtopics.concat(activities);
};

/**
 * Resolve the button text, address and options from the form data.
 *
 * @param {Object} data Dialog data.
 * @param {Array} activities From loadLinkTargets().
 * @returns {Object} {text, href, target, open, style} or {error: stringKey}.
 */
export const resolveLinkButton = (data, activities) => {
  const text = String(data.linktext || '').trim();
  if (!text) {
    return { error: 'err_linkbutton_text' };
  }
  const target = String(data.linktarget || '');
  let href = '';
  if (target === CUSTOM) {
    href = safeHttpUrl(data.customurl);
    if (!href) {
      return { error: 'err_linkbutton_url' };
    }
  } else {
    const found = (activities || []).find((t) => t.value === target);
    href = found ? found.href : '';
    if (!href) {
      return { error: 'err_linkbutton_target' };
    }
  }
  return {
    text,
    href,
    target,
    // A subtopic always opens in place: the next page of the course, or the next slide in SCORM.
    open: openModeFor(target),
    style: data.linkstyle === 'outline' ? 'outline' : 'filled',
    color: normaliseColor(data.linkcolor) || DEFAULT_COLOR,
  };
};

/**
 * Button markup. The wrapper makes it an interactive element, so "Edit element" reopens it;
 * the data attributes keep the form choices for that.
 *
 * @param {Object} btn From resolveLinkButton().
 * @returns {string}
 */
export const buildLinkButtonHtml = (btn) => {
  const newtab = btn.open === 'new' ? ' target="_blank" rel="noopener"' : '';
  const color = normaliseColor(btn.color) || DEFAULT_COLOR;
  return `<div class="dp-ai-interactive dp-ai-interactive--${LINK_BUTTON_TYPE}"` +
    ` data-dp-link-target="${escapeHtml(btn.target)}" data-dp-link-open="${btn.open}"` +
    ` data-dp-link-style="${btn.style}" data-dp-link-color="${color}">` +
    `<p class="dp-ai-linkbtn-row"><a class="dp-ai-linkbtn dp-ai-linkbtn--${btn.style}"` +
    ` href="${escapeHtml(btn.href)}"${newtab} style="${buttonInlineStyle(btn.style, color)}">` +
    `${escapeHtml(btn.text)}</a></p></div>`;
};

/**
 * Read an existing link button back into form data.
 *
 * @param {string} html Outer HTML of the element.
 * @param {Array} activities From loadLinkTargets(); a missing subtopic is added to it.
 * @param {Object} s Strings.
 * @returns {Object|null} Dialog data, or null when the HTML is not a link button.
 */
export const parseLinkButtonHtml = (html, activities, s) => {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  const wrap = tpl.content.querySelector(`.dp-ai-interactive--${LINK_BUTTON_TYPE}`);
  const link = wrap ? wrap.querySelector('a.dp-ai-linkbtn') : null;
  if (!wrap || !link) {
    return null;
  }
  const href = link.getAttribute('href') || '';
  let target = wrap.getAttribute('data-dp-link-target') || '';
  const known = (activities || []).some((t) => t.value === target);
  if (!known && href.startsWith(SUBTOPIC_HREF)) {
    // A subtopic that is not in the outline any more (renamed or removed): keep the link
    // and list it, so saving the button does not lose it.
    let title = '';
    try {
      title = decodeURIComponent(href.slice(SUBTOPIC_HREF.length));
    } catch (e) {
      title = '';
    }
    if (title) {
      const missing = subtopicTarget(title, `${title} (${s.linkbutton_subtopic_missing})`);
      activities.unshift(missing);
      target = missing.value;
    } else {
      target = CUSTOM;
    }
  } else if (!known) {
    // The activity is gone or the button was a custom link: keep the address as a custom link.
    target = CUSTOM;
  }
  return {
    linktext: link.textContent.trim(),
    linktarget: target,
    customurl: target === CUSTOM ? href : '',
    linkstyle: (wrap.getAttribute('data-dp-link-style') === 'outline'
      || link.classList.contains('dp-ai-linkbtn--outline')) ? 'outline' : 'filled',
    linkcolor: normaliseColor(wrap.getAttribute('data-dp-link-color')) || DEFAULT_COLOR,
  };
};

/**
 * Whether an element's HTML is a link button.
 *
 * @param {string} html
 * @returns {boolean}
 */
export const isLinkButtonHtml = (html) =>
  new RegExp(`class\\s*=\\s*["'][^"']*dp-ai-interactive--${LINK_BUTTON_TYPE}`, 'i').test(String(html || ''));

/**
 * Form fields of the link button.
 *
 * @param {Object} s Strings from loadLinkButtonStrings().
 * @param {Array} activities From loadLinkTargets().
 * @returns {Array} TinyMCE dialog components.
 */
export const linkButtonFields = (s, activities) => {
  const targetItems = [{ value: '', text: s.linkbutton_choose }]
    .concat((activities || []).map((t) => ({ value: t.value, text: t.label })))
    .concat([{ value: CUSTOM, text: s.linkbutton_custom }]);

  const fields = [
    { type: 'input', name: 'linktext', label: s.linkbutton_text },
    { type: 'selectbox', name: 'linktarget', label: s.linkbutton_target, items: targetItems },
  ];
  if (!activities || !activities.length) {
    fields.push({ type: 'htmlpanel', html: `<p class="dp-ai-linkbtn-note">${escapeHtml(s.linkbutton_no_activities)}</p>` });
  }
  fields.push(
    { type: 'input', name: 'customurl', label: s.linkbutton_url, placeholder: s.linkbutton_url_placeholder },
    {
      type: 'grid',
      columns: 2,
      items: [
        {
          type: 'selectbox',
          name: 'linkstyle',
          label: s.linkbutton_style,
          items: [
            { value: 'filled', text: s.linkbutton_style_filled },
            { value: 'outline', text: s.linkbutton_style_outline },
          ],
        },
        { type: 'colorinput', name: 'linkcolor', label: s.linkbutton_color },
      ],
    },
    {
      type: 'htmlpanel',
      html: `<div class="dp-ai-linkbtn-preview-label">${escapeHtml(s.linkbutton_preview)}</div>` +
        `<div class="dp-ai-linkbtn-preview" id="${PREVIEW_ID}"></div>`,
    },
  );
  return fields;
};

/**
 * Starting values for a new button.
 *
 * @param {Object} s Strings.
 * @param {string} selectionText Selected editor text, used as the button text.
 * @param {Array} activities
 * @returns {Object}
 */
export const linkButtonInitialData = (s, selectionText, activities) => {
  const selected = String(selectionText || '').replace(/\s+/g, ' ').trim();
  return {
    linktext: selected && selected.length <= 80 ? selected : s.linkbutton_text_default,
    linktarget: activities && activities.length ? '' : CUSTOM,
    customurl: '',
    linkstyle: 'filled',
    linkcolor: DEFAULT_COLOR,
  };
};

const findPreview = () => {
  const dialogs = document.querySelectorAll('.tox-dialog');
  const dialog = dialogs.length ? dialogs[dialogs.length - 1] : document;
  return dialog.querySelector(`#${PREVIEW_ID}`);
};

/**
 * Enable the address box only for a custom link, and redraw the preview.
 *
 * @param {Object} api TinyMCE dialog API.
 * @param {Array} activities
 */
export const refreshLinkButtonForm = (api, activities) => {
  const data = api.getData();
  if (typeof api.setEnabled === 'function') {
    api.setEnabled('customurl', data.linktarget === CUSTOM);
  }
  const preview = findPreview();
  if (!preview) {
    return;
  }
  const text = String(data.linktext || '').trim() || '…';
  const found = (activities || []).find((t) => t.value === data.linktarget);
  const href = data.linktarget === CUSTOM ? safeHttpUrl(data.customurl) : (found ? found.href : '');
  const btn = {
    text,
    href: href || '#',
    target: '',
    open: openModeFor(data.linktarget),
    style: data.linkstyle === 'outline' ? 'outline' : 'filled',
    color: normaliseColor(data.linkcolor) || DEFAULT_COLOR,
  };
  preview.innerHTML = buildLinkButtonHtml(btn);
  // A click in the preview must not navigate away from the editor.
  const a = preview.querySelector('a');
  if (a) {
    a.addEventListener('click', (e) => e.preventDefault());
    a.title = href;
  }
};

/**
 * Validate the form and build the HTML; shows an alert and returns '' when something is missing.
 *
 * @param {Object} api Dialog API.
 * @param {Object} s Strings.
 * @param {Array} activities
 * @returns {Promise<string>}
 */
export const linkButtonHtmlFromForm = async (api, s, activities) => {
  const btn = resolveLinkButton(api.getData(), activities);
  if (btn.error) {
    await moodleAlert(s.modal_title, s[btn.error]);
    return '';
  }
  return buildLinkButtonHtml(btn);
};

/**
 * Insert a new link button the same way other interactive elements are inserted.
 *
 * @param {Object} editor
 * @param {string} html
 */
export const insertLinkButton = (editor, html) => {
  insertInteractiveHtml(editor, html);
};

/**
 * Edit an existing link button ("Edit element" or double-click on it).
 *
 * @param {Object} editor TinyMCE editor.
 * @param {Object} opts
 * @param {string} opts.html Outer HTML of the element.
 * @param {Element} opts.replaceNode The element in the editor.
 * @returns {Promise<void>}
 */
export const openLinkButtonEditor = async (editor, { html, replaceNode }) => {
  const s = await loadLinkButtonStrings();
  const activities = await loadLinkTargets(editor, s);
  const initial = parseLinkButtonHtml(html, activities, s) || linkButtonInitialData(s, '', activities);
  const api = editor.windowManager.open({
    title: `${s.modal_title}: ${s.linkbutton_edit_title}`,
    size: 'medium',
    body: { type: 'panel', items: linkButtonFields(s, activities) },
    initialData: initial,
    buttons: [
      { type: 'cancel', text: s.btn_cancel },
      { type: 'submit', text: s.linkbutton_save, primary: true },
    ],
    onChange: (dialogApi) => refreshLinkButtonForm(dialogApi, activities),
    onSubmit: async (dialogApi) => {
      const newHtml = await linkButtonHtmlFromForm(dialogApi, s, activities);
      if (!newHtml) {
        return;
      }
      dialogApi.close();
      if (replaceNode && replaceNode.parentNode) {
        replaceInteractiveNode(editor, replaceNode, newHtml);
      } else {
        insertLinkButton(editor, newHtml);
      }
    },
  });
  refreshLinkButtonForm(api, activities);
};
