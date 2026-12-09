const addNewMediaButton = document.getElementById("addNewMediaButton");
const mediaItemContainer = document.getElementById("mediaItemContainer");

// Media Bin State
const mediaBinState = {
  items: [], // { uid, dbRecord, file, objectUrl, fileType, orientation, width, height, durationText, isFont, fontFamily }
  viewMode: 'grid', // 'grid' (rectangular) | 'list' (vertical line-based container)
  searchOpen: false,
  searchQuery: '',
  orientationFilter: 'all', // 'all' | 'landscape' | 'portrait' | 'square'
  typeFilter: 'all' // 'all' | 'video' | 'image' | 'audio' | 'font'
};
window.mediaBinState = mediaBinState;

try {
  const savedView = localStorage.getItem('hyperedit_media_view');
  if (savedView === 'grid' || savedView === 'list') {
    mediaBinState.viewMode = savedView;
  }
} catch (e) {}

/**
 * Format time in seconds to MM:SS string
 */
function formatDuration(seconds) {
  if (isNaN(seconds) || seconds === Infinity || seconds === null) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Extract duration from audio or video file
 */
function getMediaDuration(file, type) {
  return new Promise((resolve) => {
    const element = document.createElement(type === 'video' ? 'video' : 'audio');
    element.preload = 'metadata';
    const objectUrl = URL.createObjectURL(file);

    element.onloadedmetadata = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(element.duration);
    };

    element.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };

    element.src = objectUrl;
  });
}

function classifyOrientation(w, h) {
  if (!w || !h) return 'landscape';
  const ratio = w / h;
  if (Math.abs(ratio - 1) <= 0.08) return 'square';
  return ratio > 1 ? 'landscape' : 'portrait';
}

function isFontMediaFile(file) {
  if (window.FontManager && typeof window.FontManager.isFontFile === 'function') {
    return window.FontManager.isFontFile(file);
  }
  return Boolean(file && /\.(ttf|otf|woff|woff2)$/i.test(file.name || ''));
}

function inferMediaCategory(file) {
  if (!file) return 'other';
  if (isFontMediaFile(file)) return 'font';
  const mimePrimary = file.type ? file.type.split('/')[0].toLowerCase() : '';
  if (mimePrimary === 'image' || mimePrimary === 'video' || mimePrimary === 'audio') {
    return mimePrimary;
  }
  const name = (file.name || '').toLowerCase();
  if (/\.(mp4|mov|webm|mkv|avi|m4v|ogv)$/i.test(name)) return 'video';
  if (/\.(jpe?g|png|gif|webp|svg|bmp|avif)$/i.test(name)) return 'image';
  if (/\.(mp3|wav|ogg|aac|flac|m4a|opus)$/i.test(name)) return 'audio';
  return 'other';
}

/**
 * Extract duration, natural dimensions, and orientation metadata
 */
function getMediaMetadata(file, objectUrl) {
  if (isFontMediaFile(file)) {
    const family = (window.FontManager && window.FontManager.sanitizeFontFamilyName(file.name)) || file.name;
    return Promise.resolve({
      fileType: 'font',
      orientation: 'font',
      width: 0,
      height: 0,
      durationText: '',
      isFont: true,
      fontFamily: family
    });
  }

  const rawType = inferMediaCategory(file);

  if (rawType === 'image') {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || 0;
        const h = img.naturalHeight || 0;
        resolve({
          fileType: 'image',
          orientation: classifyOrientation(w, h),
          width: w,
          height: h,
          durationText: '',
          isFont: false
        });
      };
      img.onerror = () => {
        resolve({
          fileType: 'image',
          orientation: 'landscape',
          width: 0,
          height: 0,
          durationText: '',
          isFont: false
        });
      };
      img.src = objectUrl;
    });
  }

  if (rawType === 'video') {
    return new Promise((resolve) => {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.onloadedmetadata = () => {
        const w = vid.videoWidth || 0;
        const h = vid.videoHeight || 0;
        resolve({
          fileType: 'video',
          orientation: classifyOrientation(w, h),
          width: w,
          height: h,
          durationText: formatDuration(vid.duration),
          isFont: false
        });
      };
      vid.onerror = () => {
        resolve({
          fileType: 'video',
          orientation: 'landscape',
          width: 0,
          height: 0,
          durationText: '',
          isFont: false
        });
      };
      vid.src = objectUrl;
    });
  }

  if (rawType === 'audio') {
    return new Promise((resolve) => {
      const aud = document.createElement('audio');
      aud.preload = 'metadata';
      aud.onloadedmetadata = () => {
        resolve({
          fileType: 'audio',
          orientation: 'audio',
          width: 0,
          height: 0,
          durationText: formatDuration(aud.duration),
          isFont: false
        });
      };
      aud.onerror = () => {
        resolve({
          fileType: 'audio',
          orientation: 'audio',
          width: 0,
          height: 0,
          durationText: '',
          isFont: false
        });
      };
      aud.src = objectUrl;
    });
  }

  return Promise.resolve({
    fileType: 'other',
    orientation: 'other',
    width: 0,
    height: 0,
    durationText: '',
    isFont: false
  });
}

