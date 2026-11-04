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
 * Avatar generation dialog config.
 *
 * @module tiny_haccgen_extender/steps/avatarGenerationTemplate
 * @copyright 2026, Dynamic Pixel
 * @license http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import { get_string as getString } from 'core/str';
import { alert as moodleAlert } from 'core/notification';
import Templates from 'core/templates';
import { component } from '../common';
import { makeRequest } from '../repository';
import { showLoadingOverlay } from '../loadingOverlay';
import { openResultDialog } from './resultDialog/resultDialog';
import { resolveDraftItemId } from '../draftItemid';

const OPT_CACHE_KEY = 'dp_ai_heygen_opts_v3';
const OPT_CACHE_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours
const PUBLIC_AVATARS_GALLERY_URL =
  'https://haccgen.com/local/subscription_manager/public_avatars.php';

const readOptCache = () => {
  try {
    const raw = sessionStorage.getItem(OPT_CACHE_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw);
    if (!parsed?.expiresAt || parsed.expiresAt < Date.now()) {
      return null;
    }

    return parsed.data || null;
  } catch (e) {
    return null;
  }
};

const writeOptCache = (data) => {
  try {
    sessionStorage.setItem(
      OPT_CACHE_KEY,
      JSON.stringify({ data, expiresAt: Date.now() + OPT_CACHE_TTL_MS })
    );
  } catch (e) {
    // ignore
  }
};

const safeParse = (x) => {
  if (!x) {
    return null;
  }
  if (typeof x === 'object') {
    return x;
  }
  try {
    return JSON.parse(x);
  } catch (e) {
    return null;
  }
};

const toSelectItems = (arr) => (arr || []).map((o) => ({ value: o.id, text: o.name }));

const sortByName = (rows) => (rows || []).slice().sort((a, b) => {
  const left = String((a && (a.name || a.id)) || '');
  const right = String((b && (b.name || b.id)) || '');
  return left.localeCompare(right, undefined, {sensitivity: 'base'});
});

const escapeHtml = (value) => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const matchesQuery = (row, query) => {
  if (!query) {
    return true;
  }
  const haystack = `${row.name || ''} ${row.id || ''}`.toLowerCase();
  return haystack.indexOf(query) !== -1;
};

const filterByQuery = (rows, query) => {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) {
    return rows || [];
  }
  return (rows || []).filter((row) => matchesQuery(row, needle));
};

const optionsHtml = (items, selectedId) => {
  const chosen = selectedId || (items[0] && items[0].id) || '';
  return (items || []).map((row) => {
    const selected = row.id === chosen ? ' selected' : '';
    return `<option value="${escapeHtml(row.id)}"${selected}>${escapeHtml(row.name || row.id)}</option>`;
  }).join('');
};

const fillSelect = (select, items, selectedId) => {
  if (!select) {
    return;
  }
  const previous = selectedId || select.value;
  const chosen = previous || (items[0] && items[0].id) || '';
  while (select.firstChild) {
    select.removeChild(select.firstChild);
  }
  (items || []).forEach((row) => {
    const option = document.createElement('option');
    option.value = row.id;
    option.textContent = row.name || row.id;
    if (row.id === chosen) {
      option.selected = true;
    }
    select.appendChild(option);
  });
  if (chosen) {
    select.value = chosen;
  }
};

const getAvatarDialog = () => {
  const dialogs = document.querySelectorAll('.tox-dialog');
  for (let i = dialogs.length - 1; i >= 0; i -= 1) {
    if (dialogs[i].querySelector('.dp-ai-avatar-select')) {
      return dialogs[i];
    }
  }
  return null;
};

const mergeById = (current, incoming) => {
  const seen = new Set((current || []).map((row) => row && row.id).filter(Boolean));
  const out = (current || []).slice();
  (incoming || []).forEach((row) => {
    if (!row || !row.id || seen.has(row.id)) {
      return;
    }
    seen.add(row.id);
    out.push(row);
  });
  return out;
};

const catalogNeedsMore = (catalog) => Boolean(catalog && (catalog.avatar_has_more || catalog.voice_has_more));

/**
 * Build modal config for talking avatar generation.
 *
 * @param {Object} root0
 * @param {Object} root0.editor TinyMCE editor instance.
 * @param {string} root0.selectionText Selected text (used as initial script).
 * @param {Function} root0.goBack Back handler.
 * @returns {Promise<Object>} TinyMCE windowManager config.
 */