/**
 * Universal File Picker: 100% cross-browser support and
 * natively allows selecting completely mixed file types at once.
 */
function pickFile(acceptStr = '') {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (acceptStr) input.accept = acceptStr;

    input.onchange = (e) => {
      resolve(Array.from(e.target.files));
    };

    input.click();
  });
}

function getOrientationShortLabel(item) {
  if (item.orientation === 'landscape') return 'Landscape';
  if (item.orientation === 'portrait') return 'Portrait';
  if (item.orientation === 'square') return 'Square';
  if (item.fileType === 'audio') return 'Audio';
  if (item.fileType === 'font') return 'Font';
  return 'File';
}

function getOrientationBadgeLabel(item) {
  if (item.orientation === 'landscape') return '16:9';
  if (item.orientation === 'portrait') return '9:16';
  if (item.orientation === 'square') return '1:1';
  return '';
}

function insertMediaBinItemToTimeline(item, explicitBaseX = null, explicitTrackIdx = null) {
  if (!item) return;
  if (item.isFont) {
    if (typeof window.applyFontOrPlaceText === 'function') {
      window.applyFontOrPlaceText(item.fontFamily);
    }
    return;
  }
  if (typeof window.insertMediaAtPlayheadOrTarget === 'function') {
    const mediaId = item.dbRecord ? item.dbRecord.id : null;
    window.insertMediaAtPlayheadOrTarget(item.file, item.file.name, explicitBaseX, explicitTrackIdx, mediaId);
  }
}

function buildMediaGridCard(item) {
  const { file, objectUrl, fileType, orientation, width, height, durationText, dbRecord } = item;
  let iconName = 'file';
  let previewElementHtml = '';

  const imgFitClass = orientation === 'portrait'
    ? 'h-full w-auto max-w-full mx-auto object-contain'
    : (orientation === 'square'
      ? 'h-full aspect-square mx-auto object-cover'
      : 'w-full h-full object-cover');

  if (fileType === 'image') {
    iconName = 'image';
    previewElementHtml = `<div class="w-full h-full bg-[#1a1a1a] flex items-center justify-center overflow-hidden rounded pointer-events-none"><img src="${objectUrl}" alt="${file.name}" class="${imgFitClass} pointer-events-none" /></div>`;
  } else if (fileType === 'video') {
    iconName = 'film';
    previewElementHtml = `<div class="w-full h-full bg-[#1a1a1a] flex items-center justify-center overflow-hidden rounded pointer-events-none"><video src="${objectUrl}#t=0.5" class="${imgFitClass} pointer-events-none" preload="metadata" muted></video></div>`;
  } else if (fileType === 'audio') {
    iconName = 'music';
    previewElementHtml = `<div class="w-full h-full bg-[#1a1a1a] flex flex-col items-center justify-center gap-1 p-2 rounded text-[11px] text-[var(--text-muted)] text-center overflow-hidden pointer-events-none"><i data-lucide="music" class="w-4 h-4 text-emerald-400"></i><span class="truncate w-full text-[var(--text-main)]">${file.name}</span></div>`;
  } else if (fileType === 'font') {
    iconName = 'type';
    previewElementHtml = `<div class="w-full h-full bg-[#1a1a1a] flex flex-col items-center justify-center gap-0.5 p-2 rounded text-center overflow-hidden pointer-events-none"><span class="text-lg leading-none text-[var(--text-main)]" style="font-family: '${item.fontFamily}', sans-serif;">Aa</span><span class="truncate w-full text-[10px] text-[var(--text-muted)]">${item.fontFamily}</span></div>`;
  } else {
    iconName = 'file-text';
    previewElementHtml = `<div class="w-full h-full bg-[#1a1a1a] flex items-center justify-center p-2 rounded text-xs text-[var(--text-muted)] text-center overflow-hidden pointer-events-none"><span class="line-clamp-2 w-full break-all">${file.name}</span></div>`;
  }

  const ratioHint = getOrientationBadgeLabel(item);
  const dimHint = (width && height) ? `${width}×${height}` : ratioHint;

  const card = document.createElement('div');
  card.className = "h-20 bg-[var(--element-bg)] rounded border border-[var(--border-color)] relative group cursor-pointer hover:border-[var(--border-hover)] overflow-hidden select-none transition-colors";
  card.draggable = true;
  card.title = `${file.name}${dimHint ? ' (' + dimHint + ')' : ''} — Double-click or drag to timeline`;

  card.innerHTML = `
    ${previewElementHtml}
    ${(durationText || ratioHint) ? `
      <div class="absolute bottom-1 right-1 left-1 flex items-center justify-between pointer-events-none z-10">
        ${ratioHint ? `<span class="text-[9px] font-mono bg-black/70 px-1 py-0.5 rounded text-neutral-200">${ratioHint}</span>` : '<span></span>'}
        ${durationText ? `<span class="text-[10px] font-mono tabular-nums bg-black/75 px-1.5 py-0.5 rounded text-white">${durationText}</span>` : ''}
      </div>
    ` : ''}
    <div class="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity duration-150 flex items-center justify-center gap-1.5 pointer-events-none z-10">
      <i data-lucide="${iconName}" class="text-white w-5 h-5"></i>
    </div>
    <button type="button" class="insert-media-btn absolute top-1 left-1 bg-[var(--panel-bg)] hover:bg-[var(--element-hover)] text-emerald-400 p-1 rounded border border-[var(--border-color)] opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-20 cursor-pointer" title="Insert at playhead">
      <i data-lucide="plus" class="w-3 h-3 pointer-events-none"></i>
    </button>
    ${dbRecord ? `
      <button type="button" class="delete-media-btn absolute top-1 right-1 bg-[var(--panel-bg)] hover:bg-[var(--element-hover)] text-red-500 p-1 rounded border border-[var(--border-color)] opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-20 cursor-pointer" title="Delete media">
        <i data-lucide="trash-2" class="w-3 h-3 text-red-500 pointer-events-none"></i>
      </button>
    ` : ''}
  `;

  attachMediaItemInteractions(card, item);
  return card;
}

function buildMediaListRow(item) {
  const { file, objectUrl, fileType, orientation, width, height, durationText, dbRecord } = item;

  let thumbInner = '';
  if (fileType === 'image') {
    const cls = orientation === 'portrait'
      ? 'h-full w-auto max-w-full object-contain'
      : (orientation === 'square' ? 'h-full aspect-square object-cover' : 'w-full h-full object-cover');
    thumbInner = `<img src="${objectUrl}" alt="${file.name}" class="${cls} pointer-events-none" />`;
  } else if (fileType === 'video') {
    const cls = orientation === 'portrait'
      ? 'h-full w-auto max-w-full object-contain'
      : (orientation === 'square' ? 'h-full aspect-square object-cover' : 'w-full h-full object-cover');
    thumbInner = `<video src="${objectUrl}#t=0.5" class="${cls} pointer-events-none" preload="metadata" muted></video>`;
  } else if (fileType === 'audio') {
    thumbInner = `<i data-lucide="music" class="w-4 h-4 text-emerald-400 pointer-events-none"></i>`;
  } else if (fileType === 'font') {
    thumbInner = `<span class="text-sm font-semibold text-[var(--text-main)] pointer-events-none" style="font-family: '${item.fontFamily}', sans-serif;">Aa</span>`;
  } else {
    thumbInner = `<i data-lucide="file-text" class="w-4 h-4 text-[var(--text-muted)] pointer-events-none"></i>`;
  }

  const metaParts = [];
  metaParts.push(fileType.charAt(0).toUpperCase() + fileType.slice(1));
  if (orientation === 'landscape' || orientation === 'portrait' || orientation === 'square') {
    metaParts.push(getOrientationShortLabel(item));
  }
  if (width && height) {
    metaParts.push(`${width}×${height}`);
  }
  if (durationText) {
    metaParts.push(durationText);
  }

  const row = document.createElement('div');
  row.className = "px-3 py-2 flex items-center gap-2.5 hover:bg-[var(--element-hover)] transition-colors cursor-pointer group select-none";
  row.draggable = true;
  row.title = `${file.name} — Double-click or drag to timeline`;

  row.innerHTML = `
    <div class="w-10 h-8 shrink-0 rounded bg-[var(--bg-main)] border border-[var(--border-color)] flex items-center justify-center overflow-hidden pointer-events-none">
      ${thumbInner}
    </div>
    <div class="min-w-0 flex-1 pointer-events-none">
      <div class="text-xs font-medium text-[var(--text-main)] truncate">${file.name}</div>
      <div class="text-[10px] text-[var(--text-muted)] truncate tabular-nums">${metaParts.join(' · ')}</div>
    </div>
    <div class="flex items-center gap-1 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity">
      <button type="button" class="insert-media-btn p-1 rounded hover:bg-[var(--element-bg)] text-emerald-400 cursor-pointer" title="Insert at playhead">
        <i data-lucide="plus" class="w-3.5 h-3.5 pointer-events-none"></i>
      </button>
      ${dbRecord ? `
        <button type="button" class="delete-media-btn p-1 rounded hover:bg-[var(--element-bg)] text-red-500 cursor-pointer" title="Delete media">
          <i data-lucide="trash-2" class="w-3.5 h-3.5 pointer-events-none"></i>
        </button>
      ` : ''}
    </div>
  `;

  attachMediaItemInteractions(row, item);
  return row;
}