export const buildAvatarGenerationTemplateConfig = async ({ editor, selectionText, goBack }) => {
  const title = await getString('modal_title', component);
  const btnRun = await getString('btn_run', component);
  const btnCancel = await getString('btn_cancel', component);
  const btnBack = await getString('btn_back', component);
  const generatingMsg = await getString('generating', component);
  const purposeAvatarLabel = await getString('purpose_avatar_generation_label', component);
  const purposeAvatarDesc = await getString('purpose_avatar_generation_desc', component);
  const fieldScript = await getString('field_script', component);
  const fieldAvatarId = await getString('field_avatar_id', component);
  const fieldVoice = await getString('field_voice', component);
  const searchAvatarsPlaceholder = await getString('placeholder_search_avatars', component);
  const searchVoicesPlaceholder = await getString('placeholder_search_voices', component);
  const fieldVideoStyleId = await getString('field_video_style_id', component);
  const fieldOutputFormat = await getString('field_output_format', component);
  const fieldResolution = await getString('field_resolution', component);
  const placeholderAvatarScript = await getString('placeholder_avatar_script', component);
  const errAvatarOptionsLoadFailed = await getString('err_avatar_options_load_failed', component);
  const errScriptRequired = await getString('err_script_required', component);
  const avatarGalleryLinkText = await getString('avatar_gallery_link', component);
  const headerRender = await Templates.renderForPromise(
    'tiny_haccgen_extender/components/dialog-head',
    {
      title: purposeAvatarLabel,
      subtitle: purposeAvatarDesc,
    }
  );
  if (headerRender.js) {
    Templates.runTemplateJS(headerRender.js);
  }
  const headerHtml = headerRender.html;

  const galleryLinkRender = await Templates.renderForPromise(
    'tiny_haccgen_extender/components/avatar-gallery-link',
    {
      url: PUBLIC_AVATARS_GALLERY_URL,
      linktext: avatarGalleryLinkText,
    }
  );
  if (galleryLinkRender.js) {
    Templates.runTemplateJS(galleryLinkRender.js);
  }
  const galleryLinkHtml = galleryLinkRender.html;

  const readOptionsPayload = (resp) => {
    const parsed = safeParse(resp?.result);
    if (parsed && typeof parsed.outputText === 'string') {
      return safeParse(parsed.outputText) || null;
    }
    if (parsed && typeof parsed.result === 'string') {
      return safeParse(parsed.result) || null;
    }
    if (parsed && (Array.isArray(parsed.avatar_id) || Array.isArray(parsed.voice_id))) {
      return parsed;
    }
    return null;
  };

  const fetchOptionsPage = async (pageOptions, alertOnError) => {
    const resp = await makeRequest('avatar_generation_options', '', JSON.stringify(pageOptions));
    if (resp?.code !== 200) {
      if (alertOnError) {
        let msg = errAvatarOptionsLoadFailed;
        if (typeof resp?.result === 'string' && resp.result) {
          msg = resp.result;
        } else if (resp?.result) {
          msg = JSON.stringify(resp.result);
        }
        await moodleAlert(title, msg);
      }
      return null;
    }
    return readOptionsPayload(resp);
  };

  // First page only. Further pages load after the dialog is open.
  let opts = readOptCache();
  if (!opts) {
    opts = await fetchOptionsPage({paged: 1}, true) || {};
    if (Array.isArray(opts.avatar_id) || Array.isArray(opts.voice_id)) {
      writeOptCache(opts);
    }
  }

  let liveAvatars = sortByName(opts.avatar_id);
  let liveVoices = sortByName(opts.voice_id);

  const pickerHtml = (avatars, voices, selectedAvatar, selectedVoice) => `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:8px;">
      <div>
        <div style="font-weight:600;margin-bottom:4px;">${escapeHtml(fieldAvatarId)}</div>
        <input type="search" class="dp-ai-avatar-search" placeholder="${escapeHtml(searchAvatarsPlaceholder)}"
          style="width:100%;box-sizing:border-box;margin-bottom:6px;">
        <select class="dp-ai-avatar-select" style="width:100%;">${optionsHtml(avatars, selectedAvatar)}</select>
      </div>
      <div>
        <div style="font-weight:600;margin-bottom:4px;">${escapeHtml(fieldVoice)}</div>
        <input type="search" class="dp-ai-voice-search" placeholder="${escapeHtml(searchVoicesPlaceholder)}"
          style="width:100%;box-sizing:border-box;margin-bottom:6px;">
        <select class="dp-ai-voice-select" style="width:100%;">${optionsHtml(voices, selectedVoice)}</select>
      </div>
    </div>
  `;

  const refreshPickers = () => {
    const dialog = getAvatarDialog();
    if (!dialog) {
      return;
    }
    const avatarSelect = dialog.querySelector('.dp-ai-avatar-select');
    const voiceSelect = dialog.querySelector('.dp-ai-voice-select');
    const avatarSearch = dialog.querySelector('.dp-ai-avatar-search');
    const voiceSearch = dialog.querySelector('.dp-ai-voice-search');
    fillSelect(
      avatarSelect,
      filterByQuery(liveAvatars, avatarSearch ? avatarSearch.value : ''),
      avatarSelect ? avatarSelect.value : ''
    );
    fillSelect(
      voiceSelect,
      filterByQuery(liveVoices, voiceSearch ? voiceSearch.value : ''),
      voiceSelect ? voiceSelect.value : ''
    );
  };

  const bindPickerSearch = () => {
    const dialog = getAvatarDialog();
    if (!dialog || dialog.dataset.dpAvatarSearch === '1') {
      return;
    }
    dialog.dataset.dpAvatarSearch = '1';
    const avatarSearch = dialog.querySelector('.dp-ai-avatar-search');
    const voiceSearch = dialog.querySelector('.dp-ai-voice-search');
    if (avatarSearch) {
      avatarSearch.addEventListener('input', refreshPickers);
    }
    if (voiceSearch) {
      voiceSearch.addEventListener('input', refreshPickers);
    }
  };

  const readPickerValues = () => {
    const dialog = getAvatarDialog();
    return {
      avatarId: dialog?.querySelector('.dp-ai-avatar-select')?.value || '',
      voiceId: dialog?.querySelector('.dp-ai-voice-select')?.value || '',
    };
  };

  const buildDialogConfig = (catalog, formData) => {
  const styleItems = toSelectItems(catalog.video_style_id);
  const formatItems = toSelectItems(catalog.output_format);
  const resolutionItems = toSelectItems(catalog.resolution);
  const data = formData || {};

  const sortedAvatars = sortByName(catalog.avatar_id);
  const sortedVoices = sortByName(catalog.voice_id);
  const defaultAvatar = data.avatar_id || sortedAvatars[0]?.id || '';
  const defaultVoice = data.voice_id || sortedVoices[0]?.id || '';
  const defaultStyle = data.video_style_id || styleItems[0]?.value || 'normal';
  const defaultFormat = data.output_format || formatItems[0]?.value || 'mp4';
  const defaultResolution = data.resolution || resolutionItems[0]?.value || '1280x720';

  return {
    title: `${title}: ${purposeAvatarLabel}`,
    size: 'medium',

    body: {
      type: 'panel',
      items: [
        {
          type: 'htmlpanel',
          name: 'avatarHead',
          html: headerHtml,
        },
        {
          type: 'htmlpanel',
          name: 'avatarGalleryLink',
          html: galleryLinkHtml,
        },

        {
          type: 'bar',
          items: [{ type: 'button', name: 'back', text: btnBack, buttonType: 'secondary' }],
        },

        {
          type: 'textarea',
          name: 'prompt',
          label: fieldScript,
          placeholder: placeholderAvatarScript,
        },

        {
          type: 'htmlpanel',
          name: 'avatarVoicePickers',
          html: pickerHtml(sortedAvatars, sortedVoices, defaultAvatar, defaultVoice),
        },

        {
          type: 'grid',
          columns: 2,
          items: [
            { type: 'selectbox', name: 'video_style_id', label: fieldVideoStyleId, items: styleItems },
            { type: 'selectbox', name: 'output_format', label: fieldOutputFormat, items: formatItems },
            { type: 'selectbox', name: 'resolution', label: fieldResolution, items: resolutionItems },
          ],
        },
      ],
    },

    initialData: {
      prompt: typeof data.prompt === 'string' ? data.prompt : (selectionText || '').trim(),
      avatar_id: defaultAvatar,
      voice_id: defaultVoice,
      video_style_id: defaultStyle,
      output_format: defaultFormat,
      resolution: defaultResolution,
    },

    buttons: [
      { type: 'cancel', text: btnCancel },
      { type: 'custom', name: 'generate', text: btnRun, primary: true },
    ],

    onAction: (api, details) => {
      if (details.name === 'back') {
        goBack(api);
        return;
      }
      if (details.name !== 'generate') {
        return;
      }
      (async () => {
      const data = api.getData();
      const picked = readPickerValues();
      const inputText = (data.prompt || '').trim();

      if (!inputText) {
        await moodleAlert(title, errScriptRequired);
        return;
      }

      const removeLoadingOverlay = showLoadingOverlay(api, generatingMsg);
      const draftItemId = resolveDraftItemId(editor);

      // Connector expects arrays: $o['avatar_id'][0], etc.
      const optionsjson = JSON.stringify(
        {
          avatar_id: [picked.avatarId || data.avatar_id],
          voice_id: [picked.voiceId || data.voice_id],
          video_style_id: [data.video_style_id],
          output_format: [data.output_format],
          resolution: [data.resolution],
          itemid: draftItemId,
        },
        null,
        2
      );

      try {
        const resp = await makeRequest('avatar_generation', inputText, optionsjson);

        if (resp.code !== 200) {
          removeLoadingOverlay();
          if (typeof api.unblock === 'function') {
            api.unblock();
          }
          let msg = resp.result;
          try {
            const parsed = JSON.parse(resp.result);
            msg = parsed.message || resp.result;
          } catch (e) {
            // ignore
          }
          await moodleAlert(title, msg);
          return;
        }

        removeLoadingOverlay();
        if (typeof api.unblock === 'function') {
          api.unblock();
        }
        api.close();
        await openResultDialog(editor, resp.result, {
          hasSelection: Boolean(selectionText?.trim()),
          purpose: 'avatar_generation',
          requestItemId: draftItemId,
        });
      } catch (e) {
        removeLoadingOverlay();
        if (typeof api.unblock === 'function') {
          api.unblock();
        }
        await moodleAlert(title, e.message || String(e));
      }
      })();
    },
  };
  };

  const loadRemainingPages = async (catalog) => {
    let avatarToken = catalog.avatar_next_token || '';
    let voiceToken = catalog.voice_next_token || '';
    let avatarDone = !catalog.avatar_has_more;
    let voiceDone = !catalog.voice_has_more;
    let avatars = catalog.avatar_id || [];
    let voices = catalog.voice_id || [];
    let pages = 0;

    while ((!avatarDone || !voiceDone) && pages < 60) {
      const page = await fetchOptionsPage({
        paged: 1,
        avatar_page_token: avatarDone ? '' : avatarToken,
        voice_page_token: voiceDone ? '' : voiceToken,
        avatar_done: avatarDone ? 1 : 0,
        voice_done: voiceDone ? 1 : 0,
      }, false);
      if (!page) {
        break;
      }
      avatars = sortByName(mergeById(avatars, page.avatar_id));
      voices = sortByName(mergeById(voices, page.voice_id));
      liveAvatars = avatars;
      liveVoices = voices;
      avatarToken = page.avatar_next_token || '';
      voiceToken = page.voice_next_token || '';
      avatarDone = !page.avatar_has_more;
      voiceDone = !page.voice_has_more;
      pages += 1;

      const merged = {
        ...catalog,
        avatar_id: avatars,
        voice_id: voices,
        avatar_next_token: avatarToken,
        voice_next_token: voiceToken,
        avatar_has_more: !avatarDone,
        voice_has_more: !voiceDone,
      };
      delete merged.__pagingStarted;
      writeOptCache(merged);
      refreshPickers();
    }
  };

  const config = buildDialogConfig(opts);
  config.__dpAfterOpen = () => {
    bindPickerSearch();
    refreshPickers();
    if (!catalogNeedsMore(opts) || opts.__pagingStarted) {
      return;
    }
    opts.__pagingStarted = true;
    void loadRemainingPages(opts);
  };
  return config;
};