function attachMediaItemInteractions(el, item) {
  el.addEventListener('dragstart', (e) => {
    window.__draggedMediaBinItem = item;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData('text/plain', item.uid);
    }
  });

  el.addEventListener('dragend', () => {
    window.__draggedMediaBinItem = null;
  });

  el.addEventListener('dblclick', () => {
    insertMediaBinItemToTimeline(item);
  });

  const insertBtn = el.querySelector('.insert-media-btn');
  if (insertBtn) {
    insertBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      insertMediaBinItemToTimeline(item);
    });
  }

  const deleteBtn = el.querySelector('.delete-media-btn');
  if (deleteBtn && item.dbRecord) {
    deleteBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await deleteFileFromDB(item.dbRecord.id, item.dbRecord.blobId);
      URL.revokeObjectURL(item.objectUrl);
      mediaBinState.items = mediaBinState.items.filter((x) => x.uid !== item.uid);
      renderMediaBin();
    });
  }
}

function getFilteredMediaItems() {
  const q = mediaBinState.searchQuery.trim().toLowerCase();
  const ori = mediaBinState.orientationFilter;
  const typeF = mediaBinState.typeFilter;

  return mediaBinState.items.filter((item) => {
    if (ori !== 'all' && item.orientation !== ori) return false;
    if (typeF !== 'all' && item.fileType !== typeF) return false;
    if (q) {
      const haystack = [
        item.file.name,
        item.fileType,
        item.orientation,
        getOrientationBadgeLabel(item),
        item.width && item.height ? `${item.width}x${item.height}` : '',
        item.fontFamily || ''
      ].join(' ').toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

function renderMediaBin() {
  const container = document.getElementById("mediaItemContainer") || mediaItemContainer;
  if (!container) return;

  if (mediaBinState.viewMode === 'list') {
    container.className = "flex flex-col divide-y divide-[var(--border-color)] overflow-y-auto flex-1";
  } else {
    container.className = "p-2 grid grid-cols-2 gap-2 overflow-y-auto flex-1 content-start";
  }

  container.innerHTML = '';

  const filtered = getFilteredMediaItems();

  if (filtered.length === 0) {
    const emptyEl = document.createElement('div');
    emptyEl.className = mediaBinState.viewMode === 'list'
      ? "px-4 py-8 text-center text-xs text-[var(--text-muted)] space-y-2"
      : "col-span-2 px-3 py-8 text-center text-xs text-[var(--text-muted)] space-y-2";

    if (mediaBinState.items.length === 0) {
      emptyEl.innerHTML = `
        <p class="text-[var(--text-main)] font-medium">Media bin is empty</p>
        <p class="text-[11px]">Click + or drop video, image, audio, or font files here.</p>
      `;
    } else {
      emptyEl.innerHTML = `
        <p class="text-[var(--text-main)] font-medium">No matching media</p>
        <button type="button" id="media-clear-filters-btn" class="px-2.5 py-1 rounded bg-[var(--element-bg)] hover:bg-[var(--element-hover)] border border-[var(--border-color)] text-[11px] text-[var(--text-main)] cursor-pointer">
          Reset Filters
        </button>
      `;
    }
    container.appendChild(emptyEl);

    const clearBtn = emptyEl.querySelector('#media-clear-filters-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        mediaBinState.searchQuery = '';
        mediaBinState.orientationFilter = 'all';
        mediaBinState.typeFilter = 'all';
        const inp = document.getElementById('media-search-input');
        if (inp) inp.value = '';
        updateMediaFilterButtonsUI();
        renderMediaBin();
      });
    }
  } else {
    for (const item of filtered) {
      const el = mediaBinState.viewMode === 'list'
        ? buildMediaListRow(item)
        : buildMediaGridCard(item);
      container.appendChild(el);
    }
  }

  const countBadge = document.getElementById('media-bin-count');
  if (countBadge) {
    const n = mediaBinState.items.length;
    countBadge.textContent = `${n} ${n === 1 ? 'item' : 'items'}`;
  }

  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function updateMediaLayoutIconUI() {
  const toggleBtn = document.getElementById('media-layout-toggle-btn');
  if (!toggleBtn) return;

  const isList = mediaBinState.viewMode === 'list';
  const nextIcon = document.createElement('i');
  nextIcon.id = 'media-layout-toggle-btn';
  nextIcon.setAttribute('data-lucide', isList ? 'list' : 'layout-grid');
  nextIcon.className = `w-4 h-4 cursor-pointer transition-colors ${isList ? 'text-[var(--text-main)]' : 'hover:text-[var(--text-main)]'}`;
  nextIcon.setAttribute('role', 'button');
  nextIcon.setAttribute('tabindex', '0');
  nextIcon.title = isList ? 'Switch to Rectangular Grid View' : 'Switch to Vertical Line View';

  toggleBtn.replaceWith(nextIcon);
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function updateMediaFilterButtonsUI() {
  document.querySelectorAll('.media-ori-btn').forEach((btn) => {
    const val = btn.getAttribute('data-ori');
    const active = val === mediaBinState.orientationFilter;
    btn.classList.toggle('bg-[var(--accent-bg)]', active);
    btn.classList.toggle('text-[var(--accent-fg)]', active);
    btn.classList.toggle('text-[var(--text-muted)]', !active);
    btn.classList.toggle('hover:text-[var(--text-main)]', !active);
  });

  document.querySelectorAll('.media-type-btn').forEach((btn) => {
    const val = btn.getAttribute('data-type');
    const active = val === mediaBinState.typeFilter;
    btn.classList.toggle('bg-[var(--accent-bg)]', active);
    btn.classList.toggle('text-[var(--accent-fg)]', active);
    btn.classList.toggle('text-[var(--text-muted)]', !active);
    btn.classList.toggle('hover:text-[var(--text-main)]', !active);
  });

  const searchToggleBtn = document.getElementById('mediaSearchToggleBtn');
  if (searchToggleBtn) {
    const hasActiveFilter = mediaBinState.searchOpen ||
      mediaBinState.searchQuery.trim() !== '' ||
      mediaBinState.orientationFilter !== 'all' ||
      mediaBinState.typeFilter !== 'all';
    searchToggleBtn.classList.toggle('text-[var(--text-main)]', hasActiveFilter);
  }
}

function initMediaBinControls() {
  updateMediaLayoutIconUI();
  updateMediaFilterButtonsUI();

  const searchBar = document.getElementById('media-search-bar');
  const searchInput = document.getElementById('media-search-input');
  const searchClearBtn = document.getElementById('media-search-clear-btn');

  // Delegated click handler for four-box icon (safe across Lucide SVG swaps)
  document.addEventListener('click', (event) => {
    const layoutToggle = event.target ? event.target.closest('#media-layout-toggle-btn') : null;
    if (layoutToggle) {
      mediaBinState.viewMode = mediaBinState.viewMode === 'grid' ? 'list' : 'grid';
      try {
        localStorage.setItem('hyperedit_media_view', mediaBinState.viewMode);
      } catch (e) {}
      updateMediaLayoutIconUI();
      renderMediaBin();
      return;
    }

    const searchToggle = event.target ? event.target.closest('#mediaSearchToggleBtn') : null;
    if (searchToggle && searchBar) {
      mediaBinState.searchOpen = !mediaBinState.searchOpen;
      searchBar.classList.toggle('hidden', !mediaBinState.searchOpen);
      updateMediaFilterButtonsUI();
      if (mediaBinState.searchOpen && searchInput) {
        setTimeout(() => searchInput.focus(), 10);
      }
      return;
    }

    const addTarget = event.target ? event.target.closest('#addNewMediaButton') : null;
    if (addTarget) {
      handleMediaSelection();
    }
  });

  document.addEventListener('keydown', (event) => {
    const layoutToggle = event.target ? event.target.closest('#media-layout-toggle-btn') : null;
    if (layoutToggle && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      layoutToggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  });

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      mediaBinState.searchQuery = searchInput.value;
      if (searchClearBtn) {
        searchClearBtn.classList.toggle('hidden', !searchInput.value);
      }
      updateMediaFilterButtonsUI();
      renderMediaBin();
    });
  }

  if (searchClearBtn) {
    searchClearBtn.addEventListener('click', () => {
      mediaBinState.searchQuery = '';
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      searchClearBtn.classList.add('hidden');
      updateMediaFilterButtonsUI();
      renderMediaBin();
    });
  }

  document.querySelectorAll('.media-ori-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      mediaBinState.orientationFilter = btn.getAttribute('data-ori') || 'all';
      updateMediaFilterButtonsUI();
      renderMediaBin();
    });
  });

  document.querySelectorAll('.media-type-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      mediaBinState.typeFilter = btn.getAttribute('data-type') || 'all';
      updateMediaFilterButtonsUI();
      renderMediaBin();
    });
  });
}

/**
 * Register a file in Media Bin (handles media + fonts)
 */
async function registerFileInMediaBin(file, dbRecord = null, options = {}) {
  const objectUrl = URL.createObjectURL(file);
  const meta = await getMediaMetadata(file, objectUrl);

  if (meta.isFont && window.FontManager && !options.skipFontImport) {
    try {
      const fontEntry = await window.FontManager.importFontFile(file);
      meta.fontFamily = fontEntry.family;
    } catch (err) {
      console.warn('Font import warning:', err);
      if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('font_error', err, { action: 'media_bin_font_import' });
    }
  }

  const item = {
    uid: 'mb-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    dbRecord,
    file,
    objectUrl,
    ...meta
  };
  mediaBinState.items.push(item);
  return item;
}

/**
 * Legacy helper kept for compatibility (returns rendered element)
 */
async function createMediaItemElement(file, dbRecord = null) {
  const item = await registerFileInMediaBin(file, dbRecord);
  return mediaBinState.viewMode === 'list' ? buildMediaListRow(item) : buildMediaGridCard(item);
}

window.renderMediaBin = renderMediaBin;
window.registerFileInMediaBin = registerFileInMediaBin;

async function handleMediaSelection() {
  const files = await pickFile();
  if (!files || files.length === 0) return;

  for (const file of files) {
    try {
      const dbRecord = await saveFileToDB(file);
      await registerFileInMediaBin(file, dbRecord);
    } catch (err) {
      console.error("Failed to save media item:", err);
      if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('media_error', err, { action: 'save_selected_media' });
    }
  }

  renderMediaBin();
}

/**
 * Clear active Media Bin ObjectURLs and load all saved media items for a given project
 */
async function loadSavedMedia(projectId = null) {
  try {
    for (const oldItem of mediaBinState.items) {
      if (oldItem.objectUrl) {
        try { URL.revokeObjectURL(oldItem.objectUrl); } catch (e) {}
      }
    }
    mediaBinState.items = [];
    mediaBinState.searchQuery = '';
    mediaBinState.orientationFilter = 'all';
    mediaBinState.typeFilter = 'all';
    const searchInput = document.getElementById('media-search-input');
    if (searchInput) searchInput.value = '';
    const searchClearBtn = document.getElementById('media-search-clear-btn');
    if (searchClearBtn) searchClearBtn.classList.add('hidden');
    updateMediaFilterButtonsUI();

    const savedItems = await getAllFilesFromDB(projectId);
    for (const item of savedItems) {
      await registerFileInMediaBin(item.file, { id: item.id, blobId: item.blobId, projectId: item.projectId }, { skipFontImport: true });
    }
    renderMediaBin();
  } catch (err) {
    console.error("Error loading saved media from Dexie DB:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { action: 'load_saved_media' });
  }
}
window.loadSavedMedia = loadSavedMedia;

// Initialize controls on DOM ready; ProjectManager orchestrates loading the active project
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    initMediaBinControls();
    initSettingsModal();
    if (!window.ProjectManager) {
      loadSavedMedia();
      getSettingsFromDB().then(settings => window.dispatchEvent(new CustomEvent('settingsChanged', { detail: settings })));
    }
  });
} else {
  initMediaBinControls();
  initSettingsModal();
  if (!window.ProjectManager) {
    loadSavedMedia();
    getSettingsFromDB().then(settings => window.dispatchEvent(new CustomEvent('settingsChanged', { detail: settings })));
  }
}

// ==========================================
// Settings Modal Logic & Dexie Storage
// ==========================================

let activeResolutionPreset = '1080p';

function initSettingsModal() {
  const settingsBtn = document.getElementById('settings-btn');
  const settingsModal = document.getElementById('settings-modal');
  const closeSettingsModal = document.getElementById('close-settings-modal');
  const cancelSettingsBtn = document.getElementById('cancel-settings-btn');
  const saveSettingsBtn = document.getElementById('save-settings-btn');
  const resetSettingsBtn = document.getElementById('reset-settings-btn');

  const widthInput = document.getElementById('setting-width');
  const heightInput = document.getElementById('setting-height');
  const resolutionPresetSelect = document.getElementById('setting-resolution-preset');
  const fpsSelect = document.getElementById('setting-fps');
  const canvasBgPicker = document.getElementById('setting-canvasBg');
  const canvasBgHex = document.getElementById('setting-canvasBg-hex');

  const exportFormatSelect = document.getElementById('setting-exportFormat');
  const videoCodecSelect = document.getElementById('setting-videoCodec');
  const compressionSelect = document.getElementById('setting-compression');
  const videoBitrateRange = document.getElementById('setting-videoBitrate');
  const bitrateValDisplay = document.getElementById('bitrate-val-display');

  const exportAudioCheckbox = document.getElementById('setting-exportAudio');
  const audioResolutionSelect = document.getElementById('setting-audioResolution');
  const audioSampleRateSelect = document.getElementById('setting-audioSampleRate');
  const fastStartCheckbox = document.getElementById('setting-fastStart');
  const themeSelect = document.getElementById('setting-theme');

  const presetButtons = document.querySelectorAll('.preset-btn');
  const navTabs = document.querySelectorAll('.settings-nav-tab');
  const tabPanels = document.querySelectorAll('.settings-tab-panel');

  if (!settingsModal) return;

  const selectSettingsTab = (targetPanelId = 'project-tab') => {
    navTabs.forEach(t => {
      const active = t.getAttribute('data-tab') === targetPanelId;
      t.classList.toggle('bg-[var(--element-bg)]', active);
      t.classList.toggle('text-[var(--text-main)]', active);
      t.classList.toggle('border', active);
      t.classList.toggle('border-[var(--border-color)]', active);
      t.classList.toggle('text-[var(--text-muted)]', !active);
      t.classList.remove('bg-[#2e2e2e]', 'text-[#f5f5f5]', 'border-[#333333]');
    });

    tabPanels.forEach(panel => {
      panel.classList.toggle('hidden', panel.id !== targetPanelId);
    });
    if (window.lucide) window.lucide.createIcons();
  };

  const openSettingsModal = async (targetPanelId = 'project-tab') => {
    selectSettingsTab(targetPanelId);
    settingsModal.classList.remove('hidden');
    if (window.lucide) window.lucide.createIcons();
    await loadSettingsIntoUI();
  };

  window.openStudioSettings = openSettingsModal;

  // Close Modal
  const closeModal = () => {
    settingsModal.classList.add('hidden');
  };

  if (closeSettingsModal) closeSettingsModal.addEventListener('click', closeModal);
  if (cancelSettingsBtn) cancelSettingsBtn.addEventListener('click', closeModal);

  // Close on backdrop click
  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
      closeModal();
    }
  });

  // Navigation Tabs
  navTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetPanelId = tab.getAttribute('data-tab') || 'project-tab';
      selectSettingsTab(targetPanelId);
    });
  });

  // Resolution Preset Dropdown (Standardized Vertical Menu)
  if (resolutionPresetSelect) {
    resolutionPresetSelect.addEventListener('change', () => {
      const preset = resolutionPresetSelect.value;
      activeResolutionPreset = preset;
      if (preset === 'square_1080p') {
        if (widthInput) widthInput.value = 1080;
        if (heightInput) heightInput.value = 1080;
      } else if (preset === '1080p') {
        if (widthInput) widthInput.value = 1920;
        if (heightInput) heightInput.value = 1080;
      } else if (preset === 'vertical_1080p') {
        if (widthInput) widthInput.value = 1080;
        if (heightInput) heightInput.value = 1920;
      } else if (preset === '4k') {
        if (widthInput) widthInput.value = 3840;
        if (heightInput) heightInput.value = 2160;
      } else if (preset === '720p') {
        if (widthInput) widthInput.value = 1280;
        if (heightInput) heightInput.value = 720;
      }
      updatePresetButtonStyles();
    });
  }

  // Legacy preset buttons fallback if any
  presetButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const preset = btn.getAttribute('data-preset');
      const w = btn.getAttribute('data-w');
      const h = btn.getAttribute('data-h');

      activeResolutionPreset = preset;
      if (preset !== 'custom') {
        if (widthInput) widthInput.value = w;
        if (heightInput) heightInput.value = h;
      }
      if (resolutionPresetSelect) resolutionPresetSelect.value = preset;
      updatePresetButtonStyles();
    });
  });

  // Manual Width / Height inputs change
  [widthInput, heightInput].forEach(input => {
    if (input) {
      input.addEventListener('input', () => {
        checkPresetMatch();
      });
    }
  });

  function updatePresetButtonStyles() {
    if (resolutionPresetSelect) {
      resolutionPresetSelect.value = activeResolutionPreset;
    }
    presetButtons.forEach(btn => {
      const preset = btn.getAttribute('data-preset');
      if (preset === activeResolutionPreset) {
        btn.classList.add('border-[#f5f5f5]');
        btn.classList.remove('border-[#333333]');
      } else {
        btn.classList.remove('border-[#f5f5f5]');
        btn.classList.add('border-[#333333]');
      }
    });
  }

  function checkPresetMatch() {
    const w = widthInput ? parseInt(widthInput.value, 10) : 0;
    const h = heightInput ? parseInt(heightInput.value, 10) : 0;
    let matched = 'custom';

    if (w === 1080 && h === 1080) matched = 'square_1080p';
    else if (w === 1920 && h === 1080) matched = '1080p';
    else if (w === 1080 && h === 1920) matched = 'vertical_1080p';
    else if (w === 3840 && h === 2160) matched = '4k';
    else if (w === 1280 && h === 720) matched = '720p';

    activeResolutionPreset = matched;
    updatePresetButtonStyles();
  }

  // Bitrate Slider Live Update
  if (videoBitrateRange && bitrateValDisplay) {
    videoBitrateRange.addEventListener('input', () => {
      bitrateValDisplay.textContent = `${videoBitrateRange.value} Mbps`;
    });
  }

  // Canvas BG sync
  if (canvasBgPicker && canvasBgHex) {
    canvasBgPicker.addEventListener('input', () => {
      canvasBgHex.value = canvasBgPicker.value;
    });
    canvasBgHex.addEventListener('input', () => {
      if (/^#[0-9A-F]{6}$/i.test(canvasBgHex.value)) {
        canvasBgPicker.value = canvasBgHex.value;
      }
    });
  }

  // Theme Select Handler in Settings
  if (themeSelect) {
    themeSelect.addEventListener('change', () => {
      if (typeof setTheme === 'function') {
        setTheme(themeSelect.value);
      }
    });
  }

  // Populate UI from Dexie DB
  async function loadSettingsIntoUI() {
    const settings = await getSettingsFromDB();

    activeResolutionPreset = settings.resolutionPreset || '1080p';
    if (widthInput) widthInput.value = settings.width || 1920;
    if (heightInput) heightInput.value = settings.height || 1080;
    checkPresetMatch();

    if (fpsSelect) fpsSelect.value = settings.fps || 30;
    if (canvasBgPicker) canvasBgPicker.value = settings.canvasBg || '#000000';
    if (canvasBgHex) canvasBgHex.value = settings.canvasBg || '#000000';

    if (exportFormatSelect) exportFormatSelect.value = settings.exportFormat || 'mp4';
    if (videoCodecSelect) videoCodecSelect.value = settings.videoCodec || 'h264';
    if (compressionSelect) compressionSelect.value = settings.compression || 'medium';
    
    // Compression radio fallback if present
    const compRadio = document.querySelector(`input[name="compression"][value="${settings.compression || 'medium'}"]`);
    if (compRadio) compRadio.checked = true;

    if (videoBitrateRange) {
      videoBitrateRange.value = settings.videoBitrate || 12;
      if (bitrateValDisplay) bitrateValDisplay.textContent = `${videoBitrateRange.value} Mbps`;
    }

    if (exportAudioCheckbox) exportAudioCheckbox.checked = settings.exportAudio !== false;
    if (audioResolutionSelect) audioResolutionSelect.value = settings.audioResolution || '192';
    if (audioSampleRateSelect) audioSampleRateSelect.value = settings.audioSampleRate || '48000';
    if (fastStartCheckbox) fastStartCheckbox.checked = settings.fastStart !== false;

    if (themeSelect && typeof currentThemeId !== 'undefined') {
      themeSelect.value = currentThemeId;
    }

    updatePresetButtonStyles();
    window.dispatchEvent(new CustomEvent('settingsChanged', { detail: settings }));
  }

  // Save Settings
  if (saveSettingsBtn) {
    saveSettingsBtn.addEventListener('click', async () => {
      const selectedCompressionRadio = document.querySelector('input[name="compression"]:checked');
      const compVal = compressionSelect ? compressionSelect.value : (selectedCompressionRadio ? selectedCompressionRadio.value : 'medium');
      
      const settingsToSave = {
        resolutionPreset: activeResolutionPreset,
        width: widthInput ? parseInt(widthInput.value, 10) || 1920 : 1920,
        height: heightInput ? parseInt(heightInput.value, 10) || 1080 : 1080,
        fps: fpsSelect ? parseFloat(fpsSelect.value) || 30 : 30,
        canvasBg: canvasBgPicker ? canvasBgPicker.value : '#000000',
        exportFormat: exportFormatSelect ? exportFormatSelect.value : 'mp4',
        videoCodec: videoCodecSelect ? videoCodecSelect.value : 'h264',
        compression: compVal,
        videoBitrate: videoBitrateRange ? parseInt(videoBitrateRange.value, 10) || 12 : 12,
        exportAudio: exportAudioCheckbox ? exportAudioCheckbox.checked : true,
        audioResolution: audioResolutionSelect ? audioResolutionSelect.value : '192',
        audioSampleRate: audioSampleRateSelect ? audioSampleRateSelect.value : '48000',
        fastStart: fastStartCheckbox ? fastStartCheckbox.checked : true
      };

      try {
        await saveSettingsToDB(settingsToSave);
        window.dispatchEvent(new CustomEvent('settingsChanged', { detail: { ...settingsToSave, _fromSettingsSave: true } }));
        const saveBtnText = document.getElementById('save-btn-text');
        if (saveBtnText) saveBtnText.textContent = 'Saved!';
        setTimeout(() => {
          if (saveBtnText) saveBtnText.textContent = 'Save Settings';
          closeModal();
        }, 300);
      } catch (err) {
        console.error("Failed to save settings:", err);
        if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { action: 'save_settings_ui' });
      }
    });
  }

  // Reset Defaults
  if (resetSettingsBtn) {
    resetSettingsBtn.addEventListener('click', async () => {
      const resetData = await saveSettingsToDB(DEFAULT_SETTINGS);
      window.dispatchEvent(new CustomEvent('settingsChanged', { detail: { ...resetData, _fromSettingsSave: true } }));
      await loadSettingsIntoUI();
    });
  }
}
// Drag and drop support
const dropZone = document.body;

['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
  dropZone.addEventListener(eventName, preventDefaults, false);
});

function preventDefaults (e) {
  e.preventDefault();
  e.stopPropagation();
}

['dragenter', 'dragover'].forEach(eventName => {
  dropZone.addEventListener(eventName, highlight, false);
});

['dragleave', 'drop'].forEach(eventName => {
  dropZone.addEventListener(eventName, unhighlight, false);
});

function highlight(e) {
  // optionally add a class to highlight
}

function unhighlight(e) {
  // remove highlight
}

dropZone.addEventListener('drop', handleDrop, false);

async function handleDrop(e) {
  const dt = e.dataTransfer;
  const files = dt ? dt.files : null;

  if (!files || files.length === 0) return;

  for (const file of files) {
    const category = inferMediaCategory(file);
    if (category === 'other') {
      continue;
    }
    try {
      const dbRecord = await saveFileToDB(file);
      await registerFileInMediaBin(file, dbRecord);
    } catch (err) {
      console.error("Failed to save media item from drop:", err);
      if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('media_error', err, { action: 'save_dropped_media' });
    }
  }

  renderMediaBin();
}
