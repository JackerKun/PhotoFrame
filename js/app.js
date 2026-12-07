/**
 * PhotoFrame — 主控制器
 */
(function () {
  'use strict';

  // 文字位置拖拽范围（相对画布宽度的比例）
  const TEXT_POS_MAX = 0.35;
  const MAX_PHOTOS = 72;
  const SINGLE_EXPORT_TEXT_BUTTONS = ['btn-export-single2', 'btn-mobile-export-single'];
  const CAPTIONS = ['title', 'subtitle'];
  const CAPTION_TEXT_FIELDS = CAPTIONS.map(name => name + 'Text');

  // ══════════════════════════════════════════════════════════════════════════
  // 状态
  // ══════════════════════════════════════════════════════════════════════════
  const state = {
    jobs: [],
    activeJobId: null,
    activePresetId: '135-h',
    presets: [],
    zoom: 'fit',
    activeTab: 'presets',
    layoutEditing: false,
    activeCategory: 'all',
    instantFormat: '',
    isRendering: false,
    isBatchExporting: false,
    exportLongEdge: 0,
    exportFormat: 'jpeg',
    exportQuality: 95,
    cropMode: false,      // 普通单图裁切模式
    slotCropMode: false,  // 拼图格子裁切模式
    slotCropIndex: -1,    // 当前被裁切的格子索引
    collageMode: false,   // 拼图编辑模式
    collageLayout: null,  // 当前拼图布局（深拷贝）
    collageCells: [],     // [{file, cropRect}]
    collageActiveSlot: -1,
    collageStyle: {},
    textPosMode: false,   // 文字位置拖拽模式
    selectedJobIds: new Set(), // 多选胶片条
    selectionAnchorId: null,   // Shift 连选的起点（同时也是当前同步样板）
    panEnabled: true,          // 放大预览后的抓手工具
    borderResizeMode: false,   // 边框拖拽调整模式
    frameGridEnabled: true,    // 边框编辑三分网格
    frameSnapEnabled: true,    // 边缘/中心/三分线吸附
    presetQuery: '',
    stickerCategory: 'all',
    stickerTag: 'all',
    stickerQuery: '',
    customStickers: [],
    selectedStickerId: null,
    exportFilenameTemplate: '{name}_frame_{index}',
    persistOriginals: true,
    undoStack: [],
    redoStack: [],
  };

  let _textDragState = null; // { startX, startY, startOffsetX, startOffsetY }
  let _borderDragState = null; // { corner, type, startX, startY, startBTop, ... }
  let _stickerDragState = null;

  let previewDebounce = null;
  let _rafPreview = null;  // 拖拽用 RAF 节流
  let _previewQueued = false;
  let _borderRenderInFlight = false;
  let _borderRenderQueued = false;
  let _previewGeneration = 0;
  let _borderOverlaySyncRaf = null;
  let sessionSaveDebounce = null;
  let sessionSaveInFlight = Promise.resolve();
  let cropEditorInstance = null;
  let _panDragState = null;
  let cropHistorySnapshot = null;
  let collagePreviewDebounce = null;

  const pendingPhotoImports = new WeakMap();
  let photoImportQueue = Promise.resolve();
  let sessionRestore;

  // 常见比例格式化
  function formatRatio(r) {
    const known = [
      [1,1],[3,2],[2,3],[4,3],[3,4],[7,5],[5,7],[7,6],[6,7],
      [9,6],[6,9],[2,1],[1,2],[3,1],[1,3],[17,6],[6,17],
      [65,24],[12,6],[16,9],[9,16],
    ];
    for (const [w, h] of known) {
      if (Math.abs(w / h - r) < 0.015) return `${w}:${h}`;
    }
    return `${r.toFixed(2)}:1`;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 工具
  // ══════════════════════════════════════════════════════════════════════════
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  function activeJob() {
    return state.jobs.find(j => j.id === state.activeJobId) || null;
  }

  function activePhotoRatio() {
    const job = activeJob();
    const ratio = job?.sourceRatio;
    return ratio && job.orientation?.turns % 2 ? 1 / ratio : ratio;
  }

  function activePreset() {
    return state.presets.find(p => p.id === state.activePresetId) || state.presets[0] || null;
  }

  function showToast(msg, type = 'info') {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.className = `toast toast-${type} show`;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  function setupThemeControls() {
    const select = document.getElementById('theme-select');
    const theme = Storage.getSettings().theme || 'studio';
    document.documentElement.dataset.theme = theme;
    if (!select) return;
    select.value = theme;
    select.addEventListener('change', () => {
      document.documentElement.dataset.theme = select.value;
      Storage.setSetting('theme', select.value);
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 初始化
  // ══════════════════════════════════════════════════════════════════════════
  let terrainEditor;
  const editorUI = {};

  function init() {
    state.persistOriginals = Storage.getSettings().persistOriginals !== false;
    setupThemeControls();
    state.presets = Storage.allPresets();
    renderPresetGrid();
    setupUpload();
    setupFilmFrames();
    setupFilmstrip();
    setupTabs();
    setupStickerLibrary();
    terrainEditor = TerrainMapEditor.setup({
      activeJob, showToast,
      findMap: job => state.layoutEditing ? CreativeTools.currentMap() : job?.stickers?.find(sticker => sticker.terrain),
      recordHistory: label => state.layoutEditing ? CreativeTools.rememberLayout() : recordHistory(label),
      schedulePreview: () => state.layoutEditing ? CreativeTools.finishLayoutEdit() : schedulePreview(),
      selectSticker(sticker) {
        if (state.layoutEditing) terrainEditor.sync(sticker);
        else editorUI.selectFrameLayer(sticker.id);
      },
      addMap(terrain) {
        addSticker({
          id: 'terrain-map', name: terrain.mode === 'city' ? '城市地图' : '山地地图', category: 'terrain-map', terrain,
          ratio: TerrainMap.RATIO, scale: .76,
        }, { y: .30 });
      },
      async getGPS(job) {
        await pendingPhotoImports.get(job);
        return job.exif?.gps;
      },
    });
    setupInfoForm();
    FontLibrary.populate(document.getElementById('font-title'), 'Songti SC');
    FontLibrary.populate(document.getElementById('font-subtitle'), 'system-ui');
    setupControlGroups();
    setupTooltips();
    setupBorderForm();
    setupExportControls();
    setupZoomControls();
    setupMobileGestureIsolation();
    setupPresetSave();
    setupPresetBackup();
    setupMobileNav();
    setupCropMode();       // 裁切模式
    setupCollageMode();    // 拼图模式
    CollageStudio.setup({ state, sync:syncCollageStyleControls, slots:updateSlotList, preview:scheduleCollagePreview,
      save:scheduleSessionSave, pick:openPhotoPicker, close:exitCollageMode,
      importFiles:handleFiles, ready:()=>Promise.all([sessionRestore, photoImportQueue]),
      flush() { clearTimeout(sessionSaveDebounce); return doSaveSession(); },
      merged(job) { return buildMergedPreset(state.presets.find(p => p.id === job.presetId) || activePreset(), job); },
    });
    CollageFlow.setup({state, start:enterCollageMode, importFiles:handleFiles,
      ready:()=>Promise.all([sessionRestore, photoImportQueue])});
    setupTextPosMode();    // 文字位置拖拽
    setupBorderResizeMode(); // 边框拖拽调整
    setupClearSession();   // 清空会话按钮
    setupProductivityControls();
    setupAccessibility();
    CreativeTools.setup({ state, editorUI, activeJob, activePreset, showToast, recordHistory, historySnapshot, restoreHistory,
      syncTerrain: sticker => terrainEditor.sync(sticker),
      merged(job) { return buildMergedPreset(state.presets.find(p => p.id === job.presetId) || activePreset(), job); },
      ready: () => Promise.all([sessionRestore, photoImportQueue]),
      refresh() { updateFilmstrip(); updateEmptyState(); if (activeJob()) { fillInfoForm(activeJob()); fillBorderForm(activePreset(), activeJob()); } schedulePreview(); },
      selectJob, queuePhotoImport, importFiles: handleFiles, save: scheduleSessionSave,
      async replaceProject(data) {
        clearTimeout(sessionSaveDebounce);
        await sessionSaveInFlight;
        await SessionStore.replaceSession(data.jobs, {
          activePresetId: data.activePresetId, activeJobId: data.activeJobId || data.jobs[0]?.id,
          jobIds: data.jobs.map(job => job.id), projectPresets: data.presets, output: data.output,
        }, state.persistOriginals);
        exitCollageMode();
        CollageStudio.restore(null);
        CollageStudio.restoreTemplates(data.collageTemplates || []);
        state.jobs = data.jobs;
        if (data.presetBundle) Storage.importPresetBundle(data.presetBundle);
        state.presets = withInstantCatalog(data.presets, data.jobs);
        for (const preset of data.presets.filter(p => p.isCustom)) Storage.saveCustomPreset(preset);
        if (data.output) Object.assign(state, { exportFormat: data.output.format, exportQuality: data.output.quality, exportLongEdge: data.output.longEdge, exportFilenameTemplate: data.output.filenameTemplate });
        state.pickFilter = 'all';
        state.activePresetId = data.activePresetId;
        state.activeJobId = data.activeJobId || data.jobs[0]?.id;
        state.selectedJobIds = new Set(state.activeJobId ? [state.activeJobId] : []);
        state.undoStack = []; state.redoStack = []; updateHistoryButtons();
        state.customStickers = data.customStickers || [];
        for (const job of state.jobs) queuePhotoImport(job);
        for (const asset of state.customStickers) await SessionStore.saveSticker(asset);
        renderPresetGrid(); renderStickerGrid();
        if (state.activeJobId) selectJob(state.activeJobId);
        updateEmptyState(); await doSaveSession();
        if (data.collageBook) {
          CollageStudio.restore(data.collageBook, true);
        } else if (data.collage?.layout) {
          enterCollageMode(data.collage.layout);
          state.collageCells = data.collage.cells; state.collageStyle = data.collage.style;
          setVal('collage-title-input', data.collage.title || '');
          setVal('collage-subtitle-input', data.collage.subtitle || '');
          syncCollageStyleControls(); updateSlotList(); scheduleCollagePreview();
          CollageStudio.restore({pages:[{layout:state.collageLayout,cells:state.collageCells,style:state.collageStyle,title:data.collage.title,subtitle:data.collage.subtitle}],index:0},true);
        }
        clearTimeout(sessionSaveDebounce);
        await doSaveSession();
      },
    });
    setupHorizontalScrolling();
    updateEmptyState();
    sessionRestore = initSession();
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 上传
  // ══════════════════════════════════════════════════════════════════════════
  function setupUpload() {
    const zone  = document.getElementById('upload-zone');
    const input = document.getElementById('file-input');
    const emptyBtn = document.getElementById('btn-empty-upload');

    zone.addEventListener('click', () => input.click());
    emptyBtn && emptyBtn.addEventListener('click', () => input.click());
    document.getElementById('btn-info-upload').addEventListener('click', () => input.click());
    document.getElementById('btn-filmstrip-upload').addEventListener('click', () => input.click());

    zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('drag-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
    zone.addEventListener('drop', e => {
      e.preventDefault();
      zone.classList.remove('drag-over');
      handleFiles([...e.dataTransfer.files]);
    });

    input.addEventListener('change', () => {
      handleFiles([...input.files]);
      input.value = '';
    });
  }

  async function handleFiles(files, { fillLayoutSlots = true } = {}) {
    const imageFiles = files.filter(f => f.type.startsWith('image/') || /\.(heic|heif|tiff?)$/i.test(f.name));
    if (!imageFiles.length) { showToast('未检测到图片文件', 'warn'); return; }

    await sessionRestore;
    const slots = Math.max(0, MAX_PHOTOS - state.jobs.length);
    if (!slots) { showToast(`最多支持 ${MAX_PHOTOS} 张照片`, 'warn'); return; }
    const truncated = imageFiles.length > slots;
    imageFiles.splice(slots);

    const selectedPreset = activePreset();
    const instantPreset = !state.jobs.length && selectedPreset?.instantFormat ? selectedPreset.id : null;
    const imported = [];
    for (const file of imageFiles) {
      const job = {
        id: uid(),
        file,
        exif: {},
        presetId: instantPreset,
        preserveSourceRatio: !instantPreset,
        overrides: { location: '', camera: '', film: '', date: '' },
        borderOverrides: {},
        infoOverrides: {},
        stickers: [],
        thumbUrl: null,
        status: 'idle',
      };
      state.jobs.push(job);
      imported.push(job);

      // 持久化：先保存文件二进制
      if (state.persistOriginals) {
        SessionStore.saveFile(job.id, file)
          .then(updateStorageUsage)
          .catch(e => showToast(`原图本机保存失败：${e.message}`, 'warn'));
      }

      queuePhotoImport(job, true);
    }

    if (!state.activeJobId) selectJob(state.jobs[0].id);
    else updateFilmstrip();
    updateEmptyState();
    if (state.layoutEditing && fillLayoutSlots) CreativeTools.importLayoutPhotos(imported);
    if (truncated) showToast(`最多支持 ${MAX_PHOTOS} 张，已添加前 ${imageFiles.length} 张`, 'warn');
    else if (!window.matchMedia('(max-width: 768px)').matches) showToast(`已添加 ${imageFiles.length} 张照片`);
    if (state.jobs.length > 1) {
      document.getElementById('btn-sync-edits')?.classList.add('sync-attention');
      setTimeout(() => document.getElementById('btn-sync-edits')?.classList.remove('sync-attention'), 4500);
    }
    return imported;
  }

  function closestPreset(ratio) {
    let best = null;
    let distance = Infinity;
    for (const preset of state.presets) {
      const candidate = preset.thumb?.photoRatio;
      if (!(candidate > 0) || preset.autoMatch === false || preset.enforcePhotoRatio === false || preset.border?.film) continue;
      const error = Math.abs(Math.log(candidate / ratio));
      if (error < distance) {
        distance = error;
        best = preset;
      }
    }
    return best || activePreset();
  }

  function queuePhotoImport(job, readExif = false) {
    const pending = photoImportQueue.then(async () => {
      if (!state.jobs.includes(job)) return;
      try {
        const image = await ImageDecoder.load(job.file);
        const thumb = ImageDecoder.downsample(image, 120).toDataURL('image/jpeg', 0.8);
        const exif = readExif ? await ExifReader.read(job.file) : job.exif;
        if (!state.jobs.includes(job)) return;
        job.sourceWidth = image.naturalWidth;
        job.sourceHeight = image.naturalHeight;
        job.sourceRatio = job.sourceWidth / job.sourceHeight;
        job.presetId ??= closestPreset(job.sourceRatio)?.id;
        job.thumbUrl = thumb;
        job.exif = exif || {};
        if (job === activeJob()) selectJob(job.id);
        else updateFilmstrip();
        scheduleSessionSave();
      } catch (e) {
        if (!state.jobs.includes(job)) return;
        job.status = 'error';
        updateFilmstrip();
        if (job === activeJob()) editorUI.refreshFrameLayers?.();
        showToast(`${job.file.name} 无法解码：${e.message}`, 'error');
      }
    });
    photoImportQueue = pending;
    pendingPhotoImports.set(job, pending);
    pending.then(() => pendingPhotoImports.delete(job));
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 胶片条
  // ══════════════════════════════════════════════════════════════════════════
  function setupFilmstrip() {
    const strip = document.getElementById('filmstrip');
    const bar = document.getElementById('filmstrip-bar');
    const toggle = document.getElementById('btn-mobile-filmstrip');
    const setExpanded = open => {
      bar.classList.toggle('is-expanded', open);
      toggle.setAttribute('aria-expanded', String(open));
    };
    toggle.addEventListener('click', event => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      setExpanded(open);
      if (!open) return;
      const current = strip.querySelector('.strip-item.active:not([hidden])');
      current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (event.detail === 0) (current || document.getElementById('btn-filmstrip-upload')).focus({ preventScroll: true });
    });
    bar.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || toggle.getAttribute('aria-expanded') !== 'true' ||
          !window.matchMedia('(max-width: 768px)').matches) return;
      event.stopPropagation();
      setExpanded(false);
      toggle.focus({ preventScroll: true });
    });
    strip.addEventListener('contextmenu', e => { if (e.ctrlKey || e.metaKey) e.preventDefault(); });
    const move = delta => {
      const visible = state.jobs.filter(job => !state.pickFilter || state.pickFilter === 'all' || (job.pick || 'pending') === state.pickFilter);
      const index = visible.findIndex(job => job.id === state.activeJobId);
      const target = visible[index + delta];
      if (target) selectJob(target.id);
    };
    document.getElementById('filmstrip-prev').addEventListener('click', () => move(-1));
    document.getElementById('filmstrip-next').addEventListener('click', () => move(1));
    strip.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      move(e.key === 'ArrowLeft' ? -1 : 1);
      strip.querySelector('.strip-item.active')?.focus({ preventScroll: true });
    });
  }

  function createFilmstripItem(job) {
    const item = document.createElement('div');
    item.className = 'strip-item';
    item.dataset.id = job.id;
    item.tabIndex = 0;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-label', job.file.name);

    const del = document.createElement('button');
    del.className = 'strip-del';
    del.textContent = '×';
    del.title = '移除';
    del.setAttribute('aria-label', `移除 ${job.file.name}`);
    del.addEventListener('click', e => { e.stopPropagation(); removeJob(job.id); });
    item.appendChild(del);

    // Ctrl+点击在 macOS 上可能只派发 pointerdown 和 contextmenu。
    item.addEventListener('pointerdown', e => {
      if (e.button === 0 && (e.ctrlKey || e.metaKey || e.shiftKey)) {
        e.preventDefault();
        handleFilmstripSelection(e, job.id);
      }
    });
    item.addEventListener('click', e => {
      if (e.detail && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
      handleFilmstripSelection(e, job.id);
    });
    item.addEventListener('keydown', e => {
      if (e.target === item && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        handleFilmstripSelection(e, job.id);
      }
    });
    return item;
  }

  function updateFilmstrip() {
    const strip = document.getElementById('filmstrip');
    const items = new Map([...strip.children].map(item => [item.dataset.id, item]));
    const visible = state.jobs.filter(job => !state.pickFilter || state.pickFilter === 'all' || (job.pick || 'pending') === state.pickFilter);
    const activeIndex = visible.findIndex(job => job.id === state.activeJobId);
    const bar = document.getElementById('filmstrip-bar');
    const toggle = document.getElementById('btn-mobile-filmstrip');
    const photoCount = state.jobs.length;
    bar.hidden = !photoCount || state.layoutEditing;
    toggle.hidden = bar.hidden;
    if (bar.hidden) {
      bar.classList.remove('is-expanded');
      toggle.setAttribute('aria-expanded', 'false');
    }
    toggle.setAttribute('aria-label', `照片列表，${photoCount} 张`);
    document.getElementById('mobile-photo-count').textContent = photoCount;
    document.getElementById('filmstrip-prev').disabled = activeIndex <= 0;
    document.getElementById('filmstrip-next').disabled = activeIndex >= visible.length - 1;

    state.jobs.forEach(job => {
      const existing = items.get(job.id);
      const item = existing || createFilmstripItem(job);
      items.delete(job.id);
      const isActive = job.id === state.activeJobId;
      const isSelected = state.selectedJobIds.has(job.id);
      item.classList.toggle('active', isActive);
      item.dataset.pick = job.pick || 'pending';
      item.hidden = state.pickFilter && state.pickFilter !== 'all' && (job.pick || 'pending') !== state.pickFilter;
      item.classList.toggle('multi-selected', isSelected && state.selectedJobIds.size > 1);
      item.classList.toggle('strip-item-loading', !job.thumbUrl);
      item.setAttribute('aria-selected', String(isSelected));
      item.title = job.status === 'error' ? `${job.file.name} · 无法解码`
        : `${job.file.name} · ${isActive ? '当前同步样板' : 'Ctrl/⌘ 点击多选；Shift 点击连续选择'}`;
      if (job.thumbUrl && !item.querySelector('img')) {
        const img = document.createElement('img');
        img.src = job.thumbUrl;
        img.alt = '';
        item.prepend(img);
      }
      if (!existing) strip.appendChild(item);
    });
    for (const item of items.values()) item.remove();

    const counter = document.getElementById('photo-count');
    if (counter) counter.textContent = state.jobs.length > 1 ? `${state.jobs.length} 张` : '';
  }

  function handleFilmstripSelection(event, jobId) {
    const additive = event.ctrlKey || event.metaKey;
    const range = event.shiftKey;
    if (!additive && !range) {
      state.selectedJobIds.clear();
      selectJob(jobId);
      return;
    }

    // 多选只改变“同步目标”，不改变当前样板/活动照片。
    const anchorId = state.selectionAnchorId || state.activeJobId || jobId;
    if (range) {
      const anchorIndex = state.jobs.findIndex(j => j.id === anchorId);
      const targetIndex = state.jobs.findIndex(j => j.id === jobId);
      if (anchorIndex >= 0 && targetIndex >= 0) {
        if (!additive) state.selectedJobIds.clear();
        const [start, end] = anchorIndex < targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex];
        state.jobs.slice(start, end + 1).forEach(j => state.selectedJobIds.add(j.id));
      }
    } else if (jobId !== state.activeJobId) {
      if (state.selectedJobIds.has(jobId)) state.selectedJobIds.delete(jobId);
      else state.selectedJobIds.add(jobId);
    }

    // 样板始终包含在选择中，避免用户误以为同步源也会被覆盖。
    if (state.activeJobId) state.selectedJobIds.add(state.activeJobId);
    updateFilmstrip();
  }

  function selectJob(id) {
    if (state.borderResizeMode && state.activeJobId !== id) exitBorderResizeMode();
    if (state.activeJobId !== id) CanvasRenderer.setLastLayout(null);
    state.activeJobId = id;
    state.selectedStickerId = null;
    state.selectionAnchorId = id;
    const job = activeJob();

    if (job?.presetId) state.activePresetId = job.presetId;
    filterAndRenderCards();

    // Single selection
    if (!state.selectedJobIds.has(id)) {
      state.selectedJobIds.clear();
      state.selectedJobIds.add(id);
    }

    updateFilmstrip();
    document.querySelector('#filmstrip .active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (job) {
      fillInfoForm(job);
      fillBorderForm(activePreset(), job);
    }
    updateCropButton();
    syncStickerInspector();
    if (!state.layoutEditing) editorUI.refreshFrameLayers?.();
    schedulePreview();
  }

  function removeJob(id) {
    const index = state.jobs.findIndex(job => job.id === id);
    state.jobs = state.jobs.filter(job => job.id !== id);
    CreativeTools.photosChanged();
    state.selectedJobIds.delete(id);
    SessionStore.deleteJob(id).catch(e => console.warn('删除记录失败', e));
    if (state.activeJobId === id) {
      state.selectedJobIds.clear();
      const next = state.jobs[Math.min(index, state.jobs.length - 1)];
      if (next) selectJob(next.id);
      else {
        state.activeJobId = state.selectionAnchorId = null;
        clearPreview();
      }
    }
    updateFilmstrip();
    updateEmptyState();
    scheduleSessionSave();
    updateStorageUsage();
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 预设网格
  // ══════════════════════════════════════════════════════════════════════════
  function renderPresetGrid() {
    renderCategoryFilter();
    filterAndRenderCards();
  }

  function withInstantCatalog(savedPresets, jobs) {
    const current = new Map(Storage.allPresets().filter(preset => preset.instantFormat && !preset.isCustom)
      .map(preset => [preset.id, preset]));
    const oldTextDefaults = new Map();
    const upgraded = savedPresets.map(saved => {
      const preset = current.get(saved.id);
      if (!preset) return saved;
      current.delete(saved.id);
      if (saved.isCustom) return saved;
      const upgradedPaper = InstantFrames.upgradeWhitePaper(saved, preset);
      const compatible = saved.instantFormat ? upgradedPaper
        : { ...preset, ...upgradedPaper, category: preset.category, instantFormat: preset.instantFormat, border: { ...preset.border, ...upgradedPaper.border } };
      if (preset.category === 'polaroid' && saved.infoBar?.enabled === false && Object.keys(saved.infoBar).length === 1) {
        oldTextDefaults.set(saved.id, { enabled: false });
        return { ...compatible, infoBar: preset.infoBar };
      }
      if (saved.id === 'polaroid-classic' && saved.infoBar?.subtitleTemplate === '{date}') {
        oldTextDefaults.set(saved.id, { subtitleTemplate: '{date}' });
        return { ...compatible, infoBar: { ...saved.infoBar, subtitleTemplate: preset.infoBar.subtitleTemplate } };
      }
      return compatible;
    });
    for (const job of jobs) {
      const defaults = oldTextDefaults.get(job.presetId);
      if (!defaults || !job.infoOverrides) continue;
      for (const [key, value] of Object.entries(defaults)) {
        if (job.infoOverrides[key] === value) delete job.infoOverrides[key];
      }
    }
    return [...upgraded, ...current.values()];
  }

  function renderCategoryFilter() {
    const container = document.getElementById('category-filter');
    if (!container) return;
    container.innerHTML = '';
    const categories = [
      { id: 'all', label: '全部' },
      ...window.PRESET_CATEGORIES.filter(cat => InstantFrames.subsets[cat.id]),
      { id: 'recommended', label: '适合当前' },
      { id: 'favorites', label: '收藏' },
      { id: 'recent', label: '最近使用' },
      ...window.PRESET_CATEGORIES.filter(cat => cat.id !== 'all' && !InstantFrames.subsets[cat.id]),
    ];
    categories.forEach(cat => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat-btn' + (cat.id === state.activeCategory ? ' active' : '');
      btn.textContent = cat.label;
      btn.dataset.cat = cat.id;
      btn.setAttribute('aria-pressed', String(cat.id === state.activeCategory));
      btn.addEventListener('click', () => {
        state.activeCategory = cat.id;
        state.instantFormat = '';
        container.querySelectorAll('.cat-btn').forEach(button => {
          const active = button === btn;
          button.classList.toggle('active', active);
          button.setAttribute('aria-pressed', String(active));
        });
        renderInstantFormats();
        filterAndRenderCards();
        document.getElementById('preset-grid').scrollLeft = 0;
        document.getElementById('film-catalog').scrollLeft = 0;
      });
      container.appendChild(btn);
    });
    renderInstantFormats();
  }

  function renderInstantFormats() {
    const container = document.getElementById('instant-format-filter');
    const formats = InstantFrames.subsets[state.activeCategory];
    container.hidden = !formats;
    if (!formats) return;
    container.replaceChildren(...['', ...formats].map(format => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cat-btn';
      button.dataset.instantFormat = format;
      button.textContent = InstantFrames.label(format) || '全部规格';
      const selected = format === state.instantFormat;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
      button.addEventListener('click', () => {
        state.instantFormat = format;
        for (const chip of container.children) {
          const active = chip === button;
          chip.classList.toggle('active', active);
          chip.setAttribute('aria-pressed', String(active));
        }
        filterAndRenderCards();
        document.getElementById('preset-grid').scrollLeft = 0;
      });
      return button;
    }));
  }

  function filterAndRenderCards() {
    const grid = document.getElementById('preset-grid');
    if (!grid) return;
    const filmCategory = state.activeCategory === 'film-frame';
    const query = state.presetQuery.trim().toLowerCase();
    const filmSearchMatch = state.activeCategory === 'all' && Boolean(query) && FilmStocks.search(query).length > 0;
    document.getElementById('film-frame-panel').hidden = !(filmCategory || filmSearchMatch);
    grid.hidden = filmCategory;
    if (filmCategory || filmSearchMatch) {
      fillFilmFrameEditor();
      renderFilmCatalog();
    }
    if (filmCategory) return;
    grid.innerHTML = '';

    let list;
    if (state.activeCategory === 'collage') {
      // 拼图分类：显示 COLLAGE_LAYOUTS
      list = window.COLLAGE_LAYOUTS || [];
    } else {
      list = state.presets;
      if (state.activeCategory !== 'all') {
        if (state.activeCategory === 'favorites') {
          list = list.filter(p => Storage.isFavorite(p.id));
        } else if (state.activeCategory === 'recent') {
          const order = Storage.getRecentIds();
          list = list.filter(p => order.includes(p.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        } else if (state.activeCategory === 'recommended') {
          const ratio = activePhotoRatio();
          list = ratio ? list.filter(p => Math.abs((p.thumb?.photoRatio || 1) - ratio) / ratio < 0.23) : list.slice(0, 8);
        } else if (state.activeCategory === 'custom') {
          list = list.filter(p => p.isCustom);
        } else {
          list = list.filter(p => p.category === state.activeCategory);
        }
      }
    }

    if (InstantFrames.subsets[state.activeCategory] && state.instantFormat) {
      list = list.filter(preset => preset.instantFormat === state.instantFormat);
    }

    if (query) {
      const searchTokens = query.split(/\s+/);
      list = list.filter(p => {
        const ratio = formatRatio(p.thumb?.photoRatio || 1);
        const terms = `${Storage.getDisplayName(p)} ${p.searchTerms || ''} ${p.category || ''} ${ratio}`.toLowerCase();
        return searchTokens.every(token => terms.includes(token));
      });
    }

    const thumbnail = window.matchMedia('(max-width: 768px)').matches ? activeJob()?.thumbUrl : null;
    list.forEach(preset => {
      const card = buildPresetCard(preset, thumbnail);
      grid.appendChild(card);
    });

    if (list.length === 0 && !filmSearchMatch) {
      grid.innerHTML = '<p class="preset-empty">此分类暂无预设</p>';
    }
    grid.hidden = list.length === 0 && filmSearchMatch;
  }

  function activeFilmFrame() {
    const job = activeJob();
    if (!job) return null;
    return { ...activePreset()?.border, ...job.borderOverrides }.film || null;
  }

  function fillFilmFrameEditor() {
    const film = activeFilmFrame();
    const editor = document.getElementById('film-frame-editor');
    editor.hidden = !film;
    if (!film) return;
    const stock = FilmStocks.get(film.stockId);
    document.getElementById('film-active-stock').textContent = stock?.name || '自定义胶卷';
    editor.querySelectorAll('[data-film-field]').forEach(control => {
      const field = control.dataset.filmField;
      control.value = field === 'holeColor' ? FilmFrame.holeColor(film) : film[field] ?? '';
    });
    document.getElementById('film-frame-hole-color-row').hidden = film.format !== '135';
    for (const option of document.getElementById('film-frame-format').options) {
      option.disabled = Boolean(stock && !stock.formats.includes(option.value));
    }
  }

  function renderFilmCatalog() {
    const format = document.getElementById('film-catalog-format').value;
    const type = document.getElementById('film-catalog-type').value;
    const film = activeFilmFrame();
    const stocks = FilmStocks.search(state.presetQuery, format, type);
    const fragment = document.createDocumentFragment();
    for (const stock of stocks) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'film-stock-card';
      card.dataset.stock = stock.id;
      card.setAttribute('aria-pressed', String(film?.stockId === stock.id && (!format || film.format === format)));
      const icon = document.createElement('span');
      icon.className = 'film-stock-icon';
      icon.dataset.format = format || stock.formats[0];
      icon.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = stock.name;
      const detail = document.createElement('small');
      detail.textContent = `${stock.formats.join(' / ')} · ${FilmStocks.types[stock.type]}`;
      label.append(name, detail);
      card.append(icon, label);
      fragment.appendChild(card);
    }
    document.getElementById('film-catalog').replaceChildren(fragment);
    document.getElementById('film-catalog-count').textContent = stocks.length
      ? `${stocks.length} 款胶卷` : '没有匹配的胶卷。试试其他关键词或调整筛选条件。';
  }

  function setFilmFrame(film) {
    const job = activeJob();
    if (!job) return false;
    job.borderOverrides = { ...job.borderOverrides, film };
    schedulePreview();
    return true;
  }

  function applyFilmStock(stock) {
    if (state.layoutEditing) {
      const target = CreativeTools.framePresetTarget();
      if (!target) { showToast('先点选要套边框的照片图层。', 'warn'); return; }
      if (target !== activeJob()) selectJob(target.id);
      CreativeTools.usePhotoFrame(target.id);
    }
    if (!activeJob()) { showToast('请先上传照片', 'warn'); return; }
    const current = activeFilmFrame();
    const preferred = document.getElementById('film-catalog-format').value || current?.format;
    const format = stock.formats.includes(preferred) ? preferred : stock.formats[0];
    recordHistory('套用胶片边框');
    const defaults = FilmFrame.defaults(stock.id, format);
    setFilmFrame({ ...defaults, ...current, stockId: defaults.stockId, format });
    fillFilmFrameEditor();
    renderFilmCatalog();
    document.getElementById('film-frame-editor').scrollIntoView({ block: 'nearest' });
  }

  function setupFilmFrames() {
    const typeSelect = document.getElementById('film-catalog-type');
    for (const [value, label] of Object.entries(FilmStocks.types)) {
      typeSelect.add(new Option(label, value));
    }
    for (const id of ['film-catalog-type', 'film-catalog-format']) {
      document.getElementById(id).addEventListener('change', renderFilmCatalog);
    }
    document.getElementById('film-catalog').addEventListener('click', event => {
      const stock = FilmStocks.get(event.target.closest('[data-stock]')?.dataset.stock);
      if (stock) applyFilmStock(stock);
    });
    document.getElementById('film-frame-remove').addEventListener('click', () => {
      if (!activeFilmFrame()) return;
      recordHistory('移除胶片边框');
      setFilmFrame(null);
      fillFilmFrameEditor();
      renderFilmCatalog();
    });

    const editor = document.getElementById('film-frame-editor');
    let editTarget = null;
    editor.addEventListener('focusout', () => { editTarget = null; });
    editor.addEventListener('input', event => {
      const field = event.target.dataset.filmField;
      const current = activeFilmFrame();
      if (!field || !current || current[field] === event.target.value) return;
      if (event.target !== editTarget || event.target.tagName === 'SELECT') recordHistory('修改胶片边框');
      editTarget = event.target;
      setFilmFrame({ ...current, [field]: event.target.value, ...(field === 'style' ? { colorPalette: null } : {}) });
      if (field === 'format') {
        fillFilmFrameEditor();
        renderFilmCatalog();
      }
    });
  }

  function buildPresetCard(preset, thumbnail) {
    const card = document.createElement('div');
    const isCollage = preset.isCollage;
    card.className = 'preset-card' + (preset.id === state.activePresetId ? ' active' : '');
    card.dataset.id = preset.id;
    if (preset.instantFormat) {
      card.title = preset.licensedReference ? `${preset.edition} · 灵感版` : preset.edition;
    }
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `使用预设 ${Storage.getDisplayName(preset)}`);

    // SVG 缩略图
    const svg = isCollage ? buildCollageSVG(preset) : buildPresetSVG(preset, thumbnail);
    card.appendChild(svg);

    // ── 名称（支持双击重命名） ────────────────────────────────────────────
    const nameEl = document.createElement('span');
    nameEl.className = 'preset-name';
    nameEl.textContent = Storage.getDisplayName(preset);
    nameEl.title = preset.instantFormat ? `${card.title} · 双击重命名` : '双击重命名';
    nameEl.addEventListener('dblclick', e => {
      e.stopPropagation();
      startRename(preset, nameEl);
    });
    card.appendChild(nameEl);

    const meta = document.createElement('div');
    meta.className = 'preset-meta';
    const ratio = document.createElement('span');
    ratio.className = 'preset-ratio';
    ratio.textContent = isCollage ? `${preset.cells?.length || 0} 格` : formatRatio(preset.thumb?.photoRatio || 1);
    meta.appendChild(ratio);
    const sourceRatio = activePhotoRatio();
    if (!isCollage && sourceRatio && Math.abs((preset.thumb?.photoRatio || 1) - sourceRatio) / sourceRatio < 0.12) {
      const recommended = document.createElement('span');
      recommended.className = 'preset-recommended';
      recommended.textContent = '匹配';
      meta.appendChild(recommended);
    }
    card.appendChild(meta);

    const favorite = document.createElement('button');
    favorite.type = 'button';
    favorite.className = 'preset-favorite-btn' + (Storage.isFavorite(preset.id) ? ' active' : '');
    favorite.textContent = Storage.isFavorite(preset.id) ? '★' : '☆';
    favorite.title = Storage.isFavorite(preset.id) ? '取消收藏' : '收藏';
    favorite.setAttribute('aria-label', favorite.title);
    favorite.addEventListener('click', e => {
      e.stopPropagation();
      Storage.toggleFavorite(preset.id);
      filterAndRenderCards();
    });
    card.appendChild(favorite);

    if (preset.isCustom) {
      const tag = document.createElement('span');
      tag.className = 'preset-tag-custom';
      tag.textContent = '自定义';
      card.appendChild(tag);
    }

    // ── 操作菜单（悬停时显示） ────────────────────────────────────────────
    const menuBtn = document.createElement('button');
    menuBtn.className = 'preset-menu-btn';
    menuBtn.innerHTML = '…';
    menuBtn.title = '更多操作';
    menuBtn.addEventListener('click', e => {
      e.stopPropagation();
      showPresetMenu(e, preset, nameEl, card);
    });
    card.appendChild(menuBtn);

    card.addEventListener('click', () => selectPreset(preset.id));
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectPreset(preset.id); }
    });
    return card;
  }

  /** 弹出预设操作菜单 */
  function showPresetMenu(e, preset, nameEl, card) {
    closeContextMenu();
    const menu = document.createElement('div');
    menu.className = 'ctx-menu';

    const addItem = (label, fn) => {
      const item = document.createElement('button');
      item.className = 'ctx-item';
      item.textContent = label;
      item.addEventListener('click', () => { closeContextMenu(); fn(); });
      menu.appendChild(item);
    };

    addItem('✏️ 重命名', () => startRename(preset, nameEl));
    addItem(preset.isCustom ? '🗑 删除预设' : '🙈 隐藏预设', () => {
      const label = Storage.getDisplayName(preset);
      if (!confirm(`${preset.isCustom ? '删除' : '隐藏'}预设「${label}」？`)) return;
      if (preset.isCustom) {
        Storage.deleteCustomPreset(preset.id);
      } else {
        Storage.hidePreset(preset.id);
      }
      state.presets = Storage.allPresets();
      renderPresetGrid();
    });

    document.body.appendChild(menu);
    // 定位到按钮附近
    const rect = e.currentTarget.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - 8)) + 'px';

    // 点击其他地方关闭
    const outsideClick = ev => {
      if (!menu.contains(ev.target)) closeContextMenu();
    };
    setTimeout(() => document.addEventListener('click', outsideClick), 0);
    menu._outsideClick = outsideClick;
    menu._id = 'ctx-menu';
  }

  function closeContextMenu() {
    const old = document.querySelector('.ctx-menu');
    if (old) {
      if (old._outsideClick) document.removeEventListener('click', old._outsideClick);
      old.remove();
    }
  }

  /** 内联重命名 */
  function startRename(preset, nameEl) {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'preset-rename-input';
    input.value = Storage.getDisplayName(preset);
    input.maxLength = 30;

    const commit = () => {
      const newName = input.value.trim();
      if (newName && newName !== preset.name) {
        Storage.setNameOverride(preset.id, newName);
        if (preset.isCustom) {
          // 同时更新 localStorage 中的 name 字段
          preset.name = newName;
          Storage.saveCustomPreset(preset);
        }
      }
      state.presets = Storage.allPresets();
      // 更新卡片显示名称
      nameEl.textContent = Storage.getDisplayName(preset);
      input.replaceWith(nameEl);
    };

    input.addEventListener('blur',  commit);
    input.addEventListener('keydown', ev => {
      if (ev.key === 'Enter')  { ev.preventDefault(); commit(); }
      if (ev.key === 'Escape') { ev.preventDefault(); input.replaceWith(nameEl); }
    });

    nameEl.replaceWith(input);
    input.focus();
    input.select();
  }

  /** 为拼图预设生成 SVG 缩略图 */
  function buildCollageSVG(preset) {
    const W = 80, H = 56;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const pad = 3;
    const svgW = W - pad * 2, svgH = H - pad * 2;
    const cRatio = preset.outputRatio || 1;

    let frameW, frameH;
    if (cRatio >= svgW / svgH) { frameW = svgW; frameH = svgW / cRatio; }
    else                        { frameH = svgH; frameW = svgH * cRatio; }
    const fx = pad + (svgW - frameW) / 2;
    const fy = pad + (svgH - frameH) / 2;

    // 外框
    const bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('x', fx); bg.setAttribute('y', fy);
    bg.setAttribute('width', frameW); bg.setAttribute('height', frameH);
    bg.setAttribute('fill', preset.border?.color || '#FFFFFF');
    bg.setAttribute('rx', 1);
    svg.appendChild(bg);

    // border 减去后的 photo area
    const b = preset.border || {};
    const shorter = Math.min(frameW, frameH);
    const bL = shorter * (b.left   || 0.04);
    const bT = shorter * (b.top    || 0.04);
    const bR = shorter * (b.right  || 0.04);
    const hasInfo = preset.infoBar?.enabled !== false && Boolean(
      (preset.infoBar?.titleTemplate || '').trim() || (preset.infoBar?.subtitleTemplate || '').trim()
    );
    const bB = shorter * (!hasInfo ? (b.top ?? 0.04) : (b.bottom ?? 0.18));
    const paX = fx + bL, paY = fy + bT;
    const paW = frameW - bL - bR, paH = frameH - bT - bB;

    // 各 cell
    (preset.cells || []).forEach(cell => {
      const r = document.createElementNS(ns, 'rect');
      r.setAttribute('x', paX + cell.x * paW);
      r.setAttribute('y', paY + cell.y * paH);
      r.setAttribute('width',  Math.max(1, cell.w * paW - 0.5));
      r.setAttribute('height', Math.max(1, cell.h * paH - 0.5));
      r.setAttribute('fill', '#C0BAB0');
      r.setAttribute('rx', 0.5);
      svg.appendChild(r);
    });
    return svg;
  }

  let presetApertureId = 0;

  function buildPresetSVG(preset, thumbnail) {
    const W = 80, H = 56; // SVG 视口
    const b = preset.border;
    const ratio = preset.thumb.photoRatio || 1;

    // 计算 SVG 内的照片区域
    // 以 SVG 视口为画布，border 是相对于照片短边
    // 先算最大照片区域，然后加边框
    const padH = 4; // 给 SVG 留一点 padding
    const padW = 4;
    const availW = W - padW * 2;
    const availH = H - padH * 2;

    // 假设边框比例（相对短边），大致估算
    const bL = b.left  ?? 0.05;
    const bR = b.right ?? 0.05;
    const bT = b.top   ?? 0.05;
    const bB = b.bottom ?? 0.22;

    // 对于 SVG 展示，用画布比例反算照片区域
    // canvas_w / canvas_h = (photo_w + 2*shorter*bLR) / (photo_h + shorter*(bT+bB))
    // 先简单：以 availW x availH 按 canvasRatio 缩放
    const shorter = ratio >= 1 ? 1 : ratio; // 归一化 shorter
    const photoW_norm = ratio >= 1 ? ratio : 1;
    const photoH_norm = ratio >= 1 ? 1 : 1 / ratio;
    const shorterNorm = Math.min(photoW_norm, photoH_norm);
    const cW = photoW_norm + (bL + bR) * shorterNorm;
    const cH = photoH_norm + (bT + bB) * shorterNorm;
    const cRatio = cW / cH;

    let svgW, svgH;
    if (cRatio > availW / availH) {
      svgW = availW;
      svgH = availW / cRatio;
    } else {
      svgH = availH;
      svgW = availH * cRatio;
    }

    const offX = padW + (availW - svgW) / 2;
    const offY = padH + (availH - svgH) / 2;

    const bLpx = svgW * (bL * shorterNorm / cW);
    const bRpx = svgW * (bR * shorterNorm / cW);
    const bTpx = svgH * (bT * shorterNorm / cH);
    const bBpx = svgH * (bB * shorterNorm / cH);

    const photoX = offX + bLpx;
    const photoY = offY + bTpx;
    const pW = svgW - bLpx - bRpx;
    const pH = svgH - bTpx - bBpx;

    const bgColor   = b.color || '#FFFFFF';
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('xmlns', ns);

    // 外框 + 背景
    const outer = document.createElementNS(ns, 'rect');
    outer.setAttribute('x', offX); outer.setAttribute('y', offY);
    outer.setAttribute('width', svgW); outer.setAttribute('height', svgH);
    outer.setAttribute('fill', bgColor);
    outer.setAttribute('rx', 1);
    const artwork = b.instant && InstantFrames.thumbnail(b, svgW, svgH, {
      x: bLpx, y: bTpx, width: pW, height: pH,
    }, preset.instantFormat);
    if (artwork) {
      const image = document.createElementNS(ns, 'image');
      image.setAttribute('x', offX);
      image.setAttribute('y', offY);
      image.setAttribute('width', svgW);
      image.setAttribute('height', svgH);
      image.setAttribute('preserveAspectRatio', 'none');
      image.setAttribute('href', artwork);
      svg.appendChild(image);
    } else {
      svg.appendChild(outer);
    }

    // 照片占位（渐变灰）
    const round = b.instant?.opening === 'round';
    const photo = document.createElementNS(ns, round ? 'circle' : 'rect');
    if (round) {
      const opening = InstantFrames.aperture(photoX, photoY, pW, pH);
      photo.setAttribute('cx', opening.x);
      photo.setAttribute('cy', opening.y);
      photo.setAttribute('r', opening.radius);
    } else {
      photo.setAttribute('x', photoX); photo.setAttribute('y', photoY);
      photo.setAttribute('width', Math.max(pW, 1)); photo.setAttribute('height', Math.max(pH, 1));
      photo.setAttribute('rx', b.instant?.whiteStock ? (b.radius || 0) * Math.min(pW, pH) : 0.5);
    }
    photo.setAttribute('fill', '#C8C4BC');
    svg.appendChild(photo);
    if (thumbnail) {
      const image = document.createElementNS(ns, 'image');
      image.setAttribute('class', 'preset-photo-preview');
      image.setAttribute('x', photoX);
      image.setAttribute('y', photoY);
      image.setAttribute('width', Math.max(pW, 1));
      image.setAttribute('height', Math.max(pH, 1));
      image.setAttribute('preserveAspectRatio', 'xMidYMid slice');
      image.setAttribute('href', thumbnail);
      if (round) {
        const clip = document.createElementNS(ns, 'clipPath');
        clip.id = `instant-aperture-${++presetApertureId}`;
        clip.appendChild(photo.cloneNode());
        svg.appendChild(clip);
        image.setAttribute('clip-path', `url(#${clip.id})`);
      }
      svg.appendChild(image);
    }

    // 文字指示线（仅当有 infoBar 时）
    if (preset.infoBar?.enabled && bBpx > 4) {
      const lineY = offY + svgH - bBpx * 0.45;
      const line1 = document.createElementNS(ns, 'rect');
      line1.setAttribute('x', offX + svgW * 0.25); line1.setAttribute('y', lineY - 1);
      line1.setAttribute('width', svgW * 0.5); line1.setAttribute('height', 1);
      line1.setAttribute('fill', '#AAAAAA'); line1.setAttribute('rx', 0.5);
      svg.appendChild(line1);

      const line2 = document.createElementNS(ns, 'rect');
      line2.setAttribute('x', offX + svgW * 0.3); line2.setAttribute('y', lineY + 2.5);
      line2.setAttribute('width', svgW * 0.4); line2.setAttribute('height', 0.8);
      line2.setAttribute('fill', '#BBBBBB'); line2.setAttribute('rx', 0.4);
      svg.appendChild(line2);
    }

    return svg;
  }

  function applyPresetAppearance(job, preset, previousPreset) {
    job.borderOverrides = { ...preset.border };
    if (preset.presetType === 'style') return;
    const overrides = job.infoOverrides || {};
    const previousInfo = previousPreset?.infoBar || {};
    const carried = preset.category === 'polaroid'
      ? ['titleTemplate', 'subtitleTemplate', 'extraLines', 'enabled'].filter(key =>
        overrides[key] !== undefined && overrides[key] !== previousInfo[key])
      : [];
    const manual = CAPTION_TEXT_FIELDS.filter(key => typeof overrides[key] === 'string');
    job.infoOverrides = { ...preset.infoBar, ...pickInfoFields(overrides, [...carried, ...manual]) };
    if (manual.some(key => overrides[key].trim())) job.infoOverrides.enabled = overrides.enabled ?? true;
  }

  function selectPreset(id) {
    const collageLayout = window.COLLAGE_LAYOUTS?.find(layout => layout.id === id);
    if (collageLayout) { CollageFlow.open(collageLayout); return; }
    if (state.layoutEditing) {
      const target = CreativeTools.framePresetTarget();
      if (!target) { showToast('先点选要套边框的照片图层。','warn'); return; }
      if (target !== activeJob()) selectJob(target.id);
    }
    if (id !== state.activePresetId || activeJob()?.preserveSourceRatio) recordHistory('选择预设');
    Storage.recordRecent(id);
    // 边框网格对当前选中的照片生效。
    // 若比例改变，清除旧的裁切数据
    const oldPreset = activePreset();
    state.activePresetId = id;
    const newPreset = activePreset();

    const oldRatio = oldPreset?.thumb?.photoRatio;
    const newRatio = newPreset?.thumb?.photoRatio;
    if (oldRatio !== undefined && newRatio !== undefined &&
        Math.abs(oldRatio - newRatio) > 0.01) {
      const job = activeJob();
      if (job) job.cropRect = null;
    }

    // 若当前在裁切模式中，退出（不保存）
    if (state.cropMode) exitCropMode(false);

    document.querySelectorAll('.preset-card').forEach(c => {
      c.classList.toggle('active', c.dataset.id === id);
    });
    const preset = activePreset();
    const job = activeJob();
    if (job) {
      if (state.layoutEditing) CreativeTools.usePhotoFrame(job.id);
      job.presetId = id;
      job.preserveSourceRatio = Boolean(preset.border?.film);
      if (!job.preserveSourceRatio && job.cropRect) delete job.cropRect.useOwnRatio;
      applyPresetAppearance(job, preset, oldPreset);
      job.frameLayout = null;
      fillInfoForm(job);
      fillBorderForm(preset, job);
    }

    // Apply to all multi-selected jobs
    if (!state.layoutEditing && state.selectedJobIds.size > 1) {
      for (const jid of state.selectedJobIds) {
        if (jid === state.activeJobId) continue;
        const j = state.jobs.find(x => x.id === jid);
        if (j) {
          const previousPreset = state.presets.find(p => p.id === j.presetId);
          j.presetId = id;
          j.preserveSourceRatio = Boolean(preset.border?.film);
          applyPresetAppearance(j, preset, previousPreset);
          j.frameLayout = null;
          j.cropRect = null;
        }
      }
      showToast(`已同步预设到 ${state.selectedJobIds.size} 张照片`);
    }

    syncExportControlsFromPreset(preset);
    updateCropButton();
    schedulePreview();
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Tabs
  // ══════════════════════════════════════════════════════════════════════════
  function setupWorkspaceResizing(workspace) {
    const panels = [
      { id:'panel-left', handle:'library-resize', property:'--library-width', direction:1 },
      { id:'frame-inspector', handle:'inspector-resize', property:'--properties-width', direction:-1 },
    ];
    const min = 190;
    const maximum = () => Math.max(min, Math.min(540, Math.floor((workspace.clientWidth-300)/2)));
    for (const {id,handle,property,direction} of panels) {
      const panel = document.getElementById(id), grip = document.getElementById(handle);
      const key = 'pf_workspace_width_' + id;
      let drag = null;
      function updateRange() {
        grip.setAttribute('aria-valuemin',String(min));
        grip.setAttribute('aria-valuemax',String(maximum()));
        grip.setAttribute('aria-valuenow',String(Math.max(min,Math.round(panel.getBoundingClientRect().width))));
      }
      function setWidth(value, save = false) {
        const width = Math.min(maximum(),Math.max(min,Math.round(value)));
        workspace.style.setProperty(property,width+'px');
        updateRange();
        if (save) {
          try { localStorage.setItem(key,String(width)); } catch { /* The editor also runs without storage. */ }
        }
      }
      try {
        const width = Number(localStorage.getItem(key));
        if (width >= min) workspace.style.setProperty(property,width+'px');
      } catch { /* Use the default width. */ }
      grip.addEventListener('pointerdown',event => {
        if (event.button !== 0) return;
        drag = { x:event.clientX, width:panel.getBoundingClientRect().width };
        grip.setPointerCapture(event.pointerId);
        workspace.classList.add('is-resizing');
        event.preventDefault();
      });
      grip.addEventListener('pointermove',event => {
        if (drag && grip.hasPointerCapture(event.pointerId)) setWidth(drag.width + direction * (event.clientX-drag.x));
      });
      grip.addEventListener('lostpointercapture',() => {
        if (!drag) return;
        setWidth(panel.getBoundingClientRect().width,true);
        drag = null; workspace.classList.remove('is-resizing');
      });
      grip.addEventListener('keydown',event => {
        const step = event.shiftKey ? 32 : 8;
        const width = panel.getBoundingClientRect().width;
        const next = { Home:min, End:maximum(), ArrowLeft:width-direction*step, ArrowRight:width+direction*step }[event.key];
        if (next === undefined) return;
        event.preventDefault(); setWidth(next,true);
      });
      grip.addEventListener('dblclick',() => {
        workspace.style.removeProperty(property);
        try { localStorage.removeItem(key); } catch { /* Nothing to restore. */ }
        updateRange();
      });
      new ResizeObserver(updateRange).observe(panel);
    }
  }

  function setupTabs() {
    const desktop = matchMedia('(min-width: 769px)');
    const left = document.getElementById('panel-left');
    const workspace = left.closest('.workspace');
    const inspector = document.getElementById('frame-inspector');
    const body = document.getElementById('frame-inspector-body');
    const title = document.getElementById('frame-inspector-title');
    const summary = document.getElementById('frame-inspector-summary');
    const disclosure = document.getElementById('btn-inspector-toggle');
    const layerPanel = document.getElementById('editor-layers');
    const layerRows = document.getElementById('editor-layer-rows');
    const layerToggle = document.getElementById('btn-layers-toggle');
    const libraryToggle = document.getElementById('btn-library-toggle');
    const mobileLayerHost = document.getElementById('mobile-layer-host');
    const photoProperties = document.getElementById('photo-properties');
    const mobilePhotoHost = document.getElementById('mobile-photo-properties');
    const photoEdges = document.getElementById('group-edges');
    const borderDimensions = document.getElementById('group-dimensions');
    const infoStyles = document.getElementById('info-styles');
    const toolDock = document.getElementById('editor-tool-dock');
    const toolbar = document.querySelector('.preview-toolbar');
    const canvas = document.getElementById('canvas-preview');
    const wrapper = document.getElementById('preview-wrapper');
    const outline = document.getElementById('frame-layer-outline');
    const tablist = left.querySelector('.panel-tabs');
    const tabs = [...tablist.querySelectorAll('.panel-tab')];
    const panes = [...left.querySelectorAll('.tab-content')];
    const toolIds = ['btn-adjust-crop','btn-text-pos','btn-border-resize','frame-tools','layout-toolbar-tools','carousel-text'];
    const mobileHistory = ['btn-mobile-undo','btn-mobile-redo'].map(id => {
      const button = document.getElementById(id);
      const placeholder = document.createComment('mobile history control');
      button.before(placeholder);
      return {button,placeholder};
    });
    const layerIcons = {photo:'photos',caption:'edit-text',text:'edit-text',sticker:'layer-sticker',border:'layer-frame',shape:'layer-frame',collage:'photos',background:'layer-frame'};
    const frameLayerPanes = {photo:'presets',border:'border',caption:'info',sticker:'stickers'};
    const frameTitles = {photo:'照片属性',caption:'文字属性',border:'边框属性',sticker:'贴图属性'};
    const selectionByPhoto = new Map();
    let frameOutlineRequest = null;
    let collapsed = false;
    let layersCollapsed = false;
    let layoutTitle = '画布属性';
    let frameLayer = null, layerSignature = '';
    let previousLayerSelection = null;
    let singlePhotoContext = null;
    setupWorkspaceResizing(workspace);
    infoStyles.open = desktop.matches;

    function setCollapsed(value) {
      collapsed = value;
      inspector.classList.toggle('is-collapsed',value);
      body.hidden = value;
      disclosure.setAttribute('aria-expanded',String(!value));
      const label = value ? '展开属性栏' : '折叠属性栏';
      disclosure.title = label;
      disclosure.setAttribute('aria-label',label);
      if (!value) revealLayerSelection();
    }

    function syncLayerVisibility() {
      layerRows.hidden = desktop.matches && layersCollapsed;
      layerToggle.setAttribute('aria-expanded',String(!layersCollapsed));
      layerToggle.title = layersCollapsed ? '展开图层列表' : '折叠图层列表';
    }
    function revealLayerSelection() {
      const row = layerRows.querySelector('[aria-pressed="true"]');
      if (!row || !layerRows.clientHeight) return;
      const list = layerRows.getBoundingClientRect(), selected = row.getBoundingClientRect();
      if (selected.top < list.top) layerRows.scrollTop += selected.top-list.top;
      else if (selected.bottom > list.bottom) layerRows.scrollTop += selected.bottom-list.bottom;
    }
    layerToggle.onclick = () => {
      layersCollapsed = !layersCollapsed; syncLayerVisibility();
      if (!layersCollapsed) revealLayerSelection();
    };
    function setLibraryCollapsed(closed) {
      left.classList.toggle('is-collapsed',closed);
      libraryToggle.setAttribute('aria-expanded',String(!closed));
      const label = closed ? '展开预设栏' : '折叠预设栏';
      libraryToggle.title = label; libraryToggle.setAttribute('aria-label',label);
    }
    libraryToggle.onclick = () => setLibraryCollapsed(!left.classList.contains('is-collapsed'));
    const tabIcons = ['settings','info','layer-frame','layer-sticker','download'];
    for (const [index,tab] of tabs.entries()) {
      const label = tab.textContent.trim();
      tab.title = label;
      tab.setAttribute('aria-label',label);
      tab.innerHTML = `<svg aria-hidden="true"><use href="#icon-${tabIcons[index]}"/></svg><span>${label}</span>`;
    }

    function frameLayerRows(job) {
      if (!job) return [];
      const preset = activePreset(), info = { ...preset?.infoBar,...job.infoOverrides };
      const caption = CAPTIONS.map(name => String(info[name+'Text'] ?? CanvasRenderer.resolveTemplate(info[name+'Template'],job)).trim()).filter(Boolean).join(' / ');
      const stickers = [...(job.stickers || [])].reverse().map(sticker => ({ key:sticker.id,type:'sticker',name:sticker.name || '贴图' }));
      if (caption && info.enabled !== false && !preset?.border?.film) stickers.push({key:'caption',type:'caption',name:'照片文字',detail:caption});
      return [...stickers,{key:'photo',type:'photo',name:'照片',detail:job.file.name},{key:'border',type:'border',name:'边框',detail:preset?.name}];
    }

    function renderFrameLayers() {
      if (state.layoutEditing) return;
      const job = activeJob(), rows = frameLayerRows(job);
      const selected = state.activeTab === 'stickers' && state.selectedStickerId || selectionByPhoto.get(job?.id);
      frameLayer = rows.find(layer => layer.key === selected) || rows.find(layer => layer.type === 'photo') || null;
      if (desktop.matches && state.activeTab === 'presets') {
        title.textContent = frameTitles[frameLayer?.type] || '属性';
        summary.hidden = Boolean(frameLayer);
      }
      editorUI.renderLayerList(rows,frameLayer?.key,selectFrameLayer);
      renderPhotoProperties(job);
      scheduleFrameOutline();
    }

    function renderPhotoProperties(job) {
      const isDesktop = desktop.matches;
      const photoHost = isDesktop ? body : mobilePhotoHost;
      if (photoProperties.parentElement !== photoHost) photoHost.append(photoProperties);
      const visible = Boolean(job && frameLayer?.type === 'photo' &&
        state.activeTab === (isDesktop ? 'presets' : 'layers'));
      photoProperties.hidden = !visible;
      if (visible && isDesktop) {
        if (photoEdges.parentElement !== photoProperties) photoProperties.append(photoEdges);
      } else if (photoEdges.parentElement !== borderDimensions.parentElement) borderDimensions.after(photoEdges);
      if (!visible) return;
      document.querySelector('#photo-property-actions [data-photo-tool="crop"]').disabled = job.status === 'error';
      const dimensions = job.sourceWidth && job.sourceHeight
        ? `${job.sourceWidth} × ${job.sourceHeight} px`
        : job.status === 'error' ? '无法读取此照片' : '正在读取照片尺寸…';
      const labels = {
        'photo-property-name': job.file.name,
        'photo-property-size': dimensions,
        'photo-property-preset': activePreset()?.name || '—',
        'photo-property-crop': job.cropRect ? '已调整裁切' : job.orientation ? '已调整方向' : '预设默认',
      };
      for (const [id, value] of Object.entries(labels)) {
        const label = document.getElementById(id);
        if (label.textContent !== value) label.textContent = value;
      }
      document.getElementById('photo-property-name').title = job.file.name;
    }

    function photoSelectionBounds(layout, job) {
      const { bLeft: x, bTop: y, photoW: width, photoH: height } = layout;
      const instant = job.borderOverrides?.instant ?? activePreset()?.border?.instant;
      if (instant?.opening !== 'round') return { x, y, width, height };
      const opening = InstantFrames.aperture(x, y, width, height);
      return { x: opening.x - opening.radius, y: opening.y - opening.radius,
        width: opening.radius * 2, height: opening.radius * 2, opening };
    }

    function scheduleFrameOutline() {
      // A tab switch briefly closes the old sheet. Measure once the new sheet is in place,
      // even when the two sheets have the same height and no resize event will fire.
      if (frameOutlineRequest !== null) return;
      frameOutlineRequest = requestAnimationFrame(() => {
        frameOutlineRequest = null;
        updateFrameOutline();
      });
    }

    function updateFrameOutline() {
      const layout = CanvasRenderer.getLastLayout(), type = frameLayer?.type;
      const job = activeJob();
      outline.hidden = true;
      if (state.layoutEditing || !job || !layout || !type || type === 'sticker' ||
          state.borderResizeMode || state.textPosMode || state.cropMode || state.collageMode) return;
      const bounds = canvas.getBoundingClientRect(), stage = wrapper.getBoundingClientRect();
      const scaleX = bounds.width / canvas.width, scaleY = bounds.height / canvas.height;
      if (!scaleX || !scaleY) return;
      const offsetX = bounds.left - stage.left + wrapper.scrollLeft;
      const offsetY = bounds.top - stage.top + wrapper.scrollTop;
      const text = type === 'caption' && layout.textBounds;
      if (type === 'caption' && !text) return;
      const area = text || (type === 'photo'
        ? photoSelectionBounds(layout, job)
        : {x:0,y:0,width:layout.canvasW,height:layout.canvasH});
      const info = { ...activePreset()?.infoBar,...job.infoOverrides };
      outline.style.left = offsetX + area.x * scaleX + 'px';
      outline.style.top = offsetY + area.y * scaleY + 'px';
      outline.style.width = area.width * scaleX + 'px';
      outline.style.height = area.height * scaleY + 'px';
      outline.style.borderRadius = area.opening ? '50%' : '2px';
      outline.style.transformOrigin = text ? `${(text.pivotX-text.x)*scaleX}px ${(text.pivotY-text.y)*scaleY}px` : '';
      outline.style.transform = text ? `rotate(${info.textRotation || 0}deg) scale(${info.textFlipX ? -1 : 1},${info.textFlipY ? -1 : 1})` : '';
      outline.hidden = false;
    }

    function syncToolDock(split) {
      const toolHost = split ? toolDock : toolbar;
      for (const id of toolIds) {
        const tool = document.getElementById(id);
        if (!tool || tool.parentElement === toolHost) continue;
        if (split) toolDock.append(tool);
        else toolbar.insertBefore(tool,document.getElementById('preview-size-info'));
      }
    }

    function sync() {
      const split = desktop.matches;
      const current = state.layoutEditing && state.activeTab === 'presets' && split ? 'layout' : state.activeTab;
      inspector.hidden = !split;
      const layerHost = split ? body : mobileLayerHost;
      if (layerPanel.parentElement !== layerHost) {
        layerHost.append(layerPanel);
      }
      syncLayerVisibility();
      if (tablist.parentElement !== (split ? body : left)) {
        if (split) toolDock.after(tablist);
        else left.insertBefore(tablist,document.getElementById('tab-presets'));
      }
      syncToolDock(split);
      tabs[0].querySelector('span').textContent = split ? '属性' : '预设';
      tabs[0].title = split ? '当前元素属性' : '预设';
      tabs[0].setAttribute('aria-label',split ? '属性' : '预设');
      tabs[0].setAttribute('aria-controls',split ? 'frame-inspector-body' : 'tab-presets');
      for (const tab of tabs) {
        const active = tab.dataset.tab === (current === 'layout' ? 'presets' : current);
        tab.classList.toggle('active',active);
        tab.setAttribute('aria-selected',String(active));
      }
      for (const pane of panes) {
        const preset = pane.id === 'tab-presets';
        const parent = split && !preset ? body : left;
        if (pane.parentElement !== parent) parent.append(pane);
        pane.hidden = pane.id !== `tab-${current}` && !(split && preset);
      }
      if (state.layoutEditing) { renderPhotoProperties(null); CreativeTools.refreshLayerList(); }
      else renderFrameLayers();
      if (split && body.lastElementChild !== layerPanel) body.append(layerPanel);
      const tab = tabs.find(button => button.dataset.tab === current);
      title.textContent = current === 'layout' ? layoutTitle
        : current === 'presets' ? frameTitles[frameLayer?.type] || '属性'
        : current === 'info' && frameLayer?.type === 'caption' ? '文字属性'
        : current === 'stickers' && frameLayer?.type === 'sticker' ? '贴图属性'
        : tab?.textContent || '属性';
      summary.hidden = current !== 'presets' || Boolean(frameLayer);
      updateStickerTransformHandle();
    }

    function openDock(pane, navPanel, label) {
      if (desktop.matches) return;
      const button = document.querySelector(`.mobile-nav-tab[data-panel="${navPanel}"]`);
      if (state.activeTab === pane && left.classList.contains('mobile-open') && button?.getAttribute('aria-expanded') === 'true') return;
      closeMobilePanel();
      state.activeTab = pane;
      sync();
      positionMobilePanel(pane === 'layout' || pane === 'layers' ? 'info' : navPanel,Boolean(activeJob() || state.layoutEditing || pane === 'presets' || pane === 'layers'));
      document.getElementById('mobile-sheet-title').textContent = label;
      document.getElementById('btn-mobile-export-single').hidden = navPanel !== 'export';
      left.classList.add('mobile-open');
      if (pane === 'layers') revealLayerSelection();
      for (const navButton of document.querySelectorAll('.mobile-nav-tab')) {
        navButton.classList.toggle('active',navButton === button);
        navButton.setAttribute('aria-expanded',String(navButton === button));
      }
    }

    function selectFrameLayer(key, fromList = true) {
      const job = activeJob(), layer = frameLayerRows(job).find(row => row.key === key);
      if (!job || !layer) return;
      if (layer.type !== 'border' && state.borderResizeMode) {
        exitBorderResizeMode();
        const quick = document.getElementById('mobile-live-adjustment');
        if (!quick.hidden && quick.dataset.mode === 'border') closeMobilePanel();
      }
      frameLayer = layer;
      selectionByPhoto.set(job.id,layer.key);
      state.selectedStickerId = layer.type === 'sticker' ? layer.key : null;
      const pane = frameLayerPanes[layer.type];
      if (desktop.matches) {
        setCollapsed(false);
        state.activeTab = pane;
      } else if (fromList && layer.type !== 'photo') openDock(pane,pane === 'info' ? 'info' : pane,pane === 'info' ? '照片文字' : layer.name);
      if (layer.type === 'border') { borderDimensions.open = true; enterBorderResizeMode(); }
      sync();
      syncStickerInspector();
      if (layer.type === 'sticker' && !selectedSticker()?.terrain) document.getElementById('tab-stickers').scrollTop = 0;
      updateHistoryButtons();
    }

    for (const btn of tabs) btn.addEventListener('click', () => {
      if (btn.dataset.tab === 'border' && state.layoutEditing) {
        if (!enterBorderResizeMode()) return;
        state.activeTab = 'border';
        borderDimensions.open = true;
        sync(); updateHistoryButtons();
        return;
      }
      if (btn.dataset.tab === 'border' && activeJob()) {
        state.activeTab = 'border';
        selectFrameLayer('border',false);
        return;
      }
      if (state.borderResizeMode) exitBorderResizeMode();
      if (btn.dataset.tab === 'presets' && desktop.matches) {
        state.activeTab = state.layoutEditing ? 'layout' : frameLayerPanes[frameLayer?.type] || 'presets';
      } else state.activeTab = btn.dataset.tab;
      sync(); updateHistoryButtons();
    });
    disclosure.onclick = () => setCollapsed(!collapsed);

    editorUI.renderLayerList = (rows,selected,onSelect) => {
      const signature = JSON.stringify([rows,selected]);
      if (signature === layerSignature) return;
      layerSignature = signature;
      document.getElementById('editor-layer-count').textContent = String(rows.length);
      layerRows.classList.toggle('is-empty',rows.length === 0);
      const focused = layerRows.contains(document.activeElement) ? document.activeElement.dataset.layerKey : null;
      layerRows.replaceChildren(...rows.map(layer => {
        const button = document.createElement('button');
        button.className = 'editor-layer-row'; button.type = 'button'; button.dataset.layerKey = layer.key;
        button.setAttribute('aria-pressed',String(layer.key === selected));
        const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
        icon.setAttribute('aria-hidden','true');
        const use = document.createElementNS('http://www.w3.org/2000/svg','use');
        use.setAttribute('href','#icon-' + (layerIcons[layer.type] || 'layer-frame'));
        icon.append(use);
        const label = document.createElement('span');
        label.className = 'editor-layer-label'; label.textContent = layer.name;
        if (layer.detail && layer.detail !== layer.name) {
          const detail = document.createElement('small');
          detail.textContent = layer.detail; label.append(detail);
        }
        button.title = layer.detail && layer.detail !== layer.name ? `${layer.name} · ${layer.detail}` : layer.name;
        button.append(icon,label);
        button.onclick = () => onSelect(layer.key);
        return button;
      }));
      if (!rows.length) {
        const empty = document.createElement('p');
        empty.textContent = '导入照片或添加文字后，图层会显示在这里。';
        layerRows.append(empty);
      }
      if (focused) [...layerRows.children].find(row => row.dataset.layerKey === focused)?.focus({ preventScroll:true });
      if (selected !== previousLayerSelection) {
        previousLayerSelection = selected;
        revealLayerSelection();
      }
    };
    editorUI.refreshFrameLayers = renderFrameLayers;
    editorUI.refreshFrameOutline = scheduleFrameOutline;
    editorUI.selectFrameLayer = selectFrameLayer;
    editorUI.showStickerLibrary = () => {
      if (desktop.matches) tabs.find(tab => tab.dataset.tab === 'stickers').click();
      else openDock('stickers','stickers','贴图');
    };

    editorUI.showLayers = () => openDock('layers','layers','图层');
    for (const button of photoProperties.querySelectorAll('[data-photo-tool]')) {
      button.onclick = () => editorUI.openPhotoTools(button.dataset.photoTool);
    }
    editorUI.setLayoutTitle = value => {
      layoutTitle = value;
      if (desktop.matches && ['layout','presets'].includes(state.activeTab)) title.textContent = value;
      if (!desktop.matches && state.activeTab === 'layout') document.getElementById('mobile-sheet-title').textContent = value;
    };
    editorUI.showPresets = () => desktop.matches ? setLibraryCollapsed(false) : openDock('presets','presets','预设');
    editorUI.finishFrameEditing = exitBorderResizeMode;
    editorUI.inspectLayout = ({mobile = true} = {}) => {
      if (state.borderResizeMode) exitBorderResizeMode();
      if (!desktop.matches) {
        if (mobile) openDock('layout','info',layoutTitle);
      } else {
        state.activeTab = 'layout'; setCollapsed(false); sync(); updateHistoryButtons();
      }
    };
    editorUI.openPhotoTools = panel => {
      if (panel === 'crop') { enterCropMode(); return; }
      const jumpToDimensions = panel === 'dimensions';
      if (jumpToDimensions) panel = 'border';
      if (desktop.matches) {
        setCollapsed(false);
        tabs.find(tab => tab.dataset.tab === panel).click();
      } else {
        if (panel === 'border') {
          if (state.layoutEditing) { if (!enterBorderResizeMode()) return; }
          else selectFrameLayer('border',false);
        }
        openDock(panel,panel,panel === 'border' ? '边框' : '照片信息');
      }
      if (jumpToDimensions) {
        borderDimensions.open = true;
        borderDimensions.scrollIntoView({block:'start',inline:'nearest'});
      }
    };
    editorUI.setLayout = active => {
      if (active === state.layoutEditing) return;
      if (active) singlePhotoContext = { id: state.activeJobId, tab: state.activeTab };
      if (state.borderResizeMode) exitBorderResizeMode();
      if (state.textPosMode) exitTextPosMode();
      if (state.cropMode) exitCropMode(false);
      hideOriginal();
      state.layoutEditing = active;
      if (active && desktop.matches) state.activeTab = 'layout';
      if (!active) {
        state.activeTab = singlePhotoContext?.tab || 'presets';
        const previousId = singlePhotoContext?.id;
        if (previousId !== state.activeJobId && state.jobs.some(job => job.id === previousId)) selectJob(previousId);
        singlePhotoContext = null;
        syncStickerInspector();
      }
      workspace.classList.toggle('layout-editing',active);
      updateFilmstrip();
      outline.hidden = true;
      for (const {button,placeholder} of mobileHistory) {
        if (active) document.getElementById('layout-mobile-history').append(button);
        else placeholder.after(button);
      }
      for (const id of ['layout-toolbar-tools','layout-page-controls','layout-output-tools']) document.getElementById(id).hidden = !active;
      document.getElementById('mobile-info-label').textContent = active ? '属性' : '信息';
      const exportLabel = active ? '保存当前页' : '保存当前照片';
      const save = document.getElementById('btn-export-single');
      save.setAttribute('aria-label',exportLabel); save.title = exportLabel; save.dataset.tooltip = exportLabel;
      for (const id of SINGLE_EXPORT_TEXT_BUTTONS) document.getElementById(id).textContent = exportLabel;
      if (!active) closeMobilePanel();
      updateEmptyState(); sync(); updateHistoryButtons();
      setZoom('fit');
      if (!active) schedulePreview();
    };
    editorUI.syncPan = updatePanAvailability;
    editorUI.syncHistory = updateHistoryButtons;

    function selectAtCanvasPoint(event) {
      const job = activeJob();
      if (!job || state.layoutEditing || state.textPosMode || state.cropMode || state.collageMode ||
          (!state.borderResizeMode && wrapper.classList.contains('is-pannable'))) return;
      const layout = CanvasRenderer.getLastLayout(), bounds = canvas.getBoundingClientRect();
      if (!layout || !bounds.width || !bounds.height) return;
      const x = (event.clientX-bounds.left)*canvas.width/bounds.width, y = (event.clientY-bounds.top)*canvas.height/bounds.height;
      const sticker = hitCanvasSticker(job,layout,x,y);
      if (sticker) { selectFrameLayer(sticker.id); return; }
      const text = layout.textBounds;
      const info = { ...activePreset()?.infoBar,...job.infoOverrides };
      const rotation = -(info.textRotation || 0) * Math.PI / 180;
      const dx = text ? x-text.pivotX : 0, dy = text ? y-text.pivotY : 0;
      const textX = text ? text.pivotX + (dx*Math.cos(rotation)-dy*Math.sin(rotation)) * (info.textFlipX ? -1 : 1) : x;
      const textY = text ? text.pivotY + (dx*Math.sin(rotation)+dy*Math.cos(rotation)) * (info.textFlipY ? -1 : 1) : y;
      const hitText = text && textX >= text.x && textX <= text.x+text.width && textY >= text.y && textY <= text.y+text.height;
      const photo = photoSelectionBounds(layout, job);
      const hitPhoto = photo.opening
        ? Math.hypot(x-photo.opening.x,y-photo.opening.y) <= photo.opening.radius
        : x >= photo.x && x <= photo.x+photo.width && y >= photo.y && y <= photo.y+photo.height;
      selectFrameLayer(hitText ? 'caption' : hitPhoto ? 'photo' : 'border',desktop.matches);
    }
    canvas.addEventListener('click',selectAtCanvasPoint);
    editorUI.selectAtCanvasPoint = selectAtCanvasPoint;
    const outlineObserver = new ResizeObserver(updateFrameOutline);
    outlineObserver.observe(wrapper); outlineObserver.observe(canvas);
    wrapper.addEventListener('scroll',updateFrameOutline,{passive:true});
    const onViewportChange = () => { infoStyles.open = desktop.matches; sync(); };
    if (desktop.addEventListener) desktop.addEventListener('change',onViewportChange);
    else desktop.addListener(onViewportChange);
    sync();
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 信息表单
  // ══════════════════════════════════════════════════════════════════════════
  function setupInfoForm() {
    const fields = ['location', 'camera', 'film', 'date'];
    fields.forEach(f => {
      const el = document.getElementById(`input-${f}`);
      if (!el) return;
      el.addEventListener('input', () => {
        const job = activeJob();
        if (!job) return;
        job.overrides[f] = el.value;
        syncResolvedCaptions(job);
        schedulePreview();
      });
    });

    for (const name of CAPTIONS) {
      const direct = document.getElementById(`input-${name}`);
      const template = document.getElementById(`input-${name}-tpl`);
      const useTemplate = document.querySelector(`[data-use-caption-template="${name}"]`);
      const textKey = name + 'Text';
      direct.addEventListener('input', () => {
        const job = activeJob();
        if (!job) return;
        job.infoOverrides[textKey] = direct.value;
        useTemplate.hidden = false;
        if (direct.value.trim() && (job.infoOverrides.enabled ?? activePreset()?.infoBar?.enabled) === false) {
          job.infoOverrides.enabled = true;
          document.getElementById('info-toggle').checked = true;
          updateControlGroupSummaries();
        }
        schedulePreviewNow();
      });
      template.addEventListener('input', () => {
        const job = activeJob();
        if (!job) return;
        job.infoOverrides[name + 'Template'] = template.value;
        job.infoOverrides[textKey] = null;
        syncResolvedCaptions(job);
        schedulePreviewNow();
      });
      useTemplate.addEventListener('click', () => {
        const job = activeJob();
        if (!job) return;
        recordHistory('使用文字模板');
        job.infoOverrides[textKey] = null;
        syncResolvedCaptions(job);
        template.focus({ preventScroll: true });
        schedulePreviewNow();
      });
    }

    // 模板变量点击插入
    document.querySelectorAll('.tpl-var').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.closest('.form-group').querySelector('input');
        if (!target) return;
        const pos = target.selectionStart;
        const v = btn.dataset.var;
        target.value = target.value.slice(0, pos) + v + target.value.slice(target.selectionEnd);
        target.dispatchEvent(new Event('input'));
        target.focus();
        target.setSelectionRange(pos + v.length, pos + v.length);
      });
    });
  }

  function syncResolvedCaptions(job) {
    const info = { ...activePreset()?.infoBar, ...job.infoOverrides };
    for (const name of CAPTIONS) {
      const content = info[name + 'Text'];
      const manual = typeof content === 'string';
      setVal(`input-${name}`, manual ? content : CanvasRenderer.resolveTemplate(info[name + 'Template'], job));
      document.querySelector(`[data-use-caption-template="${name}"]`).hidden = !manual;
    }
  }

  function fillInfoForm(job) {
    if (!job) return;
    const ov = job.overrides || {};
    const exif = job.exif || {};
    setVal('input-location', ov.location || '');
    setVal('input-camera',   ov.camera || exif.camera || '');
    setVal('input-film',     ov.film || '');
    setVal('input-date',     ov.date || exif.date || '');

    const preset = activePreset();
    const info = preset ? preset.infoBar : {};
    setVal('input-title-tpl',    job.infoOverrides?.titleTemplate    ?? info?.titleTemplate    ?? '');
    setVal('input-subtitle-tpl', job.infoOverrides?.subtitleTemplate ?? info?.subtitleTemplate ?? '');
    syncResolvedCaptions(job);

    // EXIF 详情
    updateExifDisplay(exif);
  }

  function updateExifDisplay(exif) {
    const box = document.getElementById('exif-display');
    const content = document.getElementById('exif-content');
    if (!box || !content) return;
    const entries = [
      exif.camera      && `相机: ${exif.camera}`,
      exif.lens        && `镜头: ${exif.lens}`,
      exif.focalLength && `焦距: ${exif.focalLength}`,
      exif.aperture    && `光圈: ${exif.aperture}`,
      exif.shutter     && `快门: ${exif.shutter}`,
      exif.iso         && `ISO: ${exif.iso}`,
      exif.date        && `日期: ${exif.date}`,
    ].filter(Boolean);
    if (entries.length) {
      box.hidden = false;
      content.innerHTML = entries.map(e => `<div class="exif-row">${e}</div>`).join('');
    } else {
      box.hidden = true;
    }
  }

  function setVal(id, val) {
    const el = document.getElementById(id);
    if (el && (id === 'font-title' || id === 'font-subtitle')) FontLibrary.selectValue(el, val);
    else if (el) el.value = val;
  }

  function setupControlGroups() {
    const border = [...document.querySelectorAll('#tab-border > .control-group')];
    const typography = [...document.querySelectorAll('#info-styles-body > .control-group')];
    const groups = [...border,...typography];
    const saved = Storage.getSettings().controlGroups || {};
    groups.forEach(group => {
      if (typeof saved[group.id] === 'boolean') group.open = saved[group.id];
      group.addEventListener('toggle', () => {
        Storage.setSetting('controlGroups', Object.fromEntries(groups.map(item => [item.id, item.open])));
      });
    });
    for (const [name, controls] of [['groups',border],['info-groups',typography]]) {
      document.getElementById('btn-expand-' + name).onclick = () => controls.forEach(group => { group.open = true; });
      document.getElementById('btn-collapse-' + name).onclick = () => controls.forEach(group => { group.open = false; });
    }
    for (const id of ['tab-border','tab-info','photo-properties']) {
      const pane = document.getElementById(id);
      for (const type of ['input','change']) pane.addEventListener(type, () => queueMicrotask(updateControlGroupSummaries));
    }
    updateControlGroupSummaries();
  }

  function updateControlGroupSummaries() {
    const value = id => document.getElementById(id)?.value || '0';
    const percent = id => `${+(Number(value(id)) * 100).toFixed(1)}%`;
    const selected = id => document.getElementById(id)?.selectedOptions[0]?.textContent.replace(/（.*?）/g, '') || '';
    const summaries = {
      'group-background': `${selected('background-mode')} · ${value('border-color')}`,
      'group-dimensions': `上 ${percent('border-top')} / 下 ${percent('border-bottom')} / 左 ${percent('border-left')} / 右 ${percent('border-right')}`,
      'group-edges': `描边 ${percent('photo-stroke-width')} · 投影 ${percent('photo-shadow-opacity')}`,
      'group-typography': document.getElementById('info-toggle')?.checked ? `${selected('font-title')} / ${selected('font-subtitle')}` : '信息文字已隐藏',
      'group-text-effects': `字重 ${value('font-title-weight')} / ${value('font-sub-weight')} · 旋转 ${value('font-rotation')}° · 透明度 ${percent('font-opacity')}`,
      'group-extra': `${document.querySelectorAll('#extra-lines-list .extra-line-item').length} 行额外文字`,
      'group-position': `水平 ${percent('text-offset-x')} · 垂直 ${percent('text-offset-y')}`,
    };
    Object.entries(summaries).forEach(([id, text]) => {
      const small = document.querySelector(`#${id} > summary small`);
      if (small) { if (!small.title) small.title = small.textContent; small.textContent = text; }
    });
  }

  function setupTooltips() {
    const selector = '[data-tooltip], button[title], summary[title], label[title], [role="separator"][title]';
    const tip = document.createElement('div');
    tip.id = 'workspace-tooltip'; tip.className = 'workspace-tooltip'; tip.setAttribute('role','tooltip');
    tip.hidden = true;
    let active = null, timer = null;

    function hide() {
      clearTimeout(timer);
      tip.hidden = true;
      if (!active) return;
      const { control, title } = active;
      if (title && control.getAttribute('title') === '') control.setAttribute('title',title);
      const description = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== tip.id);
      if (description.length) control.setAttribute('aria-describedby',description.join(' '));
      else control.removeAttribute('aria-describedby');
      active = null;
    }

    function show(control, delay) {
      if (active?.control === control) return;
      hide();
      const title = control.getAttribute('title');
      const message = title || control.dataset.tooltip;
      if (!message) return;
      if (title) control.setAttribute('title','');
      active = { control, title };
      timer = setTimeout(() => {
        if (!control.isConnected || !control.getClientRects().length) { hide(); return; }
        const host = control.closest('dialog[open]') || document.body;
        if (tip.parentElement !== host) host.append(tip);
        tip.textContent = message;
        tip.hidden = false;
        const box = control.getBoundingClientRect(), size = tip.getBoundingClientRect();
        const left = Math.max(8,Math.min(window.innerWidth-size.width-8,box.left+(box.width-size.width)/2));
        const above = box.top >= size.height+14;
        tip.style.left = `${left}px`;
        tip.style.top = `${above ? box.top-size.height-7 : box.bottom+7}px`;
        const description = control.getAttribute('aria-describedby');
        control.setAttribute('aria-describedby',description ? description+' '+tip.id : tip.id);
      },delay);
    }

    document.addEventListener('pointerover',event => {
      if (event.pointerType === 'touch') return;
      const control = event.target.closest?.(selector);
      if (control && !control.contains(event.relatedTarget)) show(control,100);
    });
    document.addEventListener('pointerout',event => {
      const control = active?.control;
      if (control?.contains(event.target) && !control.contains(event.relatedTarget)) hide();
    });
    document.addEventListener('focusin',event => {
      if (event.target.matches?.(':focus-visible')) {
        const control = event.target.closest(selector);
        if (control) show(control,0);
      }
    });
    document.addEventListener('focusout',event => { if (active?.control.contains(event.target)) hide(); });
    document.addEventListener('pointerdown',hide,true);
    document.addEventListener('scroll',hide,{capture:true,passive:true});
    document.addEventListener('keydown',event => { if (event.key === 'Escape') hide(); });
    window.addEventListener('resize',hide);
  }

  function setupHorizontalScrolling() {
    document.addEventListener('wheel',event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey ||
          Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      for (let strip = event.target; strip instanceof Element; strip = strip.parentElement) {
        const limit = strip.scrollWidth-strip.clientWidth;
        if (limit <= 1) continue;
        const style = getComputedStyle(strip);
        if (!['auto','scroll'].includes(style.overflowX)) continue;
        if (['auto','scroll'].includes(style.overflowY) && strip.scrollHeight > strip.clientHeight+1) return;
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1;
        const delta = style.scrollSnapType.includes('mandatory')
          ? Math.sign(event.deltaY) * strip.clientWidth : event.deltaY * unit;
        const next = Math.min(limit,Math.max(0,strip.scrollLeft + delta));
        if (Math.abs(next-strip.scrollLeft) < 1) return;
        event.preventDefault(); strip.scrollLeft = next;
        return;
      }
    },{passive:false});
    document.querySelectorAll('.sticker-categories, .sticker-tags, #filmstrip, .preview-toolbar, .catalog-filters, #template-browser-category').forEach(element => {
      if (element.id !== 'filmstrip') {
        const shell = document.createElement('div');
        shell.className = 'horizontal-browser';
        if (element.matches('.catalog-filters, #template-browser-category')) shell.classList.add('catalog-browser');
        if (element.classList.contains('preview-toolbar')) shell.classList.add('toolbar-browser');
        if (element.classList.contains('sticker-categories') || element.classList.contains('sticker-tags')) shell.classList.add('sticker-browser');
        element.before(shell);
        shell.appendChild(element);
        const label = element.getAttribute('aria-label') || {
          'sticker-categories': '贴图分类', 'sticker-tags': '贴图标签',
        }[element.id] || '预览工具';
        const arrows = [-1, 1].map(direction => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = `horizontal-arrow ${direction < 0 ? 'previous' : 'next'}`;
          button.textContent = direction < 0 ? '‹' : '›';
          button.setAttribute('aria-label', `${label}向${direction < 0 ? '左' : '右'}滚动`);
          button.addEventListener('click', () => element.scrollBy({
            left: direction * Math.max(100, element.clientWidth * .65),
            behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
          }));
          shell.appendChild(button);
          return button;
        });
        const update = () => {
          shell.hidden = element.hidden;
          const max = element.scrollWidth - element.clientWidth;
          arrows[0].hidden = arrows[1].hidden = max <= 1;
          arrows[0].disabled = element.scrollLeft <= 1;
          arrows[1].disabled = element.scrollLeft >= max - 1;
          shell.classList.toggle('can-scroll-left', max > 1 && !arrows[0].disabled);
          shell.classList.toggle('can-scroll-right', max > 1 && !arrows[1].disabled);
        };
        let frame;
        const revealActive = () => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            const active = element.querySelector('.active, [aria-selected="true"], [aria-pressed="true"]');
            if (active && element.clientWidth) {
              const box = active.getBoundingClientRect();
              const viewport = element.getBoundingClientRect();
              if (box.left < viewport.left + 30 || box.right > viewport.right - 30) {
                element.scrollLeft += box.left - viewport.left - (element.clientWidth - box.width) / 2;
              }
            }
            update();
          });
        };
        new ResizeObserver(update).observe(element);
        new MutationObserver(revealActive).observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-selected', 'aria-pressed'] });
        element.addEventListener('scroll', update, { passive: true });
        element.addEventListener('focusin', event => {
          const target = event.target;
          if (target !== element && target instanceof HTMLElement && target.matches(':focus-visible')) {
            const box = target.getBoundingClientRect();
            const viewport = element.getBoundingClientRect();
            if (box.left < viewport.left + 30 || box.right > viewport.right - 30) element.scrollLeft += box.left - viewport.left - (element.clientWidth - box.width) / 2;
          }
        });
        update();
      } else {
        // The filmstrip already has previous/next-photo buttons and selection scrolling.
        const bar = element.closest('.filmstrip-bar');
        const update = () => {
          bar.classList.toggle('can-scroll-left', element.scrollLeft > 1);
          bar.classList.toggle('can-scroll-right', element.scrollLeft < element.scrollWidth - element.clientWidth - 1);
        };
        new ResizeObserver(update).observe(element);
        new MutationObserver(update).observe(element, { childList: true });
        element.addEventListener('scroll', update, { passive: true });
        update();
      }

      if (!element.hasAttribute('tabindex')) element.tabIndex = 0;
      element.addEventListener('keydown', event => {
        if (event.target !== element || !['ArrowLeft', 'ArrowRight'].includes(event.key) || element.id === 'filmstrip') return;
        if (element.scrollWidth <= element.clientWidth) return;
        event.preventDefault();
        element.scrollLeft += event.key === 'ArrowRight' ? 100 : -100;
      });
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 边框/字体表单
  // ══════════════════════════════════════════════════════════════════════════
  function setupBorderForm() {
    // 颜色
    bindBorderControl('border-color', 'color',  v => v);
    bindBorderControl('background-mode', 'backgroundMode', v => v);
    bindBorderControl('background-color-2', 'backgroundColor2', v => v);
    bindBorderControl('background-angle', 'backgroundAngle', v => parseFloat(v));
    bindBorderControl('texture-opacity', 'textureOpacity', v => parseFloat(v));
    bindBorderControl('texture-scale', 'textureScale', v => parseFloat(v));
    bindBorderControl('photo-stroke-style', 'photoStrokeStyle', v => v);
    bindBorderControl('photo-stroke-color', 'photoStrokeColor', v => v);
    bindBorderControl('photo-stroke-width', 'photoStrokeWidth', v => parseFloat(v));
    bindBorderControl('photo-shadow-opacity', 'photoShadowOpacity', v => parseFloat(v));
    bindBorderControl('photo-shadow-blur', 'photoShadowBlur', v => parseFloat(v));
    bindBorderControl('photo-shadow-x', 'photoShadowX', v => parseFloat(v));
    bindBorderControl('photo-shadow-y', 'photoShadowY', v => parseFloat(v));

    const bgPresets = {
      gallery: { backgroundMode: 'solid', color: '#FFFFFF', backgroundColor2: '#FFFFFF', textureOpacity: 0 },
      paper: { backgroundMode: 'paper', color: '#F4EFE4', backgroundColor2: '#E8DFCF', textureOpacity: .18, textureScale: 1 },
      charcoal: { backgroundMode: 'grain', color: '#171717', backgroundColor2: '#303030', textureOpacity: .2, textureScale: .8, photoStrokeColor: '#E8E3D8', photoStrokeWidth: .003 },
      sunset: { backgroundMode: 'linear', color: '#DFA06A', backgroundColor2: '#70558C', backgroundAngle: 135, textureOpacity: 0 },
    };
    document.querySelectorAll('[data-bg-preset]').forEach(btn => btn.addEventListener('click', () => {
      const job = activeJob(); if (!job) return;
      recordHistory('更换背景样式'); Object.assign(job.borderOverrides, bgPresets[btn.dataset.bgPreset]);
      fillBorderForm(activePreset(), job); schedulePreview();
    }));

    // 边框四个方向（范围 0–0.40）
    ['top', 'bottom', 'left', 'right'].forEach(dir => {
      const slider = document.getElementById(`border-${dir}`);
      const numIn  = document.getElementById(`border-${dir}-num`);
      if (!slider || !numIn) return;

      slider.addEventListener('input', () => {
        const v = parseFloat(slider.value);
        numIn.value = (v * 100).toFixed(1);
        applyBorderOverride(dir, v);
      });
      numIn.addEventListener('change', () => {
        const v = Math.min(0.40, Math.max(0, parseFloat(numIn.value) / 100)) || 0;
        slider.value = v;
        applyBorderOverride(dir, v);
      });
    });

    // 圆角
    const radiusSlider = document.getElementById('border-radius');
    const radiusNum    = document.getElementById('border-radius-num');
    if (radiusSlider) {
      radiusSlider.addEventListener('input', () => {
        const v = parseFloat(radiusSlider.value);
        if (radiusNum) radiusNum.value = (v * 100).toFixed(1);
        applyBorderOverride('radius', v);
      });
    }

    // 字体 & 颜色
    bindInfoControl('font-title',       'titleFont',       v => v);
    bindInfoControl('font-subtitle',    'subtitleFont',    v => v);
    bindInfoControl('font-title-size',  'titleFontSize',   v => parseFloat(v));
    bindInfoControl('font-sub-size',    'subtitleFontSize',v => parseFloat(v));
    bindInfoControl('font-color',       'fontColor',       v => v);
    bindInfoControl('font-title-weight','titleFontWeight', v => parseInt(v, 10));
    bindInfoControl('font-title-style', 'titleFontStyle',  v => v);
    bindInfoControl('font-title-spacing','titleLetterSpacing', v => parseFloat(v));
    bindInfoControl('font-sub-weight',  'subtitleFontWeight', v => parseInt(v, 10));
    bindInfoControl('font-sub-style',   'subtitleFontStyle', v => v);
    bindInfoControl('font-sub-spacing', 'subtitleLetterSpacing', v => parseFloat(v));
    bindInfoControl('font-line-spacing','lineSpacing',     v => parseFloat(v));
    bindInfoControl('font-opacity',     'textOpacity',     v => parseFloat(v));
    bindInfoControl('font-scale',       'textScale',       v => parseFloat(v));
    bindInfoControl('font-rotation',    'textRotation',    v => parseFloat(v));
    bindInfoControl('font-stroke-color','textStrokeColor', v => v);
    bindInfoControl('font-stroke-width','textStrokeWidth', v => parseFloat(v));
    bindInfoControl('font-shadow-color','textShadowColor', v => v);
    bindInfoControl('font-shadow-opacity','textShadowOpacity', v => parseFloat(v));
    bindInfoControl('font-shadow-blur', 'textShadowBlur',  v => parseFloat(v));
    bindInfoControl('font-shadow-x',    'textShadowX',     v => parseFloat(v));
    bindInfoControl('font-shadow-y',    'textShadowY',     v => parseFloat(v));

    const bindTextValueLabel = (inputId, labelId, format) => {
      const input = document.getElementById(inputId);
      const label = document.getElementById(labelId);
      input?.addEventListener('input', () => {
        if (label) label.textContent = format(parseFloat(input.value));
      });
    };
    bindTextValueLabel('font-title-spacing', 'title-spacing-label', v => `${v.toFixed(2)}em`);
    bindTextValueLabel('font-sub-spacing', 'sub-spacing-label', v => `${v.toFixed(2)}em`);
    bindTextValueLabel('font-line-spacing', 'line-spacing-label', v => `${v.toFixed(2)}×`);
    bindTextValueLabel('font-opacity', 'font-opacity-label', v => `${Math.round(v * 100)}%`);
    bindTextValueLabel('font-scale', 'font-scale-label', v => `${Math.round(v * 100)}%`);
    bindTextValueLabel('font-rotation', 'font-rotation-label', v => `${Math.round(v)}°`);
    bindTextValueLabel('font-stroke-width', 'font-stroke-label', v => `${(v * 100).toFixed(1)}%`);
    bindTextValueLabel('font-shadow-opacity', 'font-shadow-label', v => `${Math.round(v * 100)}%`);
    bindTextValueLabel('background-angle', 'background-angle-label', v => `${Math.round(v)}°`);
    bindTextValueLabel('texture-opacity', 'texture-opacity-label', v => `${Math.round(v * 100)}%`);
    bindTextValueLabel('photo-stroke-width', 'photo-stroke-label', v => `${(v * 100).toFixed(1)}%`);
    bindTextValueLabel('photo-shadow-opacity', 'photo-shadow-label', v => `${Math.round(v * 100)}%`);

    document.querySelectorAll('[data-text-transform]').forEach(btn => btn.addEventListener('click', () => {
      const job = activeJob(); if (!job) return;
      recordHistory('文字变换'); const info = job.infoOverrides ||= {};
      if (btn.dataset.textTransform === 'rotate-left') info.textRotation = (info.textRotation || 0) - 90;
      if (btn.dataset.textTransform === 'rotate-right') info.textRotation = (info.textRotation || 0) + 90;
      if (btn.dataset.textTransform === 'flip-x') info.textFlipX = !info.textFlipX;
      if (btn.dataset.textTransform === 'flip-y') info.textFlipY = !info.textFlipY;
      if (btn.dataset.textTransform === 'reset') Object.assign(info, { textScale: 1, textRotation: 0, textFlipX: false, textFlipY: false, textOffsetX: 0, textOffsetY: 0 });
      fillBorderForm(activePreset(), job); schedulePreview(); updateTextPosHandle();
    }));

    // 对齐
    document.querySelectorAll('.align-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const job = activeJob();
        if (!job || btn.getAttribute('aria-pressed') === 'true') return;
        recordHistory('文字对齐');
        job.infoOverrides.textAlign = btn.dataset.align;
        syncCaptionAlignment(btn.dataset.align);
        schedulePreview();
      });
    });

    // 开关
    const infoToggle = document.getElementById('info-toggle');
    if (infoToggle) {
      infoToggle.addEventListener('change', () => {
        const job = activeJob();
        if (job) { job.infoOverrides.enabled = infoToggle.checked; schedulePreview(); }
      });
    }

    // 主副标题间距
    bindInfoControl('title-gap', 'titleGap', v => parseFloat(v));
    const gapRange = document.getElementById('title-gap');
    const gapLabel = document.getElementById('title-gap-label');
    if (gapRange && gapLabel) {
      gapRange.addEventListener('input', () => {
        gapLabel.textContent = parseFloat(gapRange.value).toFixed(2) + '×';
      });
    }

    // 文字位置偏移
    bindInfoControl('text-offset-x', 'textOffsetX', v => parseFloat(v));
    bindInfoControl('text-offset-y', 'textOffsetY', v => parseFloat(v));
    const oxRange = document.getElementById('text-offset-x');
    const oxLabel = document.getElementById('text-offset-x-label');
    const oyRange = document.getElementById('text-offset-y');
    const oyLabel = document.getElementById('text-offset-y-label');
    if (oxRange && oxLabel) oxRange.addEventListener('input', () => {
      oxLabel.textContent = parseFloat(oxRange.value).toFixed(2);
      updateTextPosHandle();
      const job = activeJob();
      if (job) updateAlignmentGuides(job.infoOverrides || {});
    });
    if (oyRange && oyLabel) oyRange.addEventListener('input', () => {
      oyLabel.textContent = parseFloat(oyRange.value).toFixed(2);
      updateTextPosHandle();
      const job = activeJob();
      if (job) updateAlignmentGuides(job.infoOverrides || {});
    });

    // 重置文字位置按钮
    const btnTextReset = document.getElementById('btn-text-pos-reset');
    if (btnTextReset) {
      btnTextReset.addEventListener('click', () => {
        const job = activeJob();
        if (!job) return;
        if (!job.infoOverrides) job.infoOverrides = {};
        job.infoOverrides.textOffsetX = 0;
        job.infoOverrides.textOffsetY = 0;
        if (oxRange) oxRange.value = 0;
        if (oxLabel) oxLabel.textContent = '0.00';
        if (oyRange) oyRange.value = 0;
        if (oyLabel) oyLabel.textContent = '0.00';
        updateTextPosHandle();
        updateAlignmentGuides(job.infoOverrides);
        schedulePreview();
      });
    }

    // 额外文字行 — 添加按钮
    const btnAddLine = document.getElementById('btn-add-extra-line');
    if (btnAddLine) {
      btnAddLine.addEventListener('click', () => {
        const job = activeJob();
        if (!job) { showToast('请先上传照片', 'warn'); return; }
        if (!job.infoOverrides.extraLines) job.infoOverrides.extraLines = [];
        job.infoOverrides.extraLines.push({ template: '', font: '', fontSize: 0, letterSpacing: 0.04 });
        rebuildExtraLinesList(job);
        schedulePreview();
      });
    }

    // 文字快捷对齐按钮
    const btnHCenter = document.getElementById('btn-text-h-center');
    const btnVCenter = document.getElementById('btn-text-v-center');
    const btnLeft = document.getElementById('btn-text-left');
    const btnRight = document.getElementById('btn-text-right');

    btnHCenter?.addEventListener('click', () => {
      const job = activeJob();
      if (!job) return;
      if (!job.infoOverrides) job.infoOverrides = {};
      job.infoOverrides.textOffsetX = 0;
      const oxR = document.getElementById('text-offset-x');
      const oxL = document.getElementById('text-offset-x-label');
      if (oxR) oxR.value = 0;
      if (oxL) oxL.textContent = '0.00';
      schedulePreview();
      updateTextPosHandle();
      updateAlignmentGuides(job.infoOverrides);
    });

    btnVCenter?.addEventListener('click', () => {
      const job = activeJob();
      if (!job) return;
      if (!job.infoOverrides) job.infoOverrides = {};
      job.infoOverrides.textOffsetY = 0;
      const oyR = document.getElementById('text-offset-y');
      const oyL = document.getElementById('text-offset-y-label');
      if (oyR) oyR.value = 0;
      if (oyL) oyL.textContent = '0.00';
      schedulePreview();
      updateTextPosHandle();
      updateAlignmentGuides(job.infoOverrides);
    });

    btnLeft?.addEventListener('click', () => {
      const job = activeJob();
      if (!job) return;
      if (!job.infoOverrides) job.infoOverrides = {};
      // 左对齐：与拖拽最大范围一致
      job.infoOverrides.textOffsetX = TEXT_POS_MAX;
      const oxR = document.getElementById('text-offset-x');
      if (oxR) oxR.value = TEXT_POS_MAX;
      schedulePreview();
      updateTextPosHandle();
      updateAlignmentGuides(job.infoOverrides);
    });

    btnRight?.addEventListener('click', () => {
      const job = activeJob();
      if (!job) return;
      if (!job.infoOverrides) job.infoOverrides = {};
      // 右对齐：与拖拽最小范围一致
      job.infoOverrides.textOffsetX = -TEXT_POS_MAX;
      const oxR = document.getElementById('text-offset-x');
      if (oxR) oxR.value = -TEXT_POS_MAX;
      schedulePreview();
      updateTextPosHandle();
      updateAlignmentGuides(job.infoOverrides);
    });

    // 边框对称按钮
    const btnHSym = document.getElementById('btn-border-h-symmetry');
    const btnVSym = document.getElementById('btn-border-v-symmetry');

    btnHSym?.addEventListener('click', () => {
      const job = activeJob();
      const preset = activePreset();
      if (!job || !preset) return;
      if (!job.borderOverrides) job.borderOverrides = {};
      const b = Object.assign({}, preset.border, job.borderOverrides);
      const avg = (b.left + b.right) / 2;
      job.borderOverrides.left = avg;
      job.borderOverrides.right = avg;
      // 更新 UI
      const lSlider = document.getElementById('border-left');
      const rSlider = document.getElementById('border-right');
      const lNum = document.getElementById('border-left-num');
      const rNum = document.getElementById('border-right-num');
      if (lSlider) lSlider.value = avg;
      if (rSlider) rSlider.value = avg;
      if (lNum) lNum.value = (avg * 100).toFixed(1);
      if (rNum) rNum.value = (avg * 100).toFixed(1);
      schedulePreview();
      requestAnimationFrame(updateBorderResizeHandles);
    });

    btnVSym?.addEventListener('click', () => {
      const job = activeJob();
      const preset = activePreset();
      if (!job || !preset) return;
      if (!job.borderOverrides) job.borderOverrides = {};
      const b = Object.assign({}, preset.border, job.borderOverrides);
      const avg = (b.top + b.bottom) / 2;
      job.borderOverrides.top = avg;
      job.borderOverrides.bottom = avg;
      const tSlider = document.getElementById('border-top');
      const bSlider = document.getElementById('border-bottom');
      const tNum = document.getElementById('border-top-num');
      const bNum = document.getElementById('border-bottom-num');
      if (tSlider) tSlider.value = avg;
      if (bSlider) bSlider.value = avg;
      if (tNum) tNum.value = (avg * 100).toFixed(1);
      if (bNum) bNum.value = (avg * 100).toFixed(1);
      schedulePreview();
      requestAnimationFrame(updateBorderResizeHandles);
    });

    // 边框居中对画布按钮
    const btnBHCenter = document.getElementById('btn-border-h-center');
    const btnBVCenter = document.getElementById('btn-border-v-center');

    btnBHCenter?.addEventListener('click', () => {
      const job = activeJob();
      if (!job) return;
      if (!job.borderOverrides) job.borderOverrides = {};
      const preset = activePreset();
      const b = Object.assign({}, preset?.border || {}, job.borderOverrides);
      // 水平居中：左右边框取平均值
      const avg = (b.left + b.right) / 2;
      job.borderOverrides.left = avg;
      job.borderOverrides.right = avg;
      // 同步 UI
      ['left', 'right'].forEach(dir => {
        const s = document.getElementById(`border-${dir}`);
        const n = document.getElementById(`border-${dir}-num`);
        if (s) s.value = avg;
        if (n) n.value = (avg * 100).toFixed(1);
      });
      schedulePreview();
      requestAnimationFrame(updateBorderResizeHandles);
    });

    btnBVCenter?.addEventListener('click', () => {
      const job = activeJob();
      if (!job) return;
      if (!job.borderOverrides) job.borderOverrides = {};
      const preset = activePreset();
      const b = Object.assign({}, preset?.border || {}, job.borderOverrides);
      // 垂直居中：上下边框取平均值
      const avg = (b.top + b.bottom) / 2;
      job.borderOverrides.top = avg;
      job.borderOverrides.bottom = avg;
      ['top', 'bottom'].forEach(dir => {
        const s = document.getElementById(`border-${dir}`);
        const n = document.getElementById(`border-${dir}-num`);
        if (s) s.value = avg;
        if (n) n.value = (avg * 100).toFixed(1);
      });
      schedulePreview();
      requestAnimationFrame(updateBorderResizeHandles);
    });
  }

  function fillBorderForm(preset, job) {
    if (!preset) return;
    const b = Object.assign({}, preset.border, job?.borderOverrides || {});
    const info = Object.assign({}, preset.infoBar, job?.infoOverrides || {});

    ['top', 'bottom', 'left', 'right'].forEach(dir => {
      const s = document.getElementById(`border-${dir}`);
      const n = document.getElementById(`border-${dir}-num`);
      if (s) s.value = b[dir] ?? 0.05;
      if (n) n.value = ((b[dir] ?? 0.05) * 100).toFixed(1);
    });
    const rs = document.getElementById('border-radius');
    const rn = document.getElementById('border-radius-num');
    if (rs) rs.value = b.radius ?? 0;
    if (rn) rn.value = ((b.radius ?? 0) * 100).toFixed(1);

    const bc = document.getElementById('border-color');
    if (bc) bc.value = b.color || '#FFFFFF';
    document.querySelector('#background-mode option[value="instant"]').hidden = !b.instant;
    setVal('background-mode', b.backgroundMode || (b.instant ? 'instant' : 'solid'));
    setVal('background-color-2', b.backgroundColor2 || '#E8E1D5');
    setVal('background-angle', b.backgroundAngle ?? 135);
    setVal('texture-opacity', b.textureOpacity ?? .16);
    setVal('texture-scale', b.textureScale ?? 1);
    setVal('photo-stroke-style', b.photoStrokeStyle || 'solid');
    setVal('photo-stroke-color', b.photoStrokeColor || '#FFFFFF');
    setVal('photo-stroke-width', b.photoStrokeWidth ?? 0);
    setVal('photo-shadow-opacity', b.photoShadowOpacity ?? 0);
    setVal('photo-shadow-blur', b.photoShadowBlur ?? .025);
    setVal('photo-shadow-x', b.photoShadowX ?? 0);
    setVal('photo-shadow-y', b.photoShadowY ?? .012);

    setVal('font-title',       info.titleFont       || 'Songti SC');
    setVal('font-subtitle',    info.subtitleFont    || 'system-ui');
    setVal('font-title-size',  info.titleFontSize   || 0.038);
    setVal('font-sub-size',    info.subtitleFontSize|| 0.026);
    setVal('font-title-weight', info.titleFontWeight ?? 400);
    setVal('font-title-style', info.titleFontStyle || 'normal');
    setVal('font-title-spacing', info.titleLetterSpacing ?? 0);
    setVal('font-sub-weight', info.subtitleFontWeight ?? 400);
    setVal('font-sub-style', info.subtitleFontStyle || 'normal');
    setVal('font-sub-spacing', info.subtitleLetterSpacing ?? 0.06);
    setVal('font-line-spacing', info.lineSpacing ?? 0.55);
    setVal('font-opacity', info.textOpacity ?? 1);
    setVal('font-scale', info.textScale ?? 1);
    setVal('font-rotation', info.textRotation ?? 0);
    setVal('font-stroke-color', info.textStrokeColor || '#FFFFFF');
    setVal('font-stroke-width', info.textStrokeWidth ?? 0);
    setVal('font-shadow-color', info.textShadowColor || '#000000');
    setVal('font-shadow-opacity', info.textShadowOpacity ?? 0);
    setVal('font-shadow-blur', info.textShadowBlur ?? 0.006);
    setVal('font-shadow-x', info.textShadowX ?? 0.003);
    setVal('font-shadow-y', info.textShadowY ?? 0.003);

    const setTextLabel = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    setTextLabel('title-spacing-label', `${(info.titleLetterSpacing ?? 0).toFixed(2)}em`);
    setTextLabel('sub-spacing-label', `${(info.subtitleLetterSpacing ?? 0.06).toFixed(2)}em`);
    setTextLabel('line-spacing-label', `${(info.lineSpacing ?? 0.55).toFixed(2)}×`);
    setTextLabel('font-opacity-label', `${Math.round((info.textOpacity ?? 1) * 100)}%`);
    setTextLabel('font-scale-label', `${Math.round((info.textScale ?? 1) * 100)}%`);
    setTextLabel('font-rotation-label', `${Math.round(info.textRotation ?? 0)}°`);
    setTextLabel('font-stroke-label', `${((info.textStrokeWidth ?? 0) * 100).toFixed(1)}%`);
    setTextLabel('font-shadow-label', `${Math.round((info.textShadowOpacity ?? 0) * 100)}%`);
    setTextLabel('background-angle-label', `${Math.round(b.backgroundAngle ?? 135)}°`);
    setTextLabel('texture-opacity-label', `${Math.round((b.textureOpacity ?? .16) * 100)}%`);
    setTextLabel('photo-stroke-label', `${((b.photoStrokeWidth ?? 0) * 100).toFixed(1)}%`);
    setTextLabel('photo-shadow-label', `${Math.round((b.photoShadowOpacity ?? 0) * 100)}%`);

    const fc = document.getElementById('font-color');
    if (fc) fc.value = info.fontColor || '#1A1A1A';

    syncCaptionAlignment(info.textAlign || 'center');

    const it = document.getElementById('info-toggle');
    if (it) it.checked = info.enabled !== false;

    // 主副标题间距
    const gapR = document.getElementById('title-gap');
    const gapL = document.getElementById('title-gap-label');
    const gapV = info.titleGap != null ? info.titleGap : 0.45;
    if (gapR) gapR.value = gapV;
    if (gapL) gapL.textContent = gapV.toFixed(2) + '×';

    // 文字位置偏移
    const oxR = document.getElementById('text-offset-x');
    const oxL = document.getElementById('text-offset-x-label');
    const oyR = document.getElementById('text-offset-y');
    const oyL = document.getElementById('text-offset-y-label');
    const ox  = info.textOffsetX != null ? info.textOffsetX : 0;
    const oy  = info.textOffsetY != null ? info.textOffsetY : 0;
    if (oxR) oxR.value = ox; if (oxL) oxL.textContent = ox.toFixed(2);
    if (oyR) oyR.value = oy; if (oyL) oyL.textContent = oy.toFixed(2);

    // 额外文字行
    rebuildExtraLinesList(job);
    updateControlGroupSummaries();
    syncMobileQuickSlider();
  }

  function syncCaptionAlignment(value) {
    document.querySelectorAll('.align-btn').forEach(button => {
      const active = button.dataset.align === value;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function applyBorderOverride(key, val) {
    const job = activeJob();
    if (!job) return;
    job.borderOverrides[key] = val;
    if (job.frameLayout && ['top', 'bottom', 'left', 'right'].includes(key)) {
      const f = job.frameLayout;
      const shorter = Math.max(1, Math.min(f.photoW, f.photoH));
      const margin = val * shorter;
      if (key === 'left') {
        const right = f.photoX + f.photoW;
        f.photoX = Math.min(right - 40, margin);
        f.photoW = right - f.photoX;
      } else if (key === 'right') {
        f.photoW = Math.max(40, f.canvasW - margin - f.photoX);
      } else if (key === 'top') {
        const bottom = f.photoY + f.photoH;
        f.photoY = Math.min(bottom - 40, margin);
        f.photoH = bottom - f.photoY;
      } else if (key === 'bottom') {
        f.photoH = Math.max(40, f.canvasH - margin - f.photoY);
      }
      syncBorderOverridesFromFrame(job);
    }
    schedulePreview();
  }

  function bindBorderControl(id, key, transform) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      const job = activeJob();
      if (!job) return;
      job.borderOverrides[key] = transform(el.value);
      schedulePreview();
    });
  }

  function bindInfoControl(id, key, transform) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      const job = activeJob();
      if (!job) return;
      job.infoOverrides[key] = transform(el.value);
      schedulePreview();
    });
    el.addEventListener('change', () => el.dispatchEvent(new Event('input')));
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 导出设置
  // ══════════════════════════════════════════════════════════════════════════
  function setupExportControls() {
    for (const id of SINGLE_EXPORT_TEXT_BUTTONS) {
      document.getElementById(id).addEventListener('click', doExportSingle);
    }
    const b2 = document.getElementById('btn-export-batch2');
    if (b2) b2.addEventListener('click', doExportBatch);

    // 字体大小 Label 同步
    const titleRange = document.getElementById('font-title-size');
    const titleLabel = document.getElementById('title-size-label');
    if (titleRange && titleLabel) {
      titleRange.addEventListener('input', () => {
        titleLabel.textContent = (parseFloat(titleRange.value) * 100).toFixed(1) + '%';
      });
    }
    const subRange = document.getElementById('font-sub-size');
    const subLabel = document.getElementById('sub-size-label');
    if (subRange && subLabel) {
      subRange.addEventListener('input', () => {
        subLabel.textContent = (parseFloat(subRange.value) * 100).toFixed(1) + '%';
      });
    }

    const fmt = document.getElementById('output-format');
    const qty = document.getElementById('output-quality');
    const qLabel = document.getElementById('quality-label');
    const res = document.getElementById('output-resolution');

    if (fmt) fmt.addEventListener('change', () => { state.exportFormat = fmt.value; schedulePreview(); });
    if (qty) qty.addEventListener('input', () => {
      state.exportQuality = parseInt(qty.value, 10);
      if (qLabel) qLabel.textContent = qty.value + '%';
      schedulePreview();
    });
    if (res) res.addEventListener('change', () => { state.exportLongEdge = Number.parseInt(res.value, 10); schedulePreview(); });

    // 导出按钮
    const btnSingle = document.getElementById('btn-export-single');
    if (btnSingle) btnSingle.addEventListener('click', doExportSingle);

    const btnBatch = document.getElementById('btn-export-batch');
    if (btnBatch) btnBatch.addEventListener('click', () => {
      if (state.layoutEditing) CreativeTools.exportLayout('zip');
      else doExportBatch();
    });
  }

  function syncExportControlsFromPreset(preset) {
    updateControlGroupSummaries();
    if (!preset?.output) return;
    const out = preset.output;
    const fmt = document.getElementById('output-format');
    const qty = document.getElementById('output-quality');
    const ql  = document.getElementById('quality-label');
    if (fmt) fmt.value = out.format  || 'jpeg';
    if (qty) qty.value = out.quality || 95;
    if (ql)  ql.textContent = (out.quality || 95) + '%';
    state.exportFormat    = out.format   || 'jpeg';
    state.exportQuality   = out.quality  || 95;
  }

  async function doExportSingle() {
    if (state.layoutEditing) return CreativeTools.exportLayout('jpg');
    const job = activeJob();
    if (!job) { showToast('请先上传照片', 'warn'); return; }
    const btn = document.getElementById('btn-export-single');
    if (btn.classList.contains('is-busy')) return;
    const panelButtons = SINGLE_EXPORT_TEXT_BUTTONS.map(id => document.getElementById(id));
    btn.disabled = true;
    btn.classList.add('is-busy');
    btn.dataset.tooltip = '正在导出…';
    btn.setAttribute('aria-label', '正在导出');
    for (const panelButton of panelButtons) {
      panelButton.disabled = true;
      panelButton.textContent = '导出中…';
    }

    try {
      await pendingPhotoImports.get(job);
      const preset = state.presets.find(p => p.id === job.presetId) || activePreset();
      if (!preset || !state.jobs.includes(job)) return;
      const mergedPreset = buildMergedPreset(preset, job);
      await BatchProcessor.exportSingle(job, mergedPreset);
      showToast('保存成功！');
    } catch (e) {
      showToast('导出失败: ' + e.message, 'error');
    } finally {
      btn.disabled = !state.jobs.length;
      btn.classList.remove('is-busy');
      btn.dataset.tooltip = '保存当前照片';
      btn.setAttribute('aria-label', '保存当前照片');
      for (const panelButton of panelButtons) {
        panelButton.disabled = btn.disabled;
        panelButton.textContent = '保存当前照片';
      }
    }
  }

  async function doExportBatch(requestedJobs) {
    if (state.isBatchExporting) return;
    if (state.jobs.length === 0) { showToast('请先上传照片', 'warn'); return; }
    if (typeof saveAs === 'undefined') { showToast('FileSaver 未加载', 'error'); return; }

    const btn = document.getElementById('btn-export-batch');
    const panelBtn = document.getElementById('btn-export-batch2');
    const progress = document.getElementById('batch-progress');
    const jobs = Array.isArray(requestedJobs) ? requestedJobs.filter(job => state.jobs.includes(job)) : [...state.jobs];
    if (!jobs.length) { showToast('没有可重试的照片', 'warn'); return; }
    const controller = new AbortController();
    const dialog = openBatchExportDialog(jobs, controller);
    state.isBatchExporting = true;
    if (btn) { btn.disabled = true; btn.classList.add('is-busy'); }
    if (panelBtn) panelBtn.disabled = true;
    if (progress) { progress.hidden = false; }

    try {
      await new Promise((resolve, reject) => {
        const abort = () => {
          controller.signal.removeEventListener('abort', abort);
          reject(new DOMException('已取消批量导出', 'AbortError'));
        };
        controller.signal.addEventListener('abort', abort, { once: true });
        Promise.all(jobs.map(job => pendingPhotoImports.get(job))).then(resolve, reject)
          .finally(() => controller.signal.removeEventListener('abort', abort));
        if (controller.signal.aborted) abort();
      });
      const result = await BatchProcessor.exportZip(
        jobs.filter(job => state.jobs.includes(job)),
        job => {
          const pid = job?.presetId || state.activePresetId;
          const p = state.presets.find(p => p.id === pid) || activePreset();
          return buildMergedPreset(p, job);
        },
        (done, total, detail) => {
          dialog.update(done, total, detail);
          if (progress) progress.value = done / total;
          const badge = document.getElementById('batch-count-badge');
          if (badge) badge.textContent = `${done}/${total}`;
          if (btn) { btn.dataset.tooltip = `处理中 ${done}/${total}`; btn.setAttribute('aria-label', `处理中 ${done}/${total}`); }
          if (panelBtn) panelBtn.textContent = `处理中 ${done}/${total}…`;
        },
        { signal: controller.signal }
      );
      dialog.finish(result);
      showToast(result.failed.length ? `已导出 ${result.success} 张，${result.failed.length} 张失败` : `${result.success} 张照片已打包下载`, result.failed.length ? 'warn' : 'info');
    } catch (e) {
      dialog.finish(null, e);
      showToast(e.name === 'AbortError' ? '批量导出已取消，未下载 ZIP' : '批量导出失败: ' + e.message, e.name === 'AbortError' ? 'info' : 'error');
    } finally {
      state.isBatchExporting = false;
      if (btn) { btn.disabled = false; btn.classList.remove('is-busy'); btn.dataset.tooltip = '批量导出 ZIP'; btn.setAttribute('aria-label', '批量导出 ZIP'); }
      const badge = document.getElementById('batch-count-badge'); if (badge) badge.textContent = state.jobs.length;
      if (panelBtn) { panelBtn.disabled = false; panelBtn.textContent = '批量导出 ZIP'; }
      if (progress) { progress.hidden = true; progress.value = 0; }
    }
  }

  function openBatchExportDialog(jobs, controller) {
    const modal = document.getElementById('batch-export-dialog');
    const title = document.getElementById('batch-export-title');
    const filename = document.getElementById('batch-export-filename');
    const status = document.getElementById('batch-export-status');
    const preview = document.getElementById('batch-export-preview');
    const meter = document.getElementById('batch-export-progress');
    const count = document.getElementById('batch-export-count');
    const hint = document.getElementById('batch-export-hint');
    const close = document.getElementById('btn-batch-export-close');
    const queue = document.getElementById('batch-export-queue');
    const cancel = document.getElementById('btn-batch-export-cancel');
    const retry = document.getElementById('btn-batch-export-retry');
    let retryJobs = [];
    retry.hidden = true;
    retry.onclick = () => { modal.close(); doExportBatch(retryJobs); };
    cancel.hidden = false;
    cancel.disabled = false;
    cancel.textContent = '取消导出';
    cancel.onclick = () => {
      controller.abort();
      cancel.disabled = true;
      cancel.textContent = '正在取消…';
      hint.textContent = '正在停止，当前处理结束后退出，不会下载本次 ZIP。';
    };
    const previousFocus = modal.contains(document.activeElement) ? document.getElementById('btn-export-batch') : document.activeElement;
    const rows = new Map();
    let running = true;
    queue.replaceChildren();
    jobs.forEach(job => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      const label = document.createElement('span');
      name.textContent = job.file.name;
      name.title = job.file.name;
      label.textContent = '等待中';
      row.append(name, label);
      row.dataset.status = 'waiting';
      queue.appendChild(row);
      rows.set(job.id, { row, label });
    });
    title.textContent = '正在批量导出';
    filename.textContent = '正在准备照片…';
    status.textContent = '请稍候，正在等待照片加载。';
    hint.textContent = '正在本机处理，请保持页面打开。';
    preview.hidden = true;
    preview.removeAttribute('src');
    meter.value = 0;
    count.textContent = `0 / ${jobs.length}`;
    close.disabled = true;
    close.textContent = '正在处理，请稍候…';
    close.onclick = () => modal.close();
    modal.oncancel = event => { if (running) event.preventDefault(); };
    modal.onclose = () => previousFocus?.focus();
    modal.onkeydown = event => event.stopPropagation();
    modal.showModal();

    return {
      update(done, total, detail = {}) {
        const { phase, job, failed = [], percent = 0 } = detail;
        const item = rows.get(job?.id);
        count.textContent = `${done} / ${total}`;
        meter.value = total ? 90 * done / total + (phase === 'packing' ? percent * .1 : 0) : 0;
        if (phase === 'rendering') {
          filename.textContent = job.file.name;
          preview.hidden = !job.thumbUrl;
          if (job.thumbUrl) preview.src = job.thumbUrl;
          status.textContent = `正在生成第 ${done + 1} / ${total} 张，请稍候…`;
          if (item) {
            item.row.dataset.status = 'rendering'; item.label.textContent = '处理中';
            queue.scrollTop = Math.max(0, item.row.offsetTop - queue.offsetTop - queue.clientHeight / 2);
          }
        } else if (phase === 'rendered' && item) {
          const error = failed.find(entry => entry.job.id === job.id)?.error;
          item.row.dataset.status = error ? 'failed' : 'done';
          item.label.textContent = error ? '失败' : '已完成';
          if (error) {
            const reason = document.createElement('small');
            reason.className = 'batch-export-error';
            reason.textContent = error.message || '处理失败';
            item.row.firstChild.appendChild(reason);
          }
        } else if (phase === 'packing') {
          status.textContent = `照片已处理，正在打包 ZIP（${Math.round(percent)}%），请稍候…`;
        }
      },
      finish(result, error) {
        running = false;
        cancel.hidden = true;
        retryJobs = (result?.failed || error?.failed || []).map(entry => entry.job);
        retry.hidden = !retryJobs.length;
        retry.textContent = `仅重试失败照片（${retryJobs.length}）`;
        if (error) {
          title.textContent = error.name === 'AbortError' ? '批量导出已取消' : '批量导出失败';
          status.textContent = error.message;
          hint.textContent = error.name === 'AbortError' ? '本次 ZIP 未下载，可关闭后重新导出。' : '可重试失败照片，或关闭后检查设置重新导出。';
          rows.forEach(({ row, label }) => {
            if (['waiting', 'rendering'].includes(row.dataset.status)) {
              row.dataset.status = 'incomplete'; label.textContent = '未导出';
            }
          });
        } else {
          title.textContent = result.failed.length ? '导出完成，部分照片失败' : '批量导出完成';
          status.textContent = `已导出 ${result.success} 张${result.failed.length ? `，失败 ${result.failed.length} 张` : ''}，已发起 ZIP 下载。`;
          hint.textContent = '可在浏览器下载列表中查看 ZIP 文件。';
          meter.value = 100;
        }
        close.disabled = false;
        close.textContent = '完成';
        close.focus();
      },
    };
  }

  function buildMergedPreset(preset, job) {
    if (!preset) return preset;
    // 从预设 infoBar 开始
    const mergedInfo = { ...preset.infoBar };
    // 只覆盖 job 中显式设置的值
    const overrides = job?.infoOverrides || {};
    for (const key of Object.keys(overrides)) {
      if (overrides[key] !== undefined) {
        mergedInfo[key] = overrides[key];
      }
    }
    // 确保 extraLines 是数组
    if (!Array.isArray(mergedInfo.extraLines)) mergedInfo.extraLines = [];
    return {
      ...preset,
      border:  Object.assign({}, preset.border,  job?.borderOverrides || {}),
      infoBar: mergedInfo,
      output: {
        format:   state.exportFormat   || preset.output?.format   || 'jpeg',
        quality:  state.exportQuality  || preset.output?.quality  || 95,
        longEdge: state.exportLongEdge,
        filenameTemplate: state.exportFilenameTemplate,
      },
    };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 预览渲染
  // ══════════════════════════════════════════════════════════════════════════
  function schedulePreview() {
    updateControlGroupSummaries();
    clearTimeout(previewDebounce);
    previewDebounce = setTimeout(renderPreview, 180);
    scheduleSessionSave();
  }

  /** 拖拽和滑杆共用，按动画帧合并请求，忙时补绘最新状态。 */
  function schedulePreviewNow() {
    clearTimeout(previewDebounce);
    if (_rafPreview) cancelAnimationFrame(_rafPreview);
    _rafPreview = requestAnimationFrame(() => {
      _rafPreview = null;
      if (state.isRendering) _previewQueued = true;
      else renderPreview();
    });
    scheduleSessionSave();
  }

  function showingLayoutCanvas() { return state.layoutEditing && !state.borderResizeMode; }

  async function renderPreview() {
    _previewQueued = false;
    if (showingLayoutCanvas()) { CreativeTools.refreshLayoutPhotos(); return; }
    const generation = ++_previewGeneration;
    const job = activeJob();
    if (!job) return;

    state.isRendering = true;
    const indicator = document.getElementById('render-indicator');
    if (indicator) indicator.hidden = false;

    try {
      await pendingPhotoImports.get(job);
      if (generation !== _previewGeneration || job !== activeJob() || showingLayoutCanvas()) return;
      if (job.status === 'error') { clearPreview(); return; }
      const mergedPreset = buildMergedPreset(activePreset(), job);
      if (!mergedPreset) return;
      const { canvas, layout, outputLayout } = await CanvasRenderer.renderPreview(job.file, mergedPreset, job, 1400);
      if (generation !== _previewGeneration || job !== activeJob() || showingLayoutCanvas()) return;
      CanvasRenderer.setLastLayout(layout);
      displayPreview(canvas);
      updateSizeInfo(canvas, outputLayout);
      editorUI.refreshFrameLayers?.();
      updateTextPosHandle();   // 文字位置句柄跟随重渲染更新
      updateStickerTransformHandle();
      // 等浏览器 layout 完成后再定位边框句柄，确保 getBoundingClientRect 是最新值
      // 拖拽中：用预测算法（锁定 rect）；静止时：用实际 layout
      requestAnimationFrame(_borderDragState ? updateBorderResizeHandlesDrag : updateBorderResizeHandles);
    } catch (e) {
      console.error('[Preview] 渲染失败:', e);
    } finally {
      if (generation === _previewGeneration) {
        state.isRendering = false;
        if (indicator) indicator.hidden = true;
        if (_previewQueued) schedulePreviewNow();
      }
    }
  }

  // 拖拽中强制渲染，不设置 isRendering 标志（避免阻塞后续渲染）
  async function renderPreviewForce() {
    if (_borderRenderInFlight) { _borderRenderQueued = true; return; }
    _borderRenderInFlight = true;
    try {
      do {
        _borderRenderQueued = false;
        const job = activeJob();
        const preset = activePreset();
        if (!job || !preset || !_borderDragState) break;
        const drag = _borderDragState;
        const mergedPreset = buildMergedPreset(preset, job);
        // 拖动中使用较轻的工作预览；松手后 renderPreview 会恢复 1400px 精细预览。
        const { canvas, layout, outputLayout } = await CanvasRenderer.renderPreview(job.file, mergedPreset, job, 1000);
        if (drag !== _borderDragState || job !== activeJob()) continue;
        CanvasRenderer.setLastLayout(layout);
        displayPreview(canvas);
        updateSizeInfo(canvas, outputLayout);
        updateBorderResizeHandlesDrag();
      } while (_borderRenderQueued);
    } catch (e) {
      console.error('[renderForce] error:', e);
    } finally {
      _borderRenderInFlight = false;
    }
  }

  function displayPreview(offscreenCanvas) {
    const preview = document.getElementById('canvas-preview');
    if (!preview) return;
    const wrapper = document.getElementById('preview-wrapper');

    // 边框拖拽中：更新 canvas 像素尺寸以反映新边框值，但 CSS 尺寸锁定（外框不动）
    if (_borderDragState) {
      preview.width  = offscreenCanvas.width;
      preview.height = offscreenCanvas.height;
      const ctx = preview.getContext('2d');
      ctx.drawImage(offscreenCanvas, 0, 0);
      const rect = _borderDragState.currentRect || _borderDragState.startRect;
      preview.style.transform = 'none';
      preview.style.width = rect.width + 'px';
      preview.style.height = rect.height + 'px';
      // preview-wrapper 默认居中；用位移抵消居中重排，让正在拖动的边保持在指针下。
      const naturalRect = preview.getBoundingClientRect();
      const tx = rect.left - naturalRect.left;
      const ty = rect.top - naturalRect.top;
      preview.style.transform = `translate(${tx}px, ${ty}px)`;
      return;
    }

    preview.width  = offscreenCanvas.width;
    preview.height = offscreenCanvas.height;
    const ctx = preview.getContext('2d');
    ctx.drawImage(offscreenCanvas, 0, 0);

    // 画布渲染后应用缩放
    applyZoom(wrapper, preview);
    requestAnimationFrame(updateStickerTransformHandle);
  }

  function clearPreview() {
    const preview = document.getElementById('canvas-preview');
    if (!preview) return;
    preview.width = 1;
    preview.height = 1;
  }

  function updateSizeInfo(canvas, outputLayout) {
    const el = document.getElementById('preview-size-info');
    if (el) el.textContent = `预览 ${canvas.width} × ${canvas.height}px`;
    const summary = document.getElementById('output-summary');
    if (summary) {
      const { canvasW, canvasH } = outputLayout;
      summary.innerHTML = `<strong>${canvasW} × ${canvasH}px</strong><span>${state.exportFormat.toUpperCase()} · 质量 ${state.exportQuality}% · ${state.jobs.length} 张</span>`;
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 缩放控制
  // ══════════════════════════════════════════════════════════════════════════
  function setupZoomControls() {
    document.getElementById('btn-zoom-in')?.addEventListener('click', () => changeZoom(0.2));
    document.getElementById('btn-zoom-out')?.addEventListener('click', () => changeZoom(-0.2));
    document.getElementById('btn-zoom-fit')?.addEventListener('click', () => setZoom('fit'));
    document.getElementById('btn-pan')?.addEventListener('click', () => {
      if (showingLayoutCanvas()) {
        const pan = document.getElementById('carousel-pan');
        pan.checked = !pan.checked; pan.dispatchEvent(new Event('change'));
      } else {
        state.panEnabled = !state.panEnabled;
        updatePanAvailability();
      }
    });

    // Scroll-wheel zoom on the preview wrapper. Border handles and the photo mover
    // live in a fixed sibling overlay, so the same handler must be attached there too.
    const wrapper = document.getElementById('preview-wrapper');
    const handlePreviewWheel = e => {
      if (showingLayoutCanvas()) {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          setZoom(Math.max(.2,Math.min(4,(Number(state.zoom) || 1) * (e.deltaY < 0 ? 1.1 : 1/1.1))));
        }
        return;
      }
      e.preventDefault();
      const canvas = document.getElementById('canvas-preview');
      const delta = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      let current;
      if (state.zoom === 'fit') {
        // Compute current fit scale from actual rendered canvas size
        if (canvas && canvas.width > 1) {
          const rect = canvas.getBoundingClientRect();
          current = rect.width / canvas.width;
        } else {
          current = 1;
        }
      } else {
        current = state.zoom;
      }
      const next = Math.max(0.2, Math.min(4.0, current * delta));
      setZoom(next);
    };
    wrapper?.addEventListener('wheel', handlePreviewWheel, { passive: false });
    document.getElementById('border-resize-overlay')
      ?.addEventListener('wheel', handlePreviewWheel, { passive: false });

    setupPreviewPanning(wrapper);
  }

  function setupPreviewPanning(wrapper) {
    if (!wrapper) return;
    const borderOverlay = document.getElementById('border-resize-overlay');
    const touchPointers = new Map();
    let pinchState = null;

    const pointerDistance = () => {
      const points = [...touchPointers.values()];
      if (points.length < 2) return 0;
      return Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
    };

    const stopPan = (releaseCapture = true) => {
      if (releaseCapture && _panDragState && wrapper.hasPointerCapture?.(_panDragState.pointerId)) {
        wrapper.releasePointerCapture(_panDragState.pointerId);
      }
      _panDragState = null;
      wrapper.classList.remove('is-panning');
    };

    const startPointer = e => {
      if (e.pointerType === 'touch') {
        touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touchPointers.size >= 2) {
          e.preventDefault();
          e.stopPropagation();
          stopPan(false);
          if (_borderDragState) finishBorderDrag();
          touchPointers.forEach((_, pointerId) => wrapper.setPointerCapture?.(pointerId));
          const canvas = document.getElementById('canvas-preview');
          const currentZoom = showingLayoutCanvas() ? Number(state.zoom) || 1 : state.zoom === 'fit' && canvas?.width > 1
            ? canvas.getBoundingClientRect().width / canvas.width
            : Number(state.zoom) || 1;
          pinchState = { distance: Math.max(1, pointerDistance()), zoom: currentZoom };
          return;
        }
      }
      if (e.currentTarget !== wrapper) return;
      if (!wrapper.classList.contains('is-pannable') || (e.button !== 0 && e.button !== 1)) return;
      // 文字工具开启时，文字框本身负责变换；框外仍允许抓手平移画布。
      if (state.cropMode || state.slotCropMode || state.borderResizeMode) return;
      e.preventDefault();
      _panDragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: wrapper.scrollLeft,
        scrollTop: wrapper.scrollTop,
      };
      wrapper.setPointerCapture?.(e.pointerId);
      wrapper.classList.add('is-panning');
    };
    const movePointer = e => {
      if (e.pointerType === 'touch' && touchPointers.has(e.pointerId)) {
        touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (pinchState && touchPointers.size >= 2) {
        e.preventDefault();
        const nextZoom = Math.max(0.2, Math.min(4, pinchState.zoom * pointerDistance() / pinchState.distance));
        setZoom(nextZoom);
        return;
      }
      if (e.currentTarget !== wrapper) return;
      if (!_panDragState || e.pointerId !== _panDragState.pointerId) return;
      wrapper.scrollLeft = _panDragState.scrollLeft - (e.clientX - _panDragState.startX);
      wrapper.scrollTop = _panDragState.scrollTop - (e.clientY - _panDragState.startY);
    };
    const finishPan = e => {
      if (e.pointerType === 'touch') {
        touchPointers.delete(e.pointerId);
        if (pinchState) {
          if (wrapper.hasPointerCapture?.(e.pointerId)) wrapper.releasePointerCapture(e.pointerId);
          if (touchPointers.size < 2) pinchState = null;
          stopPan();
          return;
        }
      }
      if (e.currentTarget !== wrapper) return;
      if (!_panDragState || (e.pointerId != null && e.pointerId !== _panDragState.pointerId)) return;
      if (wrapper.hasPointerCapture?.(_panDragState.pointerId)) wrapper.releasePointerCapture(_panDragState.pointerId);
      _panDragState = null;
      wrapper.classList.remove('is-panning');
    };
    wrapper.addEventListener('pointerdown', startPointer);
    wrapper.addEventListener('pointermove', movePointer);
    wrapper.addEventListener('pointerup', finishPan);
    wrapper.addEventListener('pointercancel', finishPan);
    if (borderOverlay) {
      borderOverlay.addEventListener('pointerdown', startPointer, { capture: true });
      borderOverlay.addEventListener('pointermove', movePointer, { capture: true });
      borderOverlay.addEventListener('pointerup', finishPan, { capture: true });
      borderOverlay.addEventListener('pointercancel', finishPan, { capture: true });
    }
  }

  function setupMobileGestureIsolation() {
    const touchLayout = window.matchMedia('(max-width: 768px), (any-pointer: coarse)');
    const previewSurface = '#preview-wrapper, #border-resize-overlay';
    const editorSurface = 'button, input, select, textarea, summary, [role="button"], #crop-overlay, #collage-canvas';
    // WebKit can start a native page zoom even if the active tool handles pointer events.
    const preventEditorZoom = event => {
      if (event.target.closest?.(previewSurface) || (touchLayout.matches && event.target.closest?.(editorSurface))) {
        event.preventDefault();
      }
    };
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.getElementById('app').addEventListener(type, preventEditorZoom, { capture: true, passive: false });
    }
  }

  function updatePanAvailability() {
    const wrapper = document.getElementById('preview-wrapper');
    const button = document.getElementById('btn-pan');
    if (!wrapper) return;
    const canPan = (state.zoom !== 'fit' || showingLayoutCanvas()) &&
      (wrapper.scrollWidth > wrapper.clientWidth + 2 || wrapper.scrollHeight > wrapper.clientHeight + 2);
    const panEnabled = showingLayoutCanvas() ? Boolean(document.getElementById('carousel-pan')?.checked) : state.panEnabled;
    wrapper.classList.toggle('is-pannable', canPan && panEnabled);
    if (button) {
      button.disabled = !canPan;
      button.classList.toggle('active', canPan && panEnabled);
      button.setAttribute('aria-pressed', String(canPan && panEnabled));
    }
  }

  function changeZoom(delta) {
    const current = state.zoom === 'fit' ? 1 : state.zoom;
    setZoom(Math.max(0.2, Math.min(4, current + delta)));
  }

  function setZoom(z) {
    state.zoom = z;
    const displayValue = z === 'fit' ? '适应' : Math.round(z * 100) + '%';
    const label = document.getElementById('zoom-label');
    if (label) label.textContent = displayValue;
    const wrapper = document.getElementById('preview-wrapper');
    const canvas  = document.getElementById('canvas-preview');
    if (showingLayoutCanvas()) CreativeTools.renderLayout();
    else if (wrapper && canvas) applyZoom(wrapper, canvas);
  }

  function applyZoom(wrapper, canvas) {
    if (!wrapper || !canvas) return;

    const wasZoomed = wrapper.classList.contains('is-zoomed');
    const centerX = wasZoomed && wrapper.scrollWidth ? (wrapper.scrollLeft + wrapper.clientWidth / 2) / wrapper.scrollWidth : .5;
    const centerY = wasZoomed && wrapper.scrollHeight ? (wrapper.scrollTop + wrapper.clientHeight / 2) / wrapper.scrollHeight : .5;

    if (state.zoom === 'fit') {
      wrapper.classList.remove('is-zoomed', 'is-pannable', 'is-panning');
      canvas.style.width  = '';
      canvas.style.height = '';
      canvas.style.maxWidth  = '100%';
      canvas.style.maxHeight = '100%';
    } else {
      wrapper.classList.add('is-zoomed');
      const pxW = Math.round(canvas.width  * state.zoom);
      const pxH = Math.round(canvas.height * state.zoom);
      canvas.style.maxWidth  = 'none';
      canvas.style.maxHeight = 'none';
      canvas.style.width  = pxW + 'px';
      canvas.style.height = pxH + 'px';
    }

    requestAnimationFrame(() => {
      if (showingLayoutCanvas()) return;
      if (state.zoom === 'fit') {
        wrapper.scrollLeft = 0;
        wrapper.scrollTop = 0;
      } else {
        wrapper.scrollLeft = Math.max(0, centerX * wrapper.scrollWidth - wrapper.clientWidth / 2);
        wrapper.scrollTop = Math.max(0, centerY * wrapper.scrollHeight - wrapper.clientHeight / 2);
      }
      updatePanAvailability();
    });

    // 边框编辑层使用 fixed 定位，不会自动跟随 canvas 的 CSS 尺寸变化。
    // 排入下一帧，并由 ResizeObserver 兜底处理容器重排造成的尺寸变化。
    scheduleBorderOverlaySync();
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 保存自定义预设
  // ══════════════════════════════════════════════════════════════════════════
  function setupPresetSave() {
    const btnSave   = document.getElementById('btn-save-preset');
    const modal     = document.getElementById('modal-save-preset');
    const btnCancel = document.getElementById('btn-modal-cancel');
    const btnOk     = document.getElementById('btn-modal-save');

    if (btnSave) {
      btnSave.addEventListener('click', () => {
        if (modal) modal.hidden = false;
        const nameInput = document.getElementById('preset-name-input');
        if (nameInput) nameInput.value = activePreset()?.name + ' 副本' || '我的预设';
      });
    }
    if (btnCancel) btnCancel.addEventListener('click', () => { if (modal) modal.hidden = true; });
    if (btnOk) {
      btnOk.addEventListener('click', () => {
        const nameInput = document.getElementById('preset-name-input');
        const catInput  = document.getElementById('preset-cat-input');
        const preset    = activePreset();
        const job       = activeJob();
        if (!preset) return;

        // 读取预设类型选择
        const presetTypeEl = document.querySelector('input[name="preset-type"]:checked');
        const presetType = presetTypeEl?.value || 'full';

        const merged = buildMergedPreset(preset, job);
        const newPreset = {
          ...merged,
          id: 'custom-' + uid(),
          name: nameInput?.value.trim() || '我的预设',
          category: catInput?.value || 'custom',
          isCustom: true,
          presetType: presetType,
        };

        // 仅样式预设：恢复为原始 infoBar，不保存用户修改的信息字段
        if (presetType === 'style') {
          newPreset.infoBar = { ...preset.infoBar };
        }

        Storage.saveCustomPreset(newPreset);
        state.presets = Storage.allPresets();
        renderPresetGrid();
        if (modal) modal.hidden = true;
        showToast('预设已保存');
      });
    }

    // 点击遮罩关闭
    if (modal) {
      modal.addEventListener('click', e => { if (e.target === modal) modal.hidden = true; });
    }
  }

  function setupPresetBackup() {
    const btnExport = document.getElementById('btn-export-presets');
    const btnImport = document.getElementById('btn-import-presets');
    const fileInput = document.getElementById('preset-import-input');

    btnExport?.addEventListener('click', () => {
      if (typeof saveAs === 'undefined') return showToast('下载组件未加载', 'error');
      const bundle = Storage.exportPresetBundle();
      const date = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' });
      saveAs(blob, `photoframe-presets-${date}.json`);
      showToast(`已导出 ${bundle.customPresets.length} 个自定义预设`);
    });

    btnImport?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) return showToast('预设备份不能超过 2 MB', 'error');
      try {
        const bundle = JSON.parse(await file.text());
        const result = Storage.importPresetBundle(bundle);
        state.presets = Storage.allPresets();
        renderPresetGrid();
        const parts = [`新增 ${result.added} 个`, `更新 ${result.updated} 个`];
        if (result.skipped) parts.push(`跳过 ${result.skipped} 个无效项`);
        showToast(`预设导入完成：${parts.join('，')}`, result.skipped ? 'warn' : 'info');
      } catch (error) {
        showToast(`导入失败：${error.message}`, 'error');
      }
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 移动端导航
  // ══════════════════════════════════════════════════════════════════════════
  function closeMobilePanel() {
    document.getElementById('panel-left')?.classList.remove('mobile-open');
    document.querySelector('.workspace')?.classList.remove('mobile-docked', 'mobile-preset-strip', 'mobile-info-dock');
    const backdrop = document.getElementById('mobile-panel-backdrop');
    if (backdrop) backdrop.hidden = true;
    const quick = document.getElementById('mobile-live-adjustment');
    if (!quick.hidden) {
      quick.hidden = true;
      if (quick.dataset.mode === 'text' && state.textPosMode) exitTextPosMode();
    }
    document.querySelectorAll('.mobile-nav-tab').forEach(btn => btn.setAttribute('aria-expanded', 'false'));
    scheduleBorderOverlaySync();
  }

  function positionMobilePanel(panel, docked) {
    const workspace = document.querySelector('.workspace');
    const presetStrip = docked && panel === 'presets';
    workspace.classList.toggle('mobile-docked', docked);
    workspace.classList.toggle('mobile-preset-strip', presetStrip);
    workspace.classList.toggle('mobile-info-dock', docked && panel === 'info');
    document.getElementById('btn-mobile-preset-tools').hidden = !presetStrip;
    document.getElementById('mobile-panel-backdrop').hidden = docked;
    return presetStrip;
  }

  function syncMobileQuickSlider() {
    const quick = document.getElementById('mobile-live-adjustment');
    if (quick.hidden) return;
    const choice = quick.querySelector('[data-live-group]:not([hidden]) [aria-pressed="true"]');
    const source = document.getElementById(choice.dataset.liveSource);
    const editCaption = document.getElementById('btn-mobile-edit-caption');
    editCaption.hidden = quick.dataset.mode !== 'text';
    if (!editCaption.hidden) {
      const label = choice.dataset.captionInput ? '编辑' + choice.textContent : '编辑主副标题';
      editCaption.setAttribute('aria-label', label);
      editCaption.title = label;
    }
    const slider = document.getElementById('mobile-live-range');
    slider.min = source.min;
    slider.max = source.max;
    slider.step = source.step;
    slider.value = source.value;
    slider.setAttribute('aria-label', choice.getAttribute('aria-label'));
    const percent = Number((Number(slider.value) * 100).toFixed(1));
    const value = percent + '%';
    slider.setAttribute('aria-valuetext', value);
    document.getElementById('mobile-live-value').textContent = value;
  }

  function showMobileQuickAdjustment(mode) {
    closeMobilePanel();
    const quick = document.getElementById('mobile-live-adjustment');
    quick.dataset.mode = mode;
    for (const group of quick.querySelectorAll('[data-live-group]')) {
      group.hidden = group.dataset.liveGroup !== mode;
    }
    quick.hidden = false;
    if (state.zoom !== 'fit') setZoom('fit');
    syncMobileQuickSlider();
  }

  function setupMobileNav() {
    const backdrop = document.getElementById('mobile-panel-backdrop');
    const panelEl = document.getElementById('panel-left');
    const workspace = panelEl.closest('.workspace');
    const title = document.getElementById('mobile-sheet-title');
    const closeButton = document.getElementById('btn-close-mobile-panel');
    const saveButton = document.getElementById('btn-mobile-export-single');
    const presetTools = document.getElementById('btn-mobile-preset-tools');
    const quick = document.getElementById('mobile-live-adjustment');
    const range = document.getElementById('mobile-live-range');
    const borderTab = document.querySelector('.mobile-nav-tab[data-panel="border"]');
    const infoTab = document.querySelector('.mobile-nav-tab[data-panel="info"]');
    const tabs = [...document.querySelectorAll('.mobile-nav-tab')];
    const mobile = window.matchMedia('(max-width: 768px)');
    const map = { presets: 'presets', info: 'info', border: 'border', stickers: 'stickers', export: 'output' };
    let adjusting = false;

    const app = document.getElementById('app');
    const crop = document.getElementById('crop-overlay');
    const collage = document.getElementById('collage-overlay');
    const observeEditors = new MutationObserver(() => {
      app.classList.toggle('is-cropping', !crop.hidden);
      app.classList.toggle('is-subediting', !crop.hidden || !collage.hidden);
    });
    for (const editor of [crop, collage]) observeEditors.observe(editor, { attributeFilter: ['hidden'] });

    function setPresetToolsExpanded(expanded) {
      const label = expanded ? '返回横滑预设' : '搜索与管理';
      presetTools.setAttribute('aria-expanded', String(expanded));
      presetTools.setAttribute('aria-label', label);
      presetTools.title = label;
      presetTools.querySelector('use').setAttribute('href', expanded ? '#icon-back' : '#icon-search');
    }

    function setActiveTab(btn) {
      for (const tab of tabs) {
        tab.classList.toggle('active', tab === btn);
        tab.setAttribute('aria-expanded', String(tab === btn));
      }
    }

    function openPanel(btn, docked, keyboard) {
      closeMobilePanel();
      const panel = btn.dataset.panel;
      if (panel === 'layers') { editorUI.showLayers(); return; }
      if (panel === 'info' && state.layoutEditing) { editorUI.inspectLayout(); return; }
      document.querySelector(`.panel-tab[data-tab="${map[panel]}"]`).click();
      if (panel === 'border' && state.layoutEditing && !state.borderResizeMode) return;
      title.textContent = btn.textContent.trim();
      saveButton.hidden = panel !== 'export';
      const presetStrip = positionMobilePanel(panel, docked || state.layoutEditing);
      setPresetToolsExpanded(false);
      panelEl.classList.add('mobile-open');
      setActiveTab(btn);
      if (docked && state.zoom !== 'fit') setZoom('fit');
      if (panel === 'info') document.getElementById('tab-info').scrollTop = 0;
      if (keyboard) requestAnimationFrame(() => {
        if (btn.getAttribute('aria-expanded') === 'true') closeButton.focus({ preventScroll: true });
      });
      if (presetStrip) {
        document.querySelector('#preset-grid .preset-card.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }

    backdrop?.addEventListener('click', closeMobilePanel);
    closeButton.addEventListener('click', () => {
      const activeTab = document.querySelector('.mobile-nav-tab[aria-expanded="true"]');
      closeMobilePanel();
      activeTab?.focus({ preventScroll: true });
    });
    mobile.addEventListener('change', closeMobilePanel);
    for (const btn of tabs) {
      btn.setAttribute('aria-controls', btn === borderTab ? 'mobile-live-adjustment panel-left' : 'panel-left');
      btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', event => {
        if (btn.getAttribute('aria-expanded') === 'true') {
          closeMobilePanel();
          return;
        }
        if (btn === borderTab && activeJob() && !state.layoutEditing) {
          editorUI.selectFrameLayer('border',false);
          showMobileQuickAdjustment('border');
          setActiveTab(btn);
          if (event.detail === 0) range.focus({ preventScroll: true });
        } else {
          openPanel(btn, Boolean(activeJob()), event.detail === 0);
        }
      });
    }
    presetTools.addEventListener('click', () => {
      const expanded = !workspace.classList.toggle('mobile-preset-strip');
      setPresetToolsExpanded(expanded);
      if (!expanded) {
        const search = document.getElementById('preset-search');
        if (search.value) {
          search.value = '';
          search.dispatchEvent(new Event('input'));
        }
        document.getElementById('tab-presets').scrollTop = 0;
      }
    });
    quick.addEventListener('click', event => {
      const button = event.target.closest('[data-live-source]');
      if (!button) return;
      for (const option of button.parentNode.children) {
        option.setAttribute('aria-pressed', String(option === button));
      }
      adjusting = false;
      syncMobileQuickSlider();
    });
    range.addEventListener('input', () => {
      const job = activeJob();
      if (!job || quick.hidden) return;
      const choice = quick.querySelector('[data-live-group]:not([hidden]) [aria-pressed="true"]');
      const source = document.getElementById(choice.dataset.liveSource);
      if (range.value === source.value) return;
      if (!adjusting) recordHistory(choice.getAttribute('aria-label'));
      adjusting = true;
      source.value = range.value;
      source.dispatchEvent(new Event('input', { bubbles: true }));
      syncMobileQuickSlider();
      schedulePreviewNow();
    });
    ['change', 'blur', 'pointercancel'].forEach(type => {
      range.addEventListener(type, () => { adjusting = false; });
    });
    document.getElementById('btn-mobile-live-done').addEventListener('click', () => {
      const trigger = quick.dataset.mode === 'border' ? borderTab : document.getElementById('btn-text-pos');
      if (quick.dataset.mode === 'border' && state.borderResizeMode) exitBorderResizeMode();
      closeMobilePanel();
      trigger.focus({ preventScroll: true });
    });
    document.getElementById('btn-mobile-edit-caption').addEventListener('click', () => {
      const field = quick.querySelector('[data-live-group="text"] [aria-pressed="true"]').dataset.captionInput;
      openPanel(infoTab, true, false);
      document.getElementById(field || 'input-title').focus({ preventScroll: true });
    });
    document.getElementById('btn-mobile-live-more').addEventListener('click', event => {
      const border = quick.dataset.mode === 'border';
      openPanel(border ? borderTab : infoTab, true, event.detail === 0);
      const group = document.getElementById(border ? 'group-dimensions' : 'group-typography');
      const content = document.getElementById(border ? 'tab-border' : 'tab-info');
      if (!border) document.getElementById('info-styles').open = true;
      group.open = true;
      content.scrollTop += group.getBoundingClientRect().top - content.getBoundingClientRect().top;
    });
    panelEl.addEventListener('input', event => {
      if (workspace.classList.contains('mobile-docked') && event.target.type === 'range') schedulePreviewNow();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMobilePanel(); });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 空状态
  // ══════════════════════════════════════════════════════════════════════════
  function updateEmptyState() {
    const emptyState  = document.getElementById('empty-state');
    const previewArea = document.getElementById('preview-wrapper');
    const hasJobs     = state.jobs.length > 0;
    const panel = document.querySelector('.mobile-nav-tab[aria-expanded="true"]')?.dataset.panel;
    if (hasJobs && !emptyState.hidden && (panel === 'presets' || panel === 'info')) {
      positionMobilePanel(panel, true);
    }
    if (!hasJobs && emptyState.hidden && panel === 'info') positionMobilePanel(panel, false);
    document.getElementById('btn-info-upload').hidden = hasJobs;
    document.getElementById('info-caption-fields').hidden = !hasJobs;
    document.getElementById('info-automatic').hidden = !hasJobs;
    document.getElementById('info-styles').hidden = !hasJobs;
    if (!hasJobs && !document.getElementById('mobile-live-adjustment').hidden) closeMobilePanel();
    if (emptyState)  emptyState.hidden  = hasJobs || state.layoutEditing;
    if (previewArea) previewArea.hidden = !hasJobs && !state.layoutEditing;
    const batchBadge = document.getElementById('batch-count-badge');
    if (batchBadge) batchBadge.textContent = state.jobs.length;
    const syncBadge = document.getElementById('sync-count-badge');
    if (syncBadge) { syncBadge.textContent = Math.max(0, state.jobs.length - 1); syncBadge.hidden = state.jobs.length < 2; }
    const syncBtn = document.getElementById('btn-sync-edits');
    if (syncBtn) syncBtn.disabled = state.jobs.length < 2;
    document.getElementById('btn-compare').hidden = state.layoutEditing;
    const batchExport = document.getElementById('btn-export-batch');
    const batchLabel = state.layoutEditing ? '导出全部画布页 ZIP' : '批量导出 ZIP';
    batchExport.title = batchExport.dataset.tooltip = batchLabel;
    batchExport.setAttribute('aria-label',batchLabel);
    if (batchBadge) batchBadge.hidden = state.layoutEditing;
    const exportButton = document.getElementById('btn-export-single');
    const disableSingleExport = (!hasJobs && !state.layoutEditing) || exportButton.classList.contains('is-busy');
    exportButton.disabled = disableSingleExport;
    for (const id of SINGLE_EXPORT_TEXT_BUTTONS) document.getElementById(id).disabled = disableSingleExport;
    batchExport.disabled = !hasJobs && !state.layoutEditing;
    ['btn-export-batch2', 'btn-compare']
      .forEach(id => { const el = document.getElementById(id); if (el) el.disabled = !hasJobs; });
    editorUI.refreshFrameLayers?.();
    const btnClear = document.getElementById('btn-clear-session');
    if (btnClear) btnClear.hidden = !hasJobs;
    updateCropButton();
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 效率、历史与产品化控件
  // ═════════════════════════════════════════════════════════════════════════
  function historySnapshot() {
    return {
      activePresetId: state.activePresetId,
      activeJobId: state.activeJobId,
      jobs: state.jobs.map(j => ({
        id: j.id, presetId: j.presetId, preserveSourceRatio: j.preserveSourceRatio,
        overrides: structuredClone(j.overrides || {}),
        borderOverrides: structuredClone(j.borderOverrides || {}),
        infoOverrides: structuredClone(j.infoOverrides || {}),
        cropRect: structuredClone(j.cropRect || null),
        orientation: structuredClone(j.orientation || null),
        frameLayout: structuredClone(j.frameLayout || null),
        stickers: structuredClone(j.stickers || []),
        pick: j.pick || 'pending',
      })),
    };
  }

  function pushHistorySnapshot(snapshot, label) {
    if (state.layoutEditing) { CreativeTools.rememberPhotoEdits(snapshot); return; }
    state.undoStack.push({ snapshot, label });
    if (state.undoStack.length > 40) state.undoStack.shift();
    state.redoStack = [];
    updateHistoryButtons();
  }

  function recordHistory(label) { pushHistorySnapshot(historySnapshot(), label); }

  function restoreHistory(snapshot) {
    state.activePresetId = snapshot.activePresetId;
    state.activeJobId = snapshot.activeJobId;
    snapshot.jobs.forEach(saved => {
      const job = state.jobs.find(j => j.id === saved.id);
      if (job) {
        Object.assign(job, structuredClone(saved));
        if (job.sourceRatio) job.presetId ??= closestPreset(job.sourceRatio)?.id;
      }
    });
    const job = activeJob();
    if (job?.presetId) state.activePresetId = job.presetId;
    renderPresetGrid();
    updateFilmstrip();
    if (job) { fillInfoForm(job); fillBorderForm(activePreset(), job); }
    state.selectedStickerId = null;
    syncStickerInspector();
    syncExportControlsFromPreset(activePreset());
    schedulePreview();
  }

  function undo() {
    if (state.layoutEditing) { CreativeTools.editHistory(false); return; }
    const entry = state.undoStack.pop();
    if (!entry) return;
    state.redoStack.push({ snapshot: historySnapshot(), label: entry.label });
    restoreHistory(entry.snapshot);
    updateHistoryButtons();
    showToast(`已撤销：${entry.label}`);
  }

  function redo() {
    if (state.layoutEditing) { CreativeTools.editHistory(true); return; }
    const entry = state.redoStack.pop();
    if (!entry) return;
    state.undoStack.push({ snapshot: historySnapshot(), label: entry.label });
    restoreHistory(entry.snapshot);
    updateHistoryButtons();
    showToast(`已重做：${entry.label}`);
  }

  function updateHistoryButtons() {
    const history = state.layoutEditing ? CreativeTools.historyState() : { undo:state.undoStack.length, redo:state.redoStack.length };
    for (const id of ['btn-undo', 'btn-mobile-undo']) document.getElementById(id).disabled = !history.undo;
    for (const id of ['btn-redo', 'btn-mobile-redo']) document.getElementById(id).disabled = !history.redo;
  }

  function getSyncTargets(mode) {
    const source = activeJob();
    if (!source) return [];
    if (mode === 'selected') return state.jobs.filter(j => j.id !== source.id && state.selectedJobIds.has(j.id));
    if (mode === 'remaining') {
      const index = state.jobs.findIndex(j => j.id === source.id);
      return state.jobs.slice(index + 1);
    }
    return state.jobs.filter(j => j.id !== source.id);
  }

  function openSyncModal() {
    const source = activeJob();
    if (!source || state.jobs.length < 2) return showToast('请先导入至少两张照片', 'warn');
    const overlay = document.getElementById('sync-edits-overlay');
    if (!overlay) return;
    const remaining = getSyncTargets('remaining').length;
    const selected = getSyncTargets('selected').length;
    const all = getSyncTargets('all').length;
    document.getElementById('sync-remaining-count').textContent = remaining;
    document.getElementById('sync-selected-count').textContent = selected;
    document.getElementById('sync-all-count').textContent = all;
    document.getElementById('sync-source-summary').textContent = `以「${source.file.name}」为样板`;
    const defaultTarget = selected ? 'selected' : remaining ? 'remaining' : 'all';
    const radio = document.querySelector(`input[name="sync-target"][value="${defaultTarget}"]`);
    if (radio) radio.checked = true;
    overlay.hidden = false;
    document.getElementById('btn-sync-confirm')?.focus();
  }

  function closeSyncModal() {
    const overlay = document.getElementById('sync-edits-overlay');
    if (overlay) overlay.hidden = true;
    document.getElementById('btn-sync-edits').focus({preventScroll:true});
  }

  function pickInfoFields(info, keys) {
    const out = {};
    keys.forEach(key => { if (Object.prototype.hasOwnProperty.call(info, key)) out[key] = structuredClone(info[key]); });
    return out;
  }

  async function normalizedCropForTarget(source, target) {
    if (!source.cropRect) return null;
    const [sourceImage, targetImage] = await Promise.all([
      CanvasRenderer.loadPreviewSource(source.file), CanvasRenderer.loadPreviewSource(target.file),
    ]);
    const from = PhotoOrientation.size(sourceImage.width, sourceImage.height, source.orientation);
    const to = PhotoOrientation.size(targetImage.width, targetImage.height, source.orientation);
    const crop = source.cropRect;
    const sx = Math.min(to.width - 1, Math.round(crop.sx / from.width * to.width));
    const sy = Math.min(to.height - 1, Math.round(crop.sy / from.height * to.height));
    return {
      ...crop, sx, sy,
      sw: Math.max(1, Math.min(to.width - sx, Math.round(crop.sw / from.width * to.width))),
      sh: Math.max(1, Math.min(to.height - sy, Math.round(crop.sh / from.height * to.height))),
    };
  }

  async function applySyncEdits() {
    const source = activeJob();
    const mode = document.querySelector('input[name="sync-target"]:checked')?.value || 'remaining';
    const targets = getSyncTargets(mode);
    if (!source || !targets.length) return showToast('当前范围没有可同步的照片', 'warn');
    const syncFrame = document.getElementById('sync-frame-style').checked;
    const syncTextStyle = document.getElementById('sync-text-style').checked;
    const syncTextContent = document.getElementById('sync-text-content').checked;
    const syncCrop = document.getElementById('sync-crop').checked;
    const syncStickers = document.getElementById('sync-stickers').checked;
    if (![syncFrame, syncTextStyle, syncTextContent, syncCrop, syncStickers].some(Boolean)) return showToast('请至少选择一项同步内容', 'warn');

    const button = document.getElementById('btn-sync-confirm');
    const label = button?.querySelector('span');
    if (button) button.disabled = true;
    await pendingPhotoImports.get(source);
    recordHistory(`同步到 ${targets.length} 张照片`);
    const contentKeys = ['titleTemplate', 'subtitleTemplate', 'extraLines', ...CAPTION_TEXT_FIELDS];
    const sourcePreset = state.presets.find(p => p.id === source.presetId) || activePreset();
    const sourceFinalInfo = Object.assign({}, sourcePreset?.infoBar || {}, source.infoOverrides || {});
    const styleKeys = Object.keys(sourceFinalInfo).filter(key => !contentKeys.includes(key));

    try {
      for (let i = 0; i < targets.length; i++) {
        const target = targets[i];
        if (label) label.textContent = `同步中 ${i + 1}/${targets.length}`;
        if (syncFrame) {
          target.presetId = source.presetId;
          target.preserveSourceRatio = source.preserveSourceRatio;
          target.borderOverrides = structuredClone(source.borderOverrides || {});
          target.frameLayout = structuredClone(source.frameLayout || null);
        }
        if (syncTextStyle || syncTextContent) {
          const targetInfo = structuredClone(target.infoOverrides || {});
          if (syncTextStyle) {
            const preservedContent = pickInfoFields(targetInfo, contentKeys);
            target.infoOverrides = { ...pickInfoFields(sourceFinalInfo, styleKeys), ...preservedContent };
          }
          if (syncTextContent) {
            target.infoOverrides ||= targetInfo;
            Object.assign(target.infoOverrides, pickInfoFields(sourceFinalInfo, contentKeys));
            for (const key of CAPTION_TEXT_FIELDS) {
              if (sourceFinalInfo[key] === undefined) target.infoOverrides[key] = null;
            }
            target.overrides = structuredClone(source.overrides || {});
          }
        }
        if (syncCrop) {
          const crop = await normalizedCropForTarget(source, target);
          if (!syncFrame && target.frameLayout && (crop?.useOwnRatio || source.orientation || target.orientation)) {
            const frameRatio = target.frameLayout.photoW / target.frameLayout.photoH;
            const turned = ((source.orientation?.turns ?? 0) - (target.orientation?.turns ?? 0)) % 2;
            resizeCompositionFrame(target, crop ? crop.sw / crop.sh : turned ? 1 / frameRatio : frameRatio);
          }
          target.cropRect = crop;
          target.orientation = source.orientation;
          if (!crop && source.orientation) target.preserveSourceRatio = source.preserveSourceRatio;
        }
        if (syncStickers) target.stickers = structuredClone(source.stickers || []);
      }
      updateFilmstrip();
      scheduleSessionSave();
      closeSyncModal();
      if (state.layoutEditing) CreativeTools.refreshLayoutPhotos();
      showToast(`已将当前编辑同步到 ${targets.length} 张照片`);
    } catch (e) {
      showToast('同步失败：' + e.message, 'error');
    } finally {
      if (button) button.disabled = false;
      if (label) label.textContent = '开始同步';
    }
  }

  async function showOriginal() {
    const job = activeJob();
    const el = document.getElementById('original-preview');
    if (!job || !el) return;
    const blob = await window.ImageDecoder.toRenderableBlob(job.file);
    if (el.dataset.url) URL.revokeObjectURL(el.dataset.url);
    el.dataset.url = URL.createObjectURL(blob);
    el.src = el.dataset.url;
    el.hidden = false;
  }
  function hideOriginal() {
    const el = document.getElementById('original-preview');
    if (el) el.hidden = true;
  }

  function setupProductivityControls() {
    const search = document.getElementById('preset-search');
    search?.addEventListener('input', () => { state.presetQuery = search.value; filterAndRenderCards(); });
    document.addEventListener('keydown', e => {
      if (state.layoutEditing && (e.defaultPrevented || e.target.matches?.('input, select, textarea, [contenteditable]'))) return;
      if (e.key === 'Escape' && !document.getElementById('sync-edits-overlay')?.hidden) closeSyncModal();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) { e.preventDefault(); search?.focus(); }
    });
    document.getElementById('btn-undo')?.addEventListener('click', undo);
    document.getElementById('btn-redo')?.addEventListener('click', redo);
    document.getElementById('btn-mobile-undo').addEventListener('click', undo);
    document.getElementById('btn-mobile-redo').addEventListener('click', redo);
    document.getElementById('btn-sync-edits')?.addEventListener('click', () => openSyncModal());
    document.getElementById('btn-sync-cancel')?.addEventListener('click', closeSyncModal);
    document.getElementById('btn-sync-confirm')?.addEventListener('click', applySyncEdits);
    document.getElementById('sync-edits-overlay')?.addEventListener('click', e => { if (e.target.id === 'sync-edits-overlay') closeSyncModal(); });

    const compare = document.getElementById('btn-compare');
    ['pointerdown', 'touchstart'].forEach(type => compare?.addEventListener(type, e => { e.preventDefault(); showOriginal(); }));
    ['pointerup', 'pointerleave', 'pointercancel', 'touchend'].forEach(type => compare?.addEventListener(type, hideOriginal));

    document.getElementById('btn-reset-style')?.addEventListener('click', () => {
      const job = activeJob(); const preset = activePreset();
      if (!job || !preset) return;
      recordHistory('恢复预设');
      job.borderOverrides = { ...preset.border };
      job.infoOverrides = { ...preset.infoBar };
      job.frameLayout = null;
      fillInfoForm(job);
      fillBorderForm(preset, job); schedulePreview();
    });
    const filename = document.getElementById('output-filename');
    filename?.addEventListener('input', () => { state.exportFilenameTemplate = filename.value.trim() || '{name}_frame_{index}'; });
    const persist = document.getElementById('persist-originals');
    if (persist) {
      persist.checked = state.persistOriginals;
      persist.addEventListener('change', () => {
        state.persistOriginals = persist.checked;
        Storage.setSetting('persistOriginals', persist.checked);
        showToast(persist.checked ? '后续上传的原图将保存在本机' : '后续上传的原图仅供本次使用');
      });
    }
    updateStorageUsage();

    let beforeEdit = null;
    const panel = document.querySelector('.workspace');
    panel?.addEventListener('focusin', e => {
      const field = e.target;
      const photoField = state.layoutEditing ? field.closest('#tab-info,#tab-border') : !field.closest('.layout-controls');
      beforeEdit = field.matches('input,select,textarea') && photoField ? historySnapshot() : null;
    }, true);
    panel?.addEventListener('change', e => {
      if (beforeEdit && /input|select|textarea/i.test(e.target.tagName)) pushHistorySnapshot(beforeEdit, '调整参数');
      beforeEdit = null;
    }, true);
  }

  async function updateStorageUsage() {
    const el = document.getElementById('storage-usage');
    if (!el) return;
    try {
      const estimate = await SessionStore.estimate();
      if (!estimate) { el.textContent = '浏览器未提供'; return; }
      const mb = n => `${(n / 1024 / 1024).toFixed(n > 1024 * 1024 * 100 ? 0 : 1)} MB`;
      el.textContent = `${mb(estimate.usage)} / ${mb(estimate.quota)}`;
    } catch { el.textContent = '无法读取'; }
  }

  function setupAccessibility() {
    document.querySelectorAll('.panel-tab').forEach(btn => {
      const sync = () => btn.setAttribute('aria-selected', String(btn.classList.contains('active')));
      sync(); btn.addEventListener('click', () => document.querySelectorAll('.panel-tab').forEach(b => b.setAttribute('aria-selected', String(b.classList.contains('active')))));
    });
    document.querySelectorAll('.form-group > label:not([for])').forEach(label => {
      const control = label.parentElement.querySelector('input,select,textarea');
      if (control?.id) label.htmlFor = control.id;
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 裁切模式
  // ══════════════════════════════════════════════════════════════════════════
  function setupCropMode() {
    // Handle the topmost editor surface before document-level shortcuts.
    document.addEventListener('keydown', event => {
      if (event.isComposing || !['Escape', 'Enter'].includes(event.key)) return;
      if (document.querySelector('dialog[open]')) return;
      const picker = document.getElementById('photo-picker-overlay');
      if (picker && !picker.hidden) {
        if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closePhotoPicker(); }
        return;
      }
      const modal = document.querySelector('.modal-overlay:not([hidden])');
      if (modal) {
        if (event.key === 'Escape') {
          event.preventDefault(); event.stopImmediatePropagation();
          if (modal.id === 'sync-edits-overlay') closeSyncModal();
          else modal.querySelector('#btn-modal-cancel')?.click();
        }
        return;
      }
      if (state.cropMode || state.slotCropMode) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (!cropEditorInstance) return;
        if (state.slotCropMode) exitSlotCropMode(event.key === 'Enter');
        else exitCropMode(event.key === 'Enter');
      } else if (state.collageMode && event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation(); exitCollageMode();
      } else if (state.borderResizeMode && event.key === 'Escape') {
        event.preventDefault(); exitBorderResizeMode();
      }
    }, { capture:true });
    const btnEnter  = document.getElementById('btn-adjust-crop');
    const btnDone   = document.getElementById('btn-crop-done');
    const btnReset  = document.getElementById('btn-crop-reset');
    const btnCancel = document.getElementById('btn-crop-cancel');

    const cropResize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) cropEditorInstance?.resize(width, height, window.devicePixelRatio || 1);
    });
    cropResize.observe(document.getElementById('crop-overlay-inner'));

    btnEnter  && btnEnter.addEventListener('click',  () => enterCropMode());
    btnDone   && btnDone.addEventListener('click',   () => {
      if (state.slotCropMode) exitSlotCropMode(true);
      else exitCropMode(true);
    });
    btnReset  && btnReset.addEventListener('click',  () => cropEditorInstance?.resetToCenter());
    btnCancel && btnCancel.addEventListener('click', () => {
      if (state.slotCropMode) exitSlotCropMode(false);
      else exitCropMode(false);
    });

    document.getElementById('crop-transform-tools').addEventListener('click', event => {
      const action = event.target.closest('[data-photo-transform]')?.dataset.photoTransform;
      if (!action || !state.cropMode || !cropEditorInstance) return;
      cropEditorInstance.transform(action);
      updateCropTitle(activePreset(), cropEditorInstance.targetRatio);
    });

    // 锁定比例开关
    const btnLockRatio = document.getElementById('btn-crop-lock-ratio');
    btnLockRatio?.addEventListener('click', () => {
      if (!cropEditorInstance) return;
      cropEditorInstance.lockRatio = !cropEditorInstance.lockRatio;
      btnLockRatio.classList.toggle('active', cropEditorInstance.lockRatio);
      btnLockRatio.textContent = cropEditorInstance.lockRatio ? '🔒 锁定比例' : '🔓 自由比例';
    });
  }

  function updateCropButton() {
    const btn = document.getElementById('btn-adjust-crop');
    if (!btn) return;
    const job    = activeJob();
    const preset = activePreset();
    // 只要有照片就显示裁切按钮
    const show = !!(job && preset);
    btn.hidden = !show || (state.layoutEditing && !CreativeTools.framePresetTarget());

    // 若已有自定义裁切，加 dot 提示
    btn.classList.toggle('has-crop', !!(job?.cropRect || job?.orientation));

    // 文字工具始终随照片显示；即使关闭了信息文字，也能从这里重新启用。
    const btnTP = document.getElementById('btn-text-pos');
    if (btnTP) btnTP.hidden = !show;

    // 边框调整按钮：有照片时显示
    const btnBR = document.getElementById('btn-border-resize');
    if (btnBR) btnBR.hidden = !show;
    document.getElementById('btn-border-dimensions').hidden = !show;
  }

  function updateCropTitle(preset, ratio) {
    document.getElementById('crop-title').textContent = `${preset.name}  ·  ${formatRatio(ratio)}`;
  }

  function resizeCompositionFrame(job, ratio) {
    const frame = job.frameLayout;
    if (!frame?.photoW || !frame.photoH || Math.abs(ratio / (frame.photoW / frame.photoH) - 1) < 0.001) return;
    const longEdge = Math.max(frame.photoW, frame.photoH);
    const photoW = longEdge * Math.min(1, ratio);
    const photoH = longEdge * Math.min(1, 1 / ratio);
    job.frameLayout = {
      ...frame, photoW, photoH,
      canvasW: frame.canvasW - frame.photoW + photoW,
      canvasH: frame.canvasH - frame.photoH + photoH,
    };
  }

  async function enterCropMode() {
    const job = state.layoutEditing ? CreativeTools.framePresetTarget() : activeJob();
    if (!job) { showToast(state.layoutEditing ? '先点选要构图的照片图层。' : '请先上传照片','warn'); return; }

    const overlay = document.getElementById('crop-overlay');
    if (!overlay) return;

    if (state.layoutEditing) {
      if (job !== activeJob()) selectJob(job.id);
      CreativeTools.usePhotoFrame(job.id);
    }
    if (state.borderResizeMode) exitBorderResizeMode();
    if (state.textPosMode) exitTextPosMode();
    const btn = document.getElementById('btn-adjust-crop');
    if (btn) btn.disabled = true;

    try {
      await pendingPhotoImports.get(job);
      const preset = activePreset();
      if (!preset || job !== activeJob()) return;
      const source = await CanvasRenderer.loadPreviewSource(job.file);
      if (job !== activeJob()) return;
      const { crop } = CanvasRenderer.getComposition(source.width, source.height, preset, job);
      const targetRatio = crop.sw / crop.sh;
      updateCropTitle(preset, targetRatio);

      closeMobilePanel();
      document.getElementById('crop-transform-tools').hidden = false;
      overlay.hidden = false;
      state.cropMode = true;
      editorUI.refreshFrameOutline?.();
      updateStickerTransformHandle();

      const cropCanvas = document.getElementById('crop-canvas');
      const inner      = document.getElementById('crop-overlay-inner');
      const dpr        = window.devicePixelRatio || 1;

      // 延一帧让 overlay 完成 layout
      await new Promise(r => requestAnimationFrame(r));

      const rect = inner.getBoundingClientRect();
      cropCanvas.width  = Math.round(rect.width  * dpr);
      cropCanvas.height = Math.round(rect.height * dpr);
      cropCanvas.style.width  = rect.width  + 'px';
      cropCanvas.style.height = rect.height + 'px';

      cropEditorInstance = new CropEditor(cropCanvas, source.image, targetRatio, dpr, {
        width: source.width, height: source.height, orientation: job.orientation,
        roundOpening: (job.borderOverrides?.instant ?? preset.border?.instant)?.opening === 'round',
      });
      cropEditorInstance.setFromCropRect(crop);
      cropHistorySnapshot = historySnapshot();

      // 初始化锁定比例按钮状态
      const btnLockRatio = document.getElementById('btn-crop-lock-ratio');
      if (btnLockRatio) {
        btnLockRatio.classList.toggle('active', cropEditorInstance.lockRatio);
        btnLockRatio.textContent = cropEditorInstance.lockRatio ? '🔒 锁定比例' : '🔓 自由比例';
      }

    } catch (e) {
      showToast('进入裁切模式失败: ' + e.message, 'error');
      overlay.hidden = true;
      state.cropMode = false;
      updateStickerTransformHandle();
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function exitCropMode(apply = true) {
    if (apply && cropEditorInstance) {
      const job = activeJob();
      if (job && job.id === cropHistorySnapshot?.activeJobId) {
        const crop = cropEditorInstance.getCropData();
        const { width, height } = cropEditorInstance.size;
        const fullPhoto = crop.sx === 0 && crop.sy === 0 && crop.sw === width && crop.sh === height;
        resizeCompositionFrame(job, crop.sw / crop.sh);
        job.orientation = cropEditorInstance.orientation;
        job.cropRect = fullPhoto ? null : { ...crop, useOwnRatio: true };
        if (fullPhoto) job.preserveSourceRatio = true;
        pushHistorySnapshot(cropHistorySnapshot, '调整构图');
      }
    }
    cropHistorySnapshot = null;
    if (cropEditorInstance) { cropEditorInstance.destroy(); cropEditorInstance = null; }
    const overlay = document.getElementById('crop-overlay');
    if (overlay) overlay.hidden = true;
    state.cropMode = false;
    updateStickerTransformHandle();
    updateCropButton();
    if (apply) {
      filterAndRenderCards();
      schedulePreview();
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 拼图模式
  // ══════════════════════════════════════════════════════════════════════════
  function createDefaultCollageStyle(layout) {
    return {
      ...layout.border,
      backgroundMode: layout.border?.backgroundMode || 'solid',
      backgroundColor2: layout.border?.backgroundColor2 || '#DED7CA',
      canvasRatio: 'auto', layoutScale: 1, layoutAlignX: 'center', layoutAlignY: 'center',
      outerMargin: 0, balanceEmptyInfo: true,
      cellGap: 0, cellRadius: 0, cellStroke: 0, cellStrokeColor: '#FFFFFF',
      cellShadow: false, textureOpacity: .14,
    };
  }

  function syncCollageStyleControls() {
    const style = state.collageStyle;
    setVal('collage-canvas-ratio', style.canvasRatio ?? 'auto');
    setVal('collage-scale', style.layoutScale ?? 1);
    setVal('collage-margin', style.outerMargin ?? 0);
    setVal('collage-background-mode', style.backgroundMode);
    setVal('collage-bg-color', style.color || '#FFFFFF');
    setVal('collage-bg-color-2', style.backgroundColor2 || '#DED7CA');
    setVal('collage-gap', style.cellGap || 0);
    setVal('collage-radius', style.cellRadius || 0);
    setVal('collage-stroke', style.cellStroke || 0);
    setVal('collage-stroke-color', style.cellStrokeColor || '#FFFFFF');
    const balance = document.getElementById('collage-balance-empty');
    if (balance) balance.checked = style.balanceEmptyInfo !== false;
    const shadow = document.getElementById('collage-shadow');
    if (shadow) shadow.checked = Boolean(style.cellShadow);
    const labels = {
      'collage-scale-label': `${Math.round((style.layoutScale ?? 1) * 100)}%`,
      'collage-margin-label': `${((style.outerMargin || 0) * 100).toFixed(1)}%`,
      'collage-gap-label': `${((style.cellGap || 0) * 100).toFixed(1)}%`,
      'collage-radius-label': `${((style.cellRadius || 0) * 100).toFixed(1)}%`,
    };
    Object.entries(labels).forEach(([id, value]) => {
      const label = document.getElementById(id); if (label) label.textContent = value;
    });
    document.querySelectorAll('[data-collage-align]').forEach(button => {
      const [x, y] = button.dataset.collageAlign.split(',');
      button.classList.toggle('active', x === style.layoutAlignX && y === style.layoutAlignY);
      button.setAttribute('aria-pressed', String(x === style.layoutAlignX && y === style.layoutAlignY));
    });
  }

  function setupCollageMode() {
    document.getElementById('btn-collage-cancel')
      ?.addEventListener('click', () => exitCollageMode());
    document.getElementById('btn-collage-export')
      ?.addEventListener('click', () => doExportCollage());

    const titleInput    = document.getElementById('collage-title-input');
    const subtitleInput = document.getElementById('collage-subtitle-input');
    titleInput?.addEventListener('input', () => {
      if (state.collageLayout) scheduleCollagePreview();
    });
    subtitleInput?.addEventListener('input', () => {
      if (state.collageLayout) scheduleCollagePreview();
    });
    const collageStyleControls = {
      'collage-gap': ['cellGap', Number], 'collage-radius': ['cellRadius', Number],
      'collage-scale': ['layoutScale', Number], 'collage-margin': ['outerMargin', Number],
      'collage-canvas-ratio': ['canvasRatio', String], 'collage-balance-empty': ['balanceEmptyInfo', Boolean],
      'collage-background-mode': ['backgroundMode', String], 'collage-bg-color': ['color', String],
      'collage-bg-color-2': ['backgroundColor2', String], 'collage-stroke': ['cellStroke', Number],
      'collage-stroke-color': ['cellStrokeColor', String], 'collage-shadow': ['cellShadow', Boolean],
    };
    Object.entries(collageStyleControls).forEach(([id, [key, Type]]) => {
      const control = document.getElementById(id);
      control?.addEventListener('input', () => {
        state.collageStyle[key] = Type === Boolean ? control.checked : Type(control.value);
        syncCollageStyleControls();
        scheduleCollagePreview();
      });
    });
    document.querySelectorAll('[data-collage-align]').forEach(button => {
      button.addEventListener('click', () => {
        const [x, y] = button.dataset.collageAlign.split(',');
        state.collageStyle.layoutAlignX = x;
        state.collageStyle.layoutAlignY = y;
        syncCollageStyleControls();
        scheduleCollagePreview();
      });
    });
    document.getElementById('btn-collage-reset-style')?.addEventListener('click', () => {
      if (!state.collageLayout) return;
      state.collageStyle = createDefaultCollageStyle(state.collageLayout);
      syncCollageStyleControls();
      scheduleCollagePreview();
    });
    document.getElementById('btn-collage-shuffle')?.addEventListener('click', () => {
      const movable = state.collageCells.map((c,i) => c.locked ? -1 : i).filter(i => i >= 0);
      for (let k = movable.length - 1; k > 0; k--) {
        const i = movable[k], j = movable[Math.floor(Math.random() * (k + 1))];
        [state.collageCells[i], state.collageCells[j]] = [state.collageCells[j], state.collageCells[i]];
      }
      updateSlotList();
      scheduleCollagePreview();
    });

    // 照片选择器取消
    document.getElementById('btn-picker-cancel')
      ?.addEventListener('click', closePhotoPicker);
    document.getElementById('photo-picker-overlay')
      ?.addEventListener('click', e => {
        if (e.target.id === 'photo-picker-overlay') closePhotoPicker();
      });
  }

  function enterCollageMode(layout, photos = state.jobs, resume = false) {
    if (state.collageMode) exitCollageMode();
    // 退出普通裁切模式（若有）
    if (state.cropMode) exitCropMode(false);

    // 深拷贝布局（避免污染原始定义）
    state.collageLayout = JSON.parse(JSON.stringify(layout));
    state.collageCells  = Array.from({ length: layout.cellCount }, () => ({ file: null, cropRect: null }));
    state.collageActiveSlot = -1;
    state.collageStyle = createDefaultCollageStyle(layout);
    state.collageMode = true;
    closeMobilePanel();

    // 自动预填已上传的照片
    if (state.jobs.length > 0) {
      photos.slice(0, layout.cellCount).forEach((job, i) => {
        state.collageCells[i].file = job.file;
      });
    }

    const overlay = document.getElementById('collage-overlay');
    if (overlay) overlay.hidden = false;

    const nameEl = document.getElementById('collage-layout-name');
    if (nameEl) nameEl.textContent = Storage.getDisplayName(layout);

    setVal('collage-title-input',    '');
    setVal('collage-subtitle-input', '');
    syncCollageStyleControls();

    CollageStudio.opened(resume);
    updateSlotList();
    scheduleCollagePreview();


  }

  function exitCollageMode() {
    if (state.collageMode) CollageStudio.closed();
    CollageRenderer.clearPreviewCache();
    clearTimeout(collagePreviewDebounce);
    if (collagePreviewFrame !== null) cancelAnimationFrame(collagePreviewFrame);
    collagePreviewFrame = null;
    ++collageRenderVersion;
    const overlay = document.getElementById('collage-overlay');
    if (overlay) overlay.hidden = true;
    state.collageMode   = false;
    state.collageLayout = null;
    state.collageCells  = [];
    state.collageActiveSlot = -1;
  }

  let collageRenderVersion = 0, collageRenderBusy = false, collageRenderQueued = false, collagePreviewFrame = null;
  function scheduleCollagePreview(immediate = false) {
    ++collageRenderVersion;
    clearTimeout(collagePreviewDebounce);
    if (immediate) {
      if (collagePreviewFrame === null) collagePreviewFrame = requestAnimationFrame(() => {
        collagePreviewFrame = null; renderCollagePreview();
      });
    } else {
      if (collagePreviewFrame !== null) cancelAnimationFrame(collagePreviewFrame);
      collagePreviewFrame = null;
      collagePreviewDebounce = setTimeout(renderCollagePreview, 150);
    }
  }

  async function renderCollagePreview() {
    if (!state.collageMode || !state.collageLayout) return;
    if (collageRenderBusy) { collageRenderQueued = true; return; }
    collageRenderBusy = true;
    const layout = state.collageLayout;
    const version = collageRenderVersion;

    const titleInput    = document.getElementById('collage-title-input');
    const subtitleInput = document.getElementById('collage-subtitle-input');
    const infoOverride  = {
      titleTemplate:    titleInput?.value.trim()    || '',
      subtitleTemplate: subtitleInput?.value.trim() || '',
    };

    try {
      const canvas = await CollageRenderer.renderPreview(
        layout, state.collageCells, infoOverride, state.collageStyle, 1000
      );
      const preview = document.getElementById('collage-canvas');
      if (!preview || version !== collageRenderVersion || !state.collageMode) { canvas.width = canvas.height = 0; return; }
      if (preview.width !== canvas.width) preview.width = canvas.width;
      if (preview.height !== canvas.height) preview.height = canvas.height;
      preview.getContext('2d').clearRect(0, 0, preview.width, preview.height);
      preview.getContext('2d').drawImage(canvas, 0, 0);
      CollageStudio.rendered(canvas);
      canvas.width = canvas.height = 0;
    } catch (e) {
      console.error('[CollagePreview]', e);
    } finally {
      collageRenderBusy = false;
      if (collageRenderQueued) { collageRenderQueued = false; scheduleCollagePreview(true); }
    }
  }

  function updateSlotList() {
    const container = document.getElementById('collage-slot-list');
    if (!container || !state.collageLayout) return;
    container.innerHTML = '';

    state.collageCells.forEach((cell, i) => {
      const card = document.createElement('div');
      card.className = 'collage-slot-card' + (cell.file ? ' slot-assigned' : '');
      card.dataset.slot = i;

      // 序号
      const num = document.createElement('span');
      num.className = 'collage-slot-num';
      num.textContent = i + 1;
      card.appendChild(num);

      // 缩略图
      const thumb = document.createElement('div');
      thumb.className = 'collage-slot-thumb';
      if (cell.file) {
        const job = state.jobs.find(j => j.file === cell.file);
        if (job?.thumbUrl) {
          const img = document.createElement('img');
          img.src = job.thumbUrl;
          thumb.appendChild(img);
        } else {
          thumb.innerHTML = '<span class="collage-slot-thumb-empty">·</span>';
        }
      } else {
        thumb.innerHTML = '<span class="collage-slot-thumb-empty">+</span>';
      }
      card.appendChild(thumb);

      // 文件名
      const meta = document.createElement('div');
      meta.className = 'collage-slot-meta';
      const fname = document.createElement('div');
      if (cell.file) {
        fname.className = 'collage-slot-filename';
        fname.textContent = cell.file.name.replace(/\.[^.]+$/, '');
      } else {
        fname.className = 'collage-slot-empty-label';
        fname.textContent = '未分配';
      }
      meta.appendChild(fname);
      card.appendChild(meta);

      // 操作按钮
      const actions = document.createElement('div');
      actions.className = 'collage-slot-actions';

      const assignBtn = document.createElement('button');
      assignBtn.className = 'collage-slot-btn';
      assignBtn.textContent = cell.file ? '换图' : '选图';
      assignBtn.addEventListener('click', e => { e.stopPropagation(); openPhotoPicker(i); });
      actions.appendChild(assignBtn);
      const focusBtn = document.createElement('button'); focusBtn.className='collage-slot-btn'; focusBtn.textContent='编辑';
      focusBtn.addEventListener('click',e=>{e.stopPropagation();CollageStudio.select(i);}); actions.appendChild(focusBtn);

      if (cell.file) {
        const cropBtn = document.createElement('button');
        cropBtn.className = 'collage-slot-btn' + (cell.cropRect ? ' has-crop' : '');
        cropBtn.textContent = cell.cropRect ? '✓裁切' : '裁切';
        cropBtn.addEventListener('click', e => { e.stopPropagation(); enterSlotCropMode(i); });
        actions.appendChild(cropBtn);

        const clearBtn = document.createElement('button');
        clearBtn.className = 'collage-slot-btn';
        clearBtn.textContent = '×';
        clearBtn.title = '移除';
        clearBtn.addEventListener('click', e => {
          e.stopPropagation();
          state.collageCells[i] = { file: null, cropRect: null };
          updateSlotList();
          scheduleCollagePreview();
        });
        actions.appendChild(clearBtn);
      }

      card.appendChild(actions);
      card.addEventListener('click', () => openPhotoPicker(i));
      container.appendChild(card);
    });
  }

  function openPhotoPicker(slotIndex) {
    state.collageActiveSlot = slotIndex;
    const overlay = document.getElementById('photo-picker-overlay');
    const grid    = document.getElementById('photo-picker-grid');
    if (!overlay || !grid) return;

    grid.innerHTML = '';
    if (state.jobs.length === 0) {
      grid.innerHTML = '<div class="photo-picker-empty">请先上传照片</div>';
    } else {
      state.jobs.forEach(job => {
        const item = document.createElement('div');
        item.className = 'photo-picker-item';
        if (job.thumbUrl) {
          const img = document.createElement('img');
          img.src = job.thumbUrl;
          item.appendChild(img);
        }
        item.addEventListener('click', () => {
          assignSlotPhoto(slotIndex, job.file);
          closePhotoPicker();
        });
        grid.appendChild(item);
      });
    }
    overlay.hidden = false;
  }

  function closePhotoPicker() {
    const overlay = document.getElementById('photo-picker-overlay');
    if (overlay) overlay.hidden = true;
    state.collageActiveSlot = -1;
  }

  function assignSlotPhoto(slotIndex, file) {
    if (slotIndex < 0 || slotIndex >= state.collageCells.length) return;
    state.collageCells[slotIndex] = { ...state.collageCells[slotIndex], file, cropRect: null, frame:undefined };
    CollageStudio.changed();
    updateSlotList();
    scheduleCollagePreview();
  }

  async function enterSlotCropMode(slotIndex) {
    const cell   = state.collageCells[slotIndex];
    const layout = state.collageLayout;
    if (!cell?.file || !layout) return;
    if (state.borderResizeMode) exitBorderResizeMode();
    if (state.textPosMode) exitTextPosMode();
    closeMobilePanel();

    const cellDef    = layout.cells[slotIndex];
    const cellRatio  = CollageStudio.cellRatio(slotIndex) || cellDef.w / cellDef.h;
    const img        = await ImageDecoder.load(cell.file);

    // 隐藏拼图 overlay，显示裁切 overlay（复用同一个）
    const collageOverlay = document.getElementById('collage-overlay');
    if (collageOverlay) collageOverlay.hidden = true;

    const cropOverlay = document.getElementById('crop-overlay');
    if (!cropOverlay) return;

    const titleEl = document.getElementById('crop-title');
    if (titleEl) titleEl.textContent = `格子 ${slotIndex + 1}  ·  ${formatRatio(cellRatio)}`;

    document.getElementById('crop-transform-tools').hidden = true;
    cropOverlay.hidden = false;
    state.slotCropMode  = true;
    state.slotCropIndex = slotIndex;
    updateStickerTransformHandle();

    const cropCanvas = document.getElementById('crop-canvas');
    const inner      = document.getElementById('crop-overlay-inner');
    const dpr        = window.devicePixelRatio || 1;
    await new Promise(r => requestAnimationFrame(r));

    const rect = inner.getBoundingClientRect();
    cropCanvas.width  = Math.round(rect.width  * dpr);
    cropCanvas.height = Math.round(rect.height * dpr);
    cropCanvas.style.width  = rect.width  + 'px';
    cropCanvas.style.height = rect.height + 'px';

    cropEditorInstance = new CropEditor(cropCanvas, img, cellRatio, dpr);
    if (cell.cropRect) cropEditorInstance.setFromCropRect(cell.cropRect);


  }

  function exitSlotCropMode(apply) {

    if (apply && cropEditorInstance) {
      const idx = state.slotCropIndex;
      if (idx >= 0 && idx < state.collageCells.length) {
        state.collageCells[idx].cropRect = cropEditorInstance.getCropData();
      }
    }
    if (cropEditorInstance) { cropEditorInstance.destroy(); cropEditorInstance = null; }

    const cropOverlay    = document.getElementById('crop-overlay');
    const collageOverlay = document.getElementById('collage-overlay');
    if (cropOverlay)    cropOverlay.hidden    = true;
    if (collageOverlay) collageOverlay.hidden = false;

    state.slotCropMode  = false;
    state.slotCropIndex = -1;
    updateStickerTransformHandle();

    updateSlotList();
    if (apply) { scheduleCollagePreview(); CollageStudio.changed(); }
  }

  async function doExportCollage() {
    const layout = state.collageLayout;
    if (!layout) return;

    if (state.collageCells.every(c => !c.file)) {
      showToast('请至少为一个格子分配照片', 'warn');
      return;
    }

    const btn = document.getElementById('btn-collage-export');
    const label = btn.querySelector('.mobile-action-label');
    btn.disabled = true;
    btn.setAttribute('aria-label', '导出中');
    label.textContent = '导出中…';

    try {
      const titleEl    = document.getElementById('collage-title-input');
      const subtitleEl = document.getElementById('collage-subtitle-input');
      const infoOverride = {
        titleTemplate:    titleEl?.value.trim()    || layout.infoBar?.titleTemplate    || '',
        subtitleTemplate: subtitleEl?.value.trim() || layout.infoBar?.subtitleTemplate || '',
        enabled: layout.infoBar?.enabled !== false,
      };

      const longEdge = state.exportLongEdge || layout.output?.longEdge || 3000;
      const canvas = await CollageRenderer.render(
        layout, state.collageCells, infoOverride, longEdge, state.collageStyle
      );

      const fmt     = state.exportFormat || layout.output?.format || 'jpeg';
      const quality = (state.exportQuality || layout.output?.quality || 95) / 100;
      const blob = await CanvasRenderer.canvasToBlob(canvas, fmt, quality);
      const a = document.createElement('a');
      a.href     = URL.createObjectURL(blob);
      a.download = `collage-${layout.id}-${Date.now()}.${fmt === 'png' ? 'png' : 'jpg'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      showToast('拼图已导出！');
      canvas.width = canvas.height = 0;

    } catch (e) {
      showToast('导出失败: ' + e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.setAttribute('aria-label', '导出拼图');
      label.textContent = '导出拼图';
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 额外文字行 UI
  // ══════════════════════════════════════════════════════════════════════════
  function rebuildExtraLinesList(job) {
    const container = document.getElementById('extra-lines-list');
    if (!container) return;
    container.innerHTML = '';

    const preset  = activePreset();
    // 合并：预设 extraLines + job override extraLines（override 优先）
    const baseLines = (preset?.infoBar?.extraLines) || [];
    const overLines = job?.infoOverrides?.extraLines;
    // 若 job override 有 extraLines，使用它；否则用 preset 的（显示但不可编辑默认值）
    const lines = overLines !== undefined ? overLines : [...baseLines];

    if (lines.length === 0) return;

    lines.forEach((line, i) => {
      const item = document.createElement('div');
      item.className = 'extra-line-item';

      // 顶行：序号 + 内容输入 + 删除
      const header = document.createElement('div');
      header.className = 'extra-line-header';

      const idx = document.createElement('span');
      idx.className = 'extra-line-index';
      idx.textContent = i + 1;
      header.appendChild(idx);

      const tplInput = document.createElement('input');
      tplInput.type = 'text';
      tplInput.className = 'extra-line-template';
      tplInput.value = line.template || '';
      tplInput.placeholder = '内容，支持 {location} {camera} 等变量';
      tplInput.addEventListener('input', () => {
        ensureExtraLinesOverride(job, baseLines);
        job.infoOverrides.extraLines[i].template = tplInput.value;
        schedulePreview();
      });
      header.appendChild(tplInput);

      const delBtn = document.createElement('button');
      delBtn.className = 'extra-line-del';
      delBtn.textContent = '×';
      delBtn.title = '删除';
      delBtn.addEventListener('click', () => {
        ensureExtraLinesOverride(job, baseLines);
        job.infoOverrides.extraLines.splice(i, 1);
        rebuildExtraLinesList(job);
        schedulePreview();
      });
      header.appendChild(delBtn);
      item.appendChild(header);

      // 第二行：字体 + 字号
      const opts = document.createElement('div');
      opts.className = 'extra-line-opts';

      const fontSel = document.createElement('select');
      fontSel.setAttribute('aria-label', `额外文字行 ${i + 1} 字体`);
      FontLibrary.populate(fontSel, line.font || '', { inherit: true });
      fontSel.addEventListener('change', () => {
        ensureExtraLinesOverride(job, baseLines);
        job.infoOverrides.extraLines[i].font = fontSel.value;
        schedulePreview();
      });
      opts.appendChild(fontSel);

      const sizeInput = document.createElement('input');
      sizeInput.type = 'number';
      sizeInput.min = '0.5'; sizeInput.max = '6'; sizeInput.step = '0.1';
      sizeInput.value = line.fontSize ? (line.fontSize * 100).toFixed(1) : '';
      sizeInput.placeholder = '大小%';
      sizeInput.title = '字号（% 短边）';
      sizeInput.addEventListener('change', () => {
        ensureExtraLinesOverride(job, baseLines);
        const v = parseFloat(sizeInput.value);
        job.infoOverrides.extraLines[i].fontSize = isNaN(v) ? 0 : v / 100;
        schedulePreview();
      });
      opts.appendChild(sizeInput);
      item.appendChild(opts);

      container.appendChild(item);
    });
  }

  function ensureExtraLinesOverride(job, baseLines) {
    if (!job) return;
    if (!job.infoOverrides) job.infoOverrides = {};
    if (!Array.isArray(job.infoOverrides.extraLines)) {
      // 深拷贝 preset 的 extraLines 作为起点
      job.infoOverrides.extraLines = baseLines.map(l => ({ ...l }));
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 边框拖拽调整
  // ══════════════════════════════════════════════════════════════════════════
  function frameFromLayout(layout) {
    return {
      canvasW: layout.canvasW,
      canvasH: layout.canvasH,
      photoX: layout.bLeft,
      photoY: layout.bTop,
      photoW: layout.photoW,
      photoH: layout.photoH,
      referencePhotoLong: Math.max(layout.photoW, layout.photoH),
    };
  }

  function ensureFrameLayout(job) {
    const layout = CanvasRenderer.getLastLayout();
    if (!job || (!job.frameLayout && !layout)) return null;
    return job.frameLayout ??= frameFromLayout(layout);
  }

  function syncBorderOverridesFromFrame(job) {
    const f = job?.frameLayout;
    if (!f) return;
    const shorter = Math.max(1, Math.min(f.photoW, f.photoH));
    job.borderOverrides = job.borderOverrides || {};
    job.borderOverrides.left = f.photoX / shorter;
    job.borderOverrides.top = f.photoY / shorter;
    job.borderOverrides.right = Math.max(0, f.canvasW - f.photoX - f.photoW) / shorter;
    job.borderOverrides.bottom = Math.max(0, f.canvasH - f.photoY - f.photoH) / shorter;
  }

  function syncBorderInputs(job) {
    ['top', 'bottom', 'left', 'right'].forEach(dir => {
      const value = job.borderOverrides?.[dir];
      if (value == null) return;
      const slider = document.getElementById(`border-${dir}`);
      const number = document.getElementById(`border-${dir}-num`);
      if (slider) slider.value = value;
      if (number) number.value = (value * 100).toFixed(1);
    });
    updateControlGroupSummaries();
  }

  function snapCoordinate(value, targets, threshold) {
    if (!state.frameSnapEnabled) return { value, target: null };
    let nearest = null;
    let distance = threshold + 1;
    for (const target of targets) {
      const d = Math.abs(value - target);
      if (d < distance) { nearest = target; distance = d; }
    }
    return distance <= threshold ? { value: nearest, target: nearest } : { value, target: null };
  }

  function snapMovingRect(position, size, containerSize, threshold, extraGuides = []) {
    if (!state.frameSnapEnabled || threshold < 0) return { value: position, guide: null };
    const guides = [0, containerSize / 3, containerSize / 2, containerSize * 2 / 3, containerSize, ...extraGuides];
    const anchors = [0, size / 2, size];
    let best = { value: position, guide: null, distance: threshold + 1 };
    for (const guide of guides) {
      for (const anchor of anchors) {
        const candidate = guide - anchor;
        const distance = Math.abs(position - candidate);
        if (distance < best.distance) best = { value: candidate, guide, distance };
      }
    }
    return best.distance <= threshold ? best : { value: position, guide: null };
  }

  function positionPhotoMover(rect, frame) {
    const mover = document.getElementById('frame-photo-mover');
    if (!mover || !rect || !frame) return;
    const scaleX = rect.width / frame.canvasW;
    const scaleY = rect.height / frame.canvasH;
    mover.style.left = (rect.left + frame.photoX * scaleX) + 'px';
    mover.style.top = (rect.top + frame.photoY * scaleY) + 'px';
    mover.style.width = (frame.photoW * scaleX) + 'px';
    mover.style.height = (frame.photoH * scaleY) + 'px';
  }

  function updateFrameGrid(rect, frame, snapX = null, snapY = null) {
    const grid = document.getElementById('frame-grid');
    if (!grid || !rect || !frame) return;
    grid.style.left = rect.left + 'px';
    grid.style.top = rect.top + 'px';
    grid.style.width = rect.width + 'px';
    grid.style.height = rect.height + 'px';
    grid.classList.toggle('visible', state.frameGridEnabled || snapX != null || snapY != null);
    grid.querySelectorAll('.frame-grid-line').forEach(line => {
      const ratio = Number(line.dataset.ratio);
      if (line.dataset.axis === 'x') {
        line.style.left = (ratio * 100) + '%';
        line.classList.toggle('snap-active', snapX != null && Math.abs(snapX / frame.canvasW - ratio) < 0.002);
      } else {
        line.style.top = (ratio * 100) + '%';
        line.classList.toggle('snap-active', snapY != null && Math.abs(snapY / frame.canvasH - ratio) < 0.002);
      }
    });
  }

  function queueBorderPreview() {
    if (_rafPreview) return;
    _rafPreview = requestAnimationFrame(() => {
      _rafPreview = null;
      renderPreviewForce();
    });
  }

  function scheduleBorderOverlaySync() {
    const stickerActive = state.activeTab === 'stickers' && !!selectedSticker() &&
      !state.cropMode && !state.slotCropMode && !state.borderResizeMode && !state.textPosMode;
    if ((!state.borderResizeMode && !state.textPosMode && !stickerActive) || _borderDragState || _borderOverlaySyncRaf) return;
    _borderOverlaySyncRaf = requestAnimationFrame(() => {
      _borderOverlaySyncRaf = null;
      if (state.borderResizeMode && !_borderDragState) updateBorderResizeHandles();
      if (state.textPosMode) updateTextPosHandle();
      if (state.activeTab === 'stickers') updateStickerTransformHandle();
    });
  }

  function finishBorderDrag(event) {
    const drag = _borderDragState;
    if (!drag || (event && drag.pointer !== event.pointerId)) return;
    _borderDragState = null;
    if (_rafPreview) { cancelAnimationFrame(_rafPreview); _rafPreview = null; }
    if (drag.target.hasPointerCapture(drag.pointer)) drag.target.releasePointerCapture(drag.pointer);
    document.body.classList.remove('border-frame-dragging');
    drag.target.classList.remove('dragging');
    if (drag.moved && event?.type !== 'pointerup') {
      drag.job.frameLayout = drag.previousFrame;
      drag.job.borderOverrides = drag.previousBorder;
      if (drag.job === activeJob()) fillBorderForm(activePreset(),drag.job);
      scheduleSessionSave();
    } else if (drag.moved) pushHistorySnapshot(drag.historySnapshot, '调整边框');
    else if (drag.type === 'move' && event?.type === 'pointerup') editorUI.selectAtCanvasPoint(event);
    renderPreview();
  }

  function setupBorderResizeMode() {
    document.getElementById('btn-frame-done').onclick = () => {
      if (state.layoutEditing) editorUI.inspectLayout();
      else exitBorderResizeMode();
      document.getElementById('btn-border-resize').focus({preventScroll:true});
    };
    for (const id of ['btn-border-resize','btn-border-dimensions']) document.getElementById(id).addEventListener('click', () => {
      if (state.borderResizeMode) exitBorderResizeMode();
      else if (state.layoutEditing) editorUI.openPhotoTools('border');
      else if (activeJob()) {
        if (matchMedia('(max-width: 768px)').matches) closeMobilePanel();
        editorUI.selectFrameLayer('border',false);
      }
    });

    const onBorderDragMove = (e) => {
      if (_borderDragState?.pointer !== e.pointerId) return;
      e.preventDefault();
      const drag = _borderDragState;
      const job = activeJob();
      if (!job) return;
      if (!drag.moved && Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY) < 3) return;
      drag.moved = true;
      const start = drag.startFrame;
      const frame = { ...start };
      const dx = (e.clientX - drag.startX) / drag.initialScaleX;
      const dy = (e.clientY - drag.startY) / drag.initialScaleY;
      const movesLeft = drag.corner.includes('l');
      const movesRight = drag.corner.includes('r');
      const movesTop = drag.corner.includes('t');
      const movesBottom = drag.corner.includes('b');
      const minPhoto = 40;
      drag.snapX = null;
      drag.snapY = null;
      const thresholdX = e.altKey ? -1 : 8 / drag.initialScaleX;
      const thresholdY = e.altKey ? -1 : 8 / drag.initialScaleY;

      if (drag.type === 'move') {
        const snappedX = snapMovingRect(start.photoX + dx, start.photoW, start.canvasW, thresholdX);
        const snappedY = snapMovingRect(start.photoY + dy, start.photoH, start.canvasH, thresholdY);
        frame.photoX = Math.max(0, Math.min(start.canvasW - start.photoW, snappedX.value));
        frame.photoY = Math.max(0, Math.min(start.canvasH - start.photoH, snappedY.value));
        frame.photoW = start.photoW;
        frame.photoH = start.photoH;
        drag.snapX = snappedX.guide;
        drag.snapY = snappedY.guide;
      } else if (drag.type === 'inner') {
        const xTargets = [0, start.canvasW / 3, start.canvasW / 2, start.canvasW * 2 / 3, start.canvasW];
        const yTargets = [0, start.canvasH / 3, start.canvasH / 2, start.canvasH * 2 / 3, start.canvasH];
        let left = start.photoX;
        let right = start.photoX + start.photoW;
        let top = start.photoY;
        let bottom = start.photoY + start.photoH;

        if (movesLeft) {
          const snapped = snapCoordinate(start.photoX + dx, [...xTargets, start.canvasW - right], thresholdX);
          left = Math.max(0, Math.min(right - minPhoto, snapped.value));
          drag.snapX = snapped.target;
        }
        if (movesRight) {
          const snapped = snapCoordinate(right + dx, [...xTargets, start.canvasW - left], thresholdX);
          right = Math.min(start.canvasW, Math.max(left + minPhoto, snapped.value));
          drag.snapX = snapped.target;
        }
        if (movesTop) {
          const snapped = snapCoordinate(start.photoY + dy, [...yTargets, start.canvasH - bottom], thresholdY);
          top = Math.max(0, Math.min(bottom - minPhoto, snapped.value));
          drag.snapY = snapped.target;
        }
        if (movesBottom) {
          const snapped = snapCoordinate(bottom + dy, [...yTargets, start.canvasH - top], thresholdY);
          bottom = Math.min(start.canvasH, Math.max(top + minPhoto, snapped.value));
          drag.snapY = snapped.target;
        }
        frame.photoX = left;
        frame.photoY = top;
        frame.photoW = right - left;
        frame.photoH = bottom - top;
      } else {
        if (movesLeft) {
          const maxDelta = start.photoX;
          const delta = Math.min(maxDelta, dx);
          frame.canvasW = start.canvasW - delta;
          frame.photoX = start.photoX - delta;
        }
        if (movesRight) frame.canvasW = Math.max(start.photoX + start.photoW, start.canvasW + dx);
        if (movesTop) {
          const maxDelta = start.photoY;
          const delta = Math.min(maxDelta, dy);
          frame.canvasH = start.canvasH - delta;
          frame.photoY = start.photoY - delta;
        }
        if (movesBottom) frame.canvasH = Math.max(start.photoY + start.photoH, start.canvasH + dy);
      }

      job.frameLayout = frame;
      syncBorderOverridesFromFrame(job);
      syncBorderInputs(job);
      if (drag.type === 'outer') {
        drag.currentRect = {
          left: movesLeft ? drag.startRect.right - frame.canvasW * drag.initialScaleX : drag.startRect.left,
          top: movesTop ? drag.startRect.bottom - frame.canvasH * drag.initialScaleY : drag.startRect.top,
          width: frame.canvasW * drag.initialScaleX,
          height: frame.canvasH * drag.initialScaleY,
        };
      } else {
        drag.currentRect = drag.startRect;
      }
      scheduleSessionSave();
      updateBorderResizeHandlesDrag();
      queueBorderPreview();
    };

    const beginFrameDrag = (e, type, corner, target) => {
      if (!state.borderResizeMode || !e.isPrimary || e.button !== 0 || _borderDragState) return;
      e.preventDefault();
      e.stopPropagation();
      const layout = CanvasRenderer.getLastLayout();
      const job = activeJob();
      if (!layout || !job || !activePreset()) return;
      const frame = job.frameLayout || frameFromLayout(layout);
      const canvas = document.getElementById('canvas-preview');
      if (!frame || !canvas) return;
      ++_previewGeneration;
      target.setPointerCapture(e.pointerId);
      const startRect = canvas.getBoundingClientRect();
      canvas.style.width = canvas.offsetWidth + 'px';
      canvas.style.height = canvas.offsetHeight + 'px';
      canvas.style.maxWidth = 'none';
      canvas.style.maxHeight = 'none';
      _borderDragState = {
        job, target, pointer:e.pointerId, moved:false, previousFrame:job.frameLayout, previousBorder:structuredClone(job.borderOverrides),
        corner,
        type,
        startX: e.clientX,
        startY: e.clientY,
        startRect,
        currentRect: startRect,
        startFrame: { ...frame },
        initialScaleX: startRect.width / frame.canvasW,
        initialScaleY: startRect.height / frame.canvasH,
        snapX: null,
        snapY: null,
        historySnapshot: historySnapshot(),
      };
      document.body.classList.add('border-frame-dragging');
      if (type === 'move') target.classList.add('dragging');
    };

    const edgeDirection = { top:'t', bottom:'b', left:'l', right:'r' };
    document.querySelectorAll('.br-handle, .br-line').forEach(handle => {
      const corner = handle.dataset.corner || edgeDirection[handle.dataset.line];
      handle.dataset.tooltip = handle.dataset.type === 'outer' ? '外框 · 调整画布大小' : '内框 · 调整照片范围';
      handle.addEventListener('pointerdown', e => beginFrameDrag(e,handle.dataset.type,corner,handle));
      handle.addEventListener('pointermove', onBorderDragMove);
      for (const type of ['pointerup','pointercancel','lostpointercapture']) handle.addEventListener(type,finishBorderDrag);
    });

    const mover = document.getElementById('frame-photo-mover');
    mover?.addEventListener('pointerdown', e => beginFrameDrag(e, 'move', 'move', mover));
    mover?.addEventListener('pointermove', onBorderDragMove);
    for (const type of ['pointerup','pointercancel','lostpointercapture']) mover.addEventListener(type,finishBorderDrag);

    // Canvas 尺寸变化时重新定位内外框、网格和抓手；滚动预览区时
    // 也需要同步使用 fixed 定位的编辑浮层。
    const previewCanvas = document.getElementById('canvas-preview');
    const previewWrapper = document.getElementById('preview-wrapper');
    if (previewCanvas && typeof ResizeObserver !== 'undefined') {
      const borderOverlayObserver = new ResizeObserver(scheduleBorderOverlaySync);
      borderOverlayObserver.observe(previewCanvas);
      borderOverlayObserver.observe(previewWrapper);
    }
    previewWrapper?.addEventListener('scroll', scheduleBorderOverlaySync, { passive: true });

    // 浏览器窗口缩放时重新定位
    let resizeRaf = null;
    window.addEventListener('resize', () => {
      if (!state.borderResizeMode) return;
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = null;
        updateBorderResizeHandles();
      });
    });

    document.getElementById('btn-frame-grid')?.addEventListener('click', e => {
      state.frameGridEnabled = !state.frameGridEnabled;
      e.currentTarget.classList.toggle('active', state.frameGridEnabled);
      updateBorderResizeHandles();
    });
    editorUI.setSnapping = enabled => {
      state.frameSnapEnabled = enabled;
      for (const id of ['btn-frame-snap','btn-sticker-snap']) {
        const button = document.getElementById(id);
        button.classList.toggle('active',enabled);
        button.setAttribute('aria-pressed',String(enabled));
      }
      const layoutToggle = document.getElementById('carousel-snap');
      if (layoutToggle) layoutToggle.checked = enabled;
    };
    for (const id of ['btn-frame-snap','btn-sticker-snap']) {
      document.getElementById(id).onclick = () => editorUI.setSnapping(!state.frameSnapEnabled);
    }
    document.querySelectorAll('.frame-align-btn').forEach(button => {
      button.addEventListener('click', () => {
        const job = activeJob();
        if (!job || !CanvasRenderer.getLastLayout()) return;
        recordHistory('对齐照片');
        const f = ensureFrameLayout(job);
        const action = button.dataset.frameAlign;
        if (action === 'left') f.photoX = 0;
        if (action === 'h-center') f.photoX = (f.canvasW - f.photoW) / 2;
        if (action === 'right') f.photoX = f.canvasW - f.photoW;
        if (action === 'top') f.photoY = 0;
        if (action === 'v-center') f.photoY = (f.canvasH - f.photoH) / 2;
        if (action === 'bottom') f.photoY = f.canvasH - f.photoH;
        syncBorderOverridesFromFrame(job);
        syncBorderInputs(job);
        scheduleSessionSave();
        renderPreview();
      });
    });
  }

  // ── 拖拽期间预测性句柄定位（不依赖 _lastLayout，避免一帧延迟抖动）──────────
  function updateBorderResizeHandlesDrag() {
    const overlay = document.getElementById('border-resize-overlay');
    if (!overlay || !_borderDragState || !state.borderResizeMode) return;

    const job    = activeJob();
    const f = job?.frameLayout;
    if (!f) return;
    const rect = _borderDragState.currentRect || _borderDragState.startRect;
    const scaleX = rect.width / f.canvasW;
    const scaleY = rect.height / f.canvasH;
    const canvasW = f.canvasW, canvasH = f.canvasH;
    const bLeft = f.photoX, bTop = f.photoY;
    const photoW = f.photoW, photoH = f.photoH;
    positionPhotoMover(rect, f);

    // 外框句柄位置
    const ocx = canvasW / 2, ocy = canvasH / 2;
    const outerHP = {
      tl: { x: 0,       y: 0       }, tr: { x: canvasW, y: 0       },
      bl: { x: 0,       y: canvasH }, br: { x: canvasW, y: canvasH },
      t:  { x: ocx,     y: 0       }, b:  { x: ocx,     y: canvasH },
      l:  { x: 0,       y: ocy     }, r:  { x: canvasW, y: ocy     },
    };
    // 内框句柄位置
    const icx = bLeft + photoW / 2, icy = bTop + photoH / 2;
    const ir  = bLeft + photoW,     ib  = bTop + photoH;
    const innerHP = {
      tl: { x: bLeft, y: bTop }, tr: { x: ir,   y: bTop },
      bl: { x: bLeft, y: ib   }, br: { x: ir,   y: ib   },
      t:  { x: icx,  y: bTop  }, b:  { x: icx,  y: ib   },
      l:  { x: bLeft,y: icy   }, r:  { x: ir,   y: icy   },
    };

    overlay.querySelectorAll('.br-handle').forEach(h => {
      const pos = (h.dataset.type === 'outer' ? outerHP : innerHP)[h.dataset.corner];
      if (!pos) return;
      h.style.left = (rect.left + pos.x * scaleX) + 'px';
      h.style.top  = (rect.top  + pos.y * scaleY) + 'px';
    });

    const outerL = {
      top:    { left: rect.left,                    top: rect.top,                    width: canvasW * scaleX, height: 1 },
      bottom: { left: rect.left,                    top: rect.top + canvasH * scaleY, width: canvasW * scaleX, height: 1 },
      left:   { left: rect.left,                    top: rect.top,                    width: 1,                height: canvasH * scaleY },
      right:  { left: rect.left + canvasW * scaleX, top: rect.top,                    width: 1,                height: canvasH * scaleY },
    };
    const innerL = {
      top:    { left: rect.left + bLeft * scaleX, top: rect.top + bTop * scaleY, width: photoW * scaleX, height: 1 },
      bottom: { left: rect.left + bLeft * scaleX, top: rect.top + ib   * scaleY, width: photoW * scaleX, height: 1 },
      left:   { left: rect.left + bLeft * scaleX, top: rect.top + bTop * scaleY, width: 1,               height: photoH * scaleY },
      right:  { left: rect.left + ir    * scaleX, top: rect.top + bTop * scaleY, width: 1,               height: photoH * scaleY },
    };

    overlay.querySelectorAll('.br-line').forEach(l => {
      const pos = (l.dataset.type === 'outer' ? outerL : innerL)[l.dataset.line];
      if (!pos) return;
      l.style.left   = pos.left   + 'px';
      l.style.top    = pos.top    + 'px';
      if (l.dataset.line === 'top' || l.dataset.line === 'bottom') l.style.width = pos.width + 'px';
      else l.style.height = pos.height + 'px';
    });

    // 对称参考线
    const bForGuide = job.borderOverrides || {};

    const hDiff = Math.abs(bForGuide.left - bForGuide.right);
    const guideV = document.getElementById('guide-v');
    if (guideV) guideV.style.display = hDiff < 0.01 ? 'block' : 'none';

    const vDiff = Math.abs(bForGuide.top - bForGuide.bottom);
    const guideH = document.getElementById('guide-h');
    if (guideH) guideH.style.display = vDiff < 0.01 ? 'block' : 'none';

    // 边框数值标签
    const topLabel = document.querySelector('.br-top');
    const bottomLabel = document.querySelector('.br-bottom');
    const leftLabel = document.querySelector('.br-left');
    const rightLabel = document.querySelector('.br-right');
    if (topLabel) topLabel.textContent = `上 ${(bForGuide.top * 100).toFixed(1)}%`;
    if (bottomLabel) bottomLabel.textContent = `下 ${(bForGuide.bottom * 100).toFixed(1)}%`;
    if (leftLabel) leftLabel.textContent = `左 ${(bForGuide.left * 100).toFixed(1)}%`;
    if (rightLabel) rightLabel.textContent = `右 ${(bForGuide.right * 100).toFixed(1)}%`;

    updateFrameGrid(rect, f, _borderDragState.snapX, _borderDragState.snapY);
  }

  function syncBorderResizeButtons(active) {
    for (const id of ['btn-border-resize','btn-border-dimensions']) {
      const button = document.getElementById(id);
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',String(active));
    }
  }

  let layoutFrameZoom;
  function enterBorderResizeMode() {
    if (state.borderResizeMode) return true;
    if (state.layoutEditing) {
      const target = CreativeTools.selectFrameTarget();
      if (!target) { showToast('先选中要调整边框的照片', 'warn'); return false; }
      if (activeJob()?.id !== target.id) selectJob(target.id);
      CreativeTools.usePhotoFrame(target.id);
      layoutFrameZoom = state.zoom;
      CanvasRenderer.setLastLayout(null);
    }
    if (!activeJob()) return false;
    if (state.textPosMode) exitTextPosMode();
    if (state.cropMode) exitCropMode(false);
    state.borderResizeMode = true;
    if (state.layoutEditing) {
      document.querySelector('.workspace').classList.add('editing-photo-frame');
      setZoom('fit');
      renderPreview();
    }
    editorUI.refreshFrameOutline?.();
    updateStickerTransformHandle();
    syncBorderResizeButtons(true);
    const overlay = document.getElementById('border-resize-overlay');
    if (overlay) overlay.hidden = !CanvasRenderer.getLastLayout();
    const tools = document.getElementById('frame-tools');
    if (tools) {
      tools.hidden = false;
      if (window.matchMedia('(max-width: 768px)').matches) {
        const toolbar = tools.closest('.preview-toolbar');
        requestAnimationFrame(() => toolbar?.scrollTo({ left: Math.max(0, tools.offsetLeft - 10), behavior: 'auto' }));
      }
    }
    document.getElementById('btn-frame-grid')?.classList.toggle('active', state.frameGridEnabled);
    document.getElementById('btn-frame-snap')?.classList.toggle('active', state.frameSnapEnabled);
    updateBorderResizeHandles();
    return true;
  }

  function exitBorderResizeMode() {
    if (_borderDragState) finishBorderDrag();
    state.borderResizeMode = false;
    editorUI.refreshFrameOutline?.();
    updateStickerTransformHandle();
    syncBorderResizeButtons(false);
    const overlay = document.getElementById('border-resize-overlay');
    if (overlay) overlay.hidden = true;
    const tools = document.getElementById('frame-tools');
    if (tools) tools.hidden = true;
    if (window.matchMedia('(max-width: 768px)').matches) {
      tools?.closest('.preview-toolbar')?.scrollTo({ left: 0, behavior: 'auto' });
    }
    document.getElementById('frame-grid')?.classList.remove('visible');
    const preview = document.getElementById('canvas-preview');
    if (preview) preview.style.transform = '';

    // Reset alignment guides
    const guideV = document.getElementById('guide-v');
    const guideH = document.getElementById('guide-h');
    if (guideV) guideV.style.display = 'none';
    if (guideH) guideH.style.display = 'none';

    if (state.layoutEditing) {
      document.querySelector('.workspace').classList.remove('editing-photo-frame');
      CanvasRenderer.setLastLayout(null);
      CreativeTools.restoreFramePage();
      setZoom(layoutFrameZoom ?? 'fit');
      layoutFrameZoom = undefined;
    } else schedulePreview();
  }

  function updateBorderResizeHandles() {
    const overlay = document.getElementById('border-resize-overlay');
    if (!overlay) return;
    if (!state.borderResizeMode) { overlay.hidden = true; return; }

    const layout = CanvasRenderer.getLastLayout();
    const canvas = document.getElementById('canvas-preview');
    if (!layout || !canvas) return;

    overlay.hidden = false;
    const viewport = document.getElementById('preview-wrapper').getBoundingClientRect();
    overlay.style.clipPath = `inset(${viewport.top}px calc(100% - ${viewport.right}px) calc(100% - ${viewport.bottom}px) ${viewport.left}px)`;

    const rect   = canvas.getBoundingClientRect();
    const scaleX = rect.width  / (canvas.width  || 1);
    const scaleY = rect.height / (canvas.height || 1);

    const { canvasW, canvasH, bLeft, bTop, photoW, photoH } = layout;
    const frameForGrid = activeJob()?.frameLayout || { canvasW, canvasH, photoX: bLeft, photoY: bTop, photoW, photoH };
    updateFrameGrid(rect, frameForGrid);
    positionPhotoMover(rect, frameForGrid);

    // ── 外框：画布边界 ─────────────────────────────────────────────────────
    const ocx = canvasW / 2;
    const ocy = canvasH / 2;
    const outerHandlePos = {
      tl: { x: 0,       y: 0       },
      tr: { x: canvasW, y: 0       },
      bl: { x: 0,       y: canvasH },
      br: { x: canvasW, y: canvasH },
      t:  { x: ocx,     y: 0       },
      b:  { x: ocx,     y: canvasH },
      l:  { x: 0,       y: ocy     },
      r:  { x: canvasW, y: ocy     },
    };

    // ── 内框：照片显示区域 ──────────────────────────────────────────────────
    const icx = bLeft + photoW / 2;
    const icy = bTop  + photoH / 2;
    const ir  = bLeft + photoW;
    const ib  = bTop  + photoH;
    const innerHandlePos = {
      tl: { x: bLeft, y: bTop },
      tr: { x: ir,    y: bTop },
      bl: { x: bLeft, y: ib   },
      br: { x: ir,    y: ib   },
      t:  { x: icx,   y: bTop },
      b:  { x: icx,   y: ib   },
      l:  { x: bLeft, y: icy  },
      r:  { x: ir,    y: icy  },
    };

    overlay.querySelectorAll('.br-handle').forEach(handle => {
      const map = handle.dataset.type === 'outer' ? outerHandlePos : innerHandlePos;
      const pos = map[handle.dataset.corner];
      if (!pos) return;
      handle.style.left = (rect.left + pos.x * scaleX) + 'px';
      handle.style.top  = (rect.top  + pos.y * scaleY) + 'px';
    });

    // ── 外框边界线（画布四边）───────────────────────────────────────────────
    const outerLines = {
      top:    { left: rect.left,                         top: rect.top,                         width: canvasW * scaleX, height: 1 },
      bottom: { left: rect.left,                         top: rect.top + canvasH * scaleY,      width: canvasW * scaleX, height: 1 },
      left:   { left: rect.left,                         top: rect.top,                         width: 1,                height: canvasH * scaleY },
      right:  { left: rect.left + canvasW * scaleX,      top: rect.top,                         width: 1,                height: canvasH * scaleY },
    };

    // ── 内框边界线（照片四边）───────────────────────────────────────────────
    const innerLines = {
      top:    { left: rect.left + bLeft * scaleX,  top: rect.top + bTop * scaleY,  width: photoW * scaleX, height: 1 },
      bottom: { left: rect.left + bLeft * scaleX,  top: rect.top + ib   * scaleY,  width: photoW * scaleX, height: 1 },
      left:   { left: rect.left + bLeft * scaleX,  top: rect.top + bTop * scaleY,  width: 1,               height: photoH * scaleY },
      right:  { left: rect.left + ir    * scaleX,  top: rect.top + bTop * scaleY,  width: 1,               height: photoH * scaleY },
    };

    overlay.querySelectorAll('.br-line').forEach(line => {
      const map = line.dataset.type === 'outer' ? outerLines : innerLines;
      const pos = map[line.dataset.line];
      if (!pos) return;
      line.style.left   = pos.left   + 'px';
      line.style.top    = pos.top    + 'px';
      if (line.dataset.line === 'top' || line.dataset.line === 'bottom') line.style.width = pos.width + 'px';
      else line.style.height = pos.height + 'px';
    });

    // ── 对称检测 + 数值标签 ─────────────────────────────────────────────────
    const job = activeJob();
    const preset = activePreset();
    if (!job || !preset) return;
    const b = Object.assign({}, preset.border, job.borderOverrides || {});
    const bLeftPct = b.left * 100;
    const bRightPct = b.right * 100;
    const bTopPct = b.top * 100;
    const bBottomPct = b.bottom * 100;

    // 更新四边数值标签
    const setVal = (id, pct) => { const el = document.getElementById(id); if (el) el.textContent = pct.toFixed(1) + '%'; };
    setVal('br-left-val', bLeftPct);
    setVal('br-right-val', bRightPct);
    setVal('br-top-val', bTopPct);
    setVal('br-bottom-val', bBottomPct);

    // 水平对称检测：左右差值 < 1% 显示中线
    const hDiff = Math.abs(bLeftPct - bRightPct);
    const guideV = document.getElementById('guide-v');
    if (guideV) {
      if (hDiff < 1) {
        const midX = rect.left + (bLeft + photoW / 2) * scaleX;
        guideV.style.left = midX + 'px';
        guideV.style.display = 'block';
        guideV.style.background = 'rgba(255, 100, 100, 0.6)';
      } else {
        guideV.style.display = 'none';
      }
    }

    // 垂直对称检测：上下差值 < 1% 显示中线
    const vDiff = Math.abs(bTopPct - bBottomPct);
    const guideH = document.getElementById('guide-h');
    if (guideH) {
      if (vDiff < 1) {
        const midY = rect.top + (bTop + photoH / 2) * scaleY;
        guideH.style.top = midY + 'px';
        guideH.style.display = 'block';
        guideH.style.background = 'rgba(255, 100, 100, 0.6)';
      } else {
        guideH.style.display = 'none';
      }
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 文字位置拖拽
  // ══════════════════════════════════════════════════════════════════════════
  function setupTextPosMode() {
    const btn = document.getElementById('btn-text-pos');
    btn?.addEventListener('click', () => {
      if (state.textPosMode) exitTextPosMode();
      else {
        const job = activeJob();
        if (job) {
          job.infoOverrides = job.infoOverrides || {};
          job.infoOverrides.enabled = true;
          const toggle = document.getElementById('info-toggle');
          if (toggle) toggle.checked = true;
        }
        if (job && window.matchMedia('(max-width: 768px)').matches) showMobileQuickAdjustment('text');
        enterTextPosMode();
        schedulePreview();
      }
    });

    const handle = document.getElementById('text-pos-handle');
    if (handle) {
      handle.addEventListener('pointerdown', e => {
        if (!state.textPosMode) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        handle.classList.add('dragging');

        const job    = activeJob();
        const preset = activePreset();
        const info   = Object.assign({}, preset?.infoBar, job?.infoOverrides || {});
        const rect = handle.getBoundingClientRect();
        const cx = Number(handle.dataset.pivotX) || rect.left + rect.width / 2;
        const cy = Number(handle.dataset.pivotY) || rect.top + rect.height / 2;
        const mode = e.target.classList.contains('text-transform-corner') ? 'scale'
          : e.target.classList.contains('text-transform-rotate') ? 'rotate' : 'move';
        _textDragState = {
          mode,
          startX: e.clientX,
          startY: e.clientY,
          startOffsetX: info.textOffsetX || 0,
          startOffsetY: info.textOffsetY || 0,
          startScale: info.textScale ?? 1,
          startRotation: info.textRotation || 0,
          centerX: cx, centerY: cy,
          startDistance: Math.max(1, Math.hypot(e.clientX - cx, e.clientY - cy)),
          startAngle: Math.atan2(e.clientY - cy, e.clientX - cx),
          historySnapshot: historySnapshot(),
        };
      });

      handle.addEventListener('pointermove', e => {
        if (!_textDragState) return;
        const layout = CanvasRenderer.getLastLayout();
        const canvas = document.getElementById('canvas-preview');
        if (!layout || !canvas) return;

        const canvasRect = canvas.getBoundingClientRect();
        const scaleX = canvasRect.width  / (canvas.width  || 1);
        const scaleY = canvasRect.height / (canvas.height || 1);

        const job = activeJob();
        if (job) {
          if (!job.infoOverrides) job.infoOverrides = {};
          if (_textDragState.mode === 'scale') {
            const distance = Math.hypot(e.clientX - _textDragState.centerX, e.clientY - _textDragState.centerY);
            job.infoOverrides.textScale = Math.max(.25, Math.min(3, _textDragState.startScale * distance / _textDragState.startDistance));
            const scaleInput = document.getElementById('font-scale'); const scaleLabel = document.getElementById('font-scale-label');
            if (scaleInput) scaleInput.value = job.infoOverrides.textScale;
            if (scaleLabel) scaleLabel.textContent = `${Math.round(job.infoOverrides.textScale * 100)}%`;
          } else if (_textDragState.mode === 'rotate') {
            const angle = Math.atan2(e.clientY - _textDragState.centerY, e.clientX - _textDragState.centerX);
            job.infoOverrides.textRotation = Math.round(_textDragState.startRotation + (angle - _textDragState.startAngle) * 180 / Math.PI);
            const rotationInput = document.getElementById('font-rotation'); const rotationLabel = document.getElementById('font-rotation-label');
            if (rotationInput) rotationInput.value = job.infoOverrides.textRotation;
            if (rotationLabel) rotationLabel.textContent = `${job.infoOverrides.textRotation}°`;
          } else {
            const dxLogical = (e.clientX - _textDragState.startX) / scaleX;
            const dyLogical = (e.clientY - _textDragState.startY) / scaleY;
            job.infoOverrides.textOffsetX = Math.max(-TEXT_POS_MAX, Math.min(TEXT_POS_MAX, _textDragState.startOffsetX + dxLogical / layout.canvasW));
            job.infoOverrides.textOffsetY = Math.max(-0.70, Math.min(0.70, _textDragState.startOffsetY + dyLogical / (layout.bBottom || 1)));
          }
        }

        // 同步滑块
        const oxR = document.getElementById('text-offset-x');
        const oxL = document.getElementById('text-offset-x-label');
        const oyR = document.getElementById('text-offset-y');
        const oyL = document.getElementById('text-offset-y-label');
        const current = job?.infoOverrides || {};
        if (oxR) oxR.value = current.textOffsetX || 0; if (oxL) oxL.textContent = (current.textOffsetX || 0).toFixed(2);
        if (oyR) oyR.value = current.textOffsetY || 0; if (oyL) oyL.textContent = (current.textOffsetY || 0).toFixed(2);

        schedulePreviewNow();   // 拖拽时立即渲染，不走 180ms 防抖
      });

      handle.addEventListener('pointerup', () => {
        const before = _textDragState?.historySnapshot;
        _textDragState = null;
        if (before) pushHistorySnapshot(before, '文字自由变换');
        handle.classList.remove('dragging');
        updateTextPosHandle();
      });
    }

    // Esc 退出文字位置模式
    document.addEventListener('keydown', e => {
      if (state.layoutEditing) return;
      if (e.key === 'Escape' && state.textPosMode && !state.cropMode && !state.slotCropMode) {
        exitTextPosMode();
        return;
      }
      if (!state.textPosMode || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      if (/input|textarea|select/i.test(document.activeElement?.tagName || '')) return;
      const job = activeJob();
      const layout = CanvasRenderer.getLastLayout();
      if (!job || !layout) return;
      e.preventDefault();
      job.infoOverrides = job.infoOverrides || {};
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      job.infoOverrides.textOffsetX = Math.max(-TEXT_POS_MAX, Math.min(TEXT_POS_MAX,
        (job.infoOverrides.textOffsetX || 0) + dx / Math.max(1, layout.canvasW)));
      job.infoOverrides.textOffsetY = Math.max(-0.7, Math.min(0.7,
        (job.infoOverrides.textOffsetY || 0) + dy / Math.max(1, layout.bBottom || 1)));
      fillBorderForm(activePreset(), job);
      schedulePreviewNow();
    });
  }

  function enterTextPosMode() {
    if (state.borderResizeMode) exitBorderResizeMode();
    state.textPosMode = true;
    editorUI.refreshFrameOutline?.();
    updateStickerTransformHandle();
    document.getElementById('btn-text-pos')?.classList.add('active');
    updateTextPosHandle();
  }

  function exitTextPosMode() {
    state.textPosMode = false;
    editorUI.refreshFrameOutline?.();
    const quick = document.getElementById('mobile-live-adjustment');
    if (quick.dataset.mode === 'text') quick.hidden = true;
    updateStickerTransformHandle();
    document.getElementById('btn-text-pos')?.classList.remove('active');
    const handle = document.getElementById('text-pos-handle');
    if (handle) handle.hidden = true;
    // 隐藏参考线
    const guideV = document.getElementById('guide-v');
    const guideH = document.getElementById('guide-h');
    if (guideV) guideV.style.display = 'none';
    if (guideH) guideH.style.display = 'none';
  }

  function updateTextPosHandle() {
    const handle = document.getElementById('text-pos-handle');
    if (!handle) return;

    if (!state.textPosMode) { handle.hidden = true; return; }

    const job    = activeJob();
    const preset = activePreset();
    if (!job || !preset) { handle.hidden = true; return; }

    const info = Object.assign({}, preset.infoBar, job.infoOverrides || {});
    if (info.enabled === false) { handle.hidden = true; return; }

    const layout = CanvasRenderer.getLastLayout();
    const canvas  = document.getElementById('canvas-preview');
    if (!layout || !canvas) { handle.hidden = true; return; }

    const canvasRect = canvas.getBoundingClientRect();
    const scaleX = canvasRect.width  / (canvas.width  || 1);
    const scaleY = canvasRect.height / (canvas.height || 1);

    const bounds = layout.textBounds;
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) { handle.hidden = true; return; }

    handle.hidden = false;
    const screenLeft = canvasRect.left + bounds.x * scaleX;
    const screenTop = canvasRect.top + bounds.y * scaleY;
    const pivotX = canvasRect.left + bounds.pivotX * scaleX;
    const pivotY = canvasRect.top + bounds.pivotY * scaleY;
    handle.style.left = screenLeft + 'px';
    handle.style.top = screenTop + 'px';
    handle.style.width = `${Math.max(24, bounds.width * scaleX)}px`;
    handle.style.height = `${Math.max(18, bounds.height * scaleY)}px`;
    handle.style.transformOrigin = `${pivotX - screenLeft}px ${pivotY - screenTop}px`;
    handle.style.transform = `rotate(${info.textRotation || 0}deg)`;
    handle.dataset.pivotX = String(pivotX);
    handle.dataset.pivotY = String(pivotY);

    updateAlignmentGuides(info);
  }

  function updateAlignmentGuides(info) {
    const guideV = document.getElementById('guide-v');
    if (guideV) guideV.style.display = Math.abs(info.textOffsetX || 0) < 0.02 ? 'block' : 'none';
    const guideH = document.getElementById('guide-h');
    if (guideH) guideH.style.display = Math.abs(info.textOffsetY || 0) < 0.02 ? 'block' : 'none';
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 贴图库
  // ══════════════════════════════════════════════════════════════════════════
  function allStickerAssets() {
    return [...(window.StickerLibrary?.builtIns || []), ...state.customStickers];
  }

  function selectedSticker() {
    return activeJob()?.stickers?.find(item => item.id === state.selectedStickerId) || null;
  }

  async function setupStickerLibrary() {
    renderStickerCategories();
    renderStickerGrid();
    try {
      state.customStickers = await SessionStore.listStickers();
      renderStickerGrid();
    } catch (e) { console.warn('个人贴图库读取失败', e); }

    document.getElementById('sticker-search')?.addEventListener('input', e => {
      state.stickerQuery = e.target.value.trim().toLowerCase();
      renderStickerGrid();
    });
    document.getElementById('sticker-upload')?.addEventListener('change', async e => {
      const files = [...e.target.files]; e.target.value = '';
      for (const file of files) await importCustomSticker(file);
    });

    const bindRange = (id, key, format) => document.getElementById(id)?.addEventListener('input', e => {
      const sticker = selectedSticker();
      if (!sticker) return;
      sticker[key] = Number(e.target.value);
      document.getElementById(`${id}-label`).textContent = format(sticker[key]);
      schedulePreviewNow(); updateStickerTransformHandle();
    });
    bindRange('sticker-scale', 'scale', v => `${Math.round(v * 100)}%`);
    bindRange('sticker-rotation', 'rotation', v => `${Math.round(v)}°`);
    bindRange('sticker-opacity', 'opacity', v => `${Math.round(v * 100)}%`);
    bindRange('sticker-stroke-width', 'strokeWidth', v => `${Math.round(v * 100)}%`);
    bindRange('sticker-shadow-blur', 'shadowBlur', v => `${Math.round(v * 100)}%`);
    bindRange('sticker-shadow-distance', 'shadowDistance', v => `${Math.round(v * 100)}%`);
    bindRange('sticker-shadow-opacity', 'shadowOpacity', v => `${Math.round(v * 100)}%`);
    [['sticker-stroke-color','strokeColor'],['sticker-shadow-color','shadowColor']].forEach(([id,key]) => document.getElementById(id)?.addEventListener('input', e => {
      const sticker = selectedSticker(); if (!sticker) return; sticker[key] = e.target.value; schedulePreviewNow();
    }));
    document.getElementById('sticker-shadow-enabled')?.addEventListener('change', e => {
      const sticker = selectedSticker(); if (!sticker) return; sticker.shadowEnabled = e.target.checked; schedulePreviewNow();
    });
    document.getElementById('btn-sticker-delete')?.addEventListener('click', deleteSelectedSticker);
    document.getElementById('sticker-handle-delete')?.addEventListener('click', e => { e.stopPropagation(); deleteSelectedSticker(); });
    document.getElementById('btn-sticker-duplicate')?.addEventListener('click', duplicateSelectedSticker);
    document.getElementById('btn-sticker-front')?.addEventListener('click', () => moveStickerLayer(true));
    document.getElementById('btn-sticker-back')?.addEventListener('click', () => moveStickerLayer(false));
    setupStickerTransform();
    const stickerCanvas = document.getElementById('canvas-preview');
    const previewWrapper = document.getElementById('preview-wrapper');
    previewWrapper?.addEventListener('dragover', e => {
      if (![...e.dataTransfer.types].includes('application/x-photoframe-sticker')) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; previewWrapper.classList.add('sticker-drop-active');
    });
    previewWrapper?.addEventListener('dragleave', e => { if (!previewWrapper.contains(e.relatedTarget)) previewWrapper.classList.remove('sticker-drop-active'); });
    previewWrapper?.addEventListener('drop', e => {
      previewWrapper.classList.remove('sticker-drop-active');
      const assetId = e.dataTransfer.getData('application/x-photoframe-sticker');
      const asset = allStickerAssets().find(item => item.id === assetId);
      if (!asset || !stickerCanvas) return;
      e.preventDefault();
      const rect = stickerCanvas.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return showToast('请拖到照片画布内', 'warn');
      addSticker(asset, { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height });
    });
    document.addEventListener('keydown', e => {
      if (!state.layoutEditing && (e.key === 'Delete' || e.key === 'Backspace') && state.activeTab === 'stickers' && state.selectedStickerId && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) {
        e.preventDefault(); deleteSelectedSticker();
      }
    });
    window.addEventListener('resize', updateStickerTransformHandle);
    previewWrapper?.addEventListener('scroll', scheduleBorderOverlaySync, { passive: true });
  }

  function renderStickerCategories() {
    const root = document.getElementById('sticker-categories');
    if (!root) return;
    root.innerHTML = '';
    (window.StickerLibrary?.categories || []).forEach(category => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'sticker-category-btn';
      button.classList.toggle('active', state.stickerCategory === category.id);
      const count = allStickerAssets().filter(asset => stickerCategoryMatches(asset, category.id)).length;
      button.innerHTML = `<span>${category.name}</span><small>${count}</small>`;
      button.addEventListener('click', () => { state.stickerCategory = category.id; state.stickerTag = 'all'; renderStickerCategories(); renderStickerTags(); renderStickerGrid(); });
      root.appendChild(button);
    });
    renderStickerTags();
  }

  function stickerCategoryMatches(asset, category = state.stickerCategory) {
    if (category === 'all') return true;
    if (category === 'decor') return ['marks','tape','travel','shapes'].includes(asset.category);
    return asset.category === category;
  }

  function stickerTagMatches(asset) {
    if (state.stickerTag === 'all') return true;
    if (state.stickerCategory === 'decor') return asset.category === state.stickerTag;
    return (asset.filters || []).includes(state.stickerTag);
  }

  function renderStickerTags() {
    const root = document.getElementById('sticker-tags');
    const specs = window.StickerLibrary?.filterSpecs?.[state.stickerCategory] || [];
    if (!root) return;
    root.hidden = !specs.length; root.innerHTML = '';
    specs.forEach(([id, name]) => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'sticker-tag-btn';
      button.classList.toggle('active', state.stickerTag === id); button.textContent = name;
      button.addEventListener('click', () => { state.stickerTag = id; renderStickerTags(); renderStickerGrid(); });
      root.appendChild(button);
    });
  }

  function renderStickerGrid() {
    const grid = document.getElementById('sticker-grid');
    const empty = document.getElementById('sticker-empty');
    if (!grid) return;
    const query = state.stickerQuery;
    const assets = allStickerAssets().filter(asset =>
      stickerCategoryMatches(asset) && stickerTagMatches(asset) &&
      (!query || `${asset.name} ${asset.tags || ''}`.toLowerCase().includes(query))
    );
    grid.innerHTML = '';
    assets.forEach(asset => {
      const card = document.createElement('button');
      card.type = 'button'; card.className = 'sticker-card'; card.dataset.stickerId = asset.id; card.draggable = true;
      card.title = '点击居中添加，或拖到照片上的任意位置';
      const img = document.createElement('img'); img.src = asset.src; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      const name = document.createElement('span'); name.textContent = asset.name;
      card.append(img, name);
      if (asset.custom) {
        const remove = document.createElement('i'); remove.className = 'sticker-card-remove'; remove.textContent = '×'; remove.title = '从个人贴图库删除';
        remove.addEventListener('click', async e => {
          e.stopPropagation();
          await SessionStore.deleteSticker(asset.id);
          state.customStickers = state.customStickers.filter(item => item.id !== asset.id);
          renderStickerGrid(); showToast('已从个人贴图库移除');
        });
        card.appendChild(remove);
      }
      card.addEventListener('click', () => addSticker(asset));
      card.addEventListener('dragstart', e => {
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('application/x-photoframe-sticker', asset.id);
        e.dataTransfer.setData('text/plain', asset.name);
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        document.getElementById('preview-wrapper')?.classList.remove('sticker-drop-active');
      });
      grid.appendChild(card);
    });
    if (empty) empty.hidden = !!assets.length;
  }

  async function importCustomSticker(file) {
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
      showToast(`${file.name} 不是支持的贴图或超过 5MB`, 'warn'); return;
    }
    const src = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
    const ratio = await new Promise(resolve => { const image = new Image(); image.onload = () => resolve(image.naturalWidth / image.naturalHeight || 1); image.onerror = () => resolve(1); image.src = src; });
    const asset = { id: `custom-${uid()}`, name: file.name.replace(/\.[^.]+$/, ''), category: 'custom', tags: '个人 自定义', src, ratio, custom: true, createdAt: Date.now() };
    await SessionStore.saveSticker(asset);
    state.customStickers.unshift(asset); state.stickerCategory = 'custom'; state.stickerTag = 'all';
    renderStickerCategories(); renderStickerGrid(); showToast(`已加入个人贴图库：${asset.name}`);
  }

  function addSticker(asset, position) {
    if (state.layoutEditing) { CreativeTools.addLayoutSticker(asset,position); return; }
    const job = activeJob();
    if (!job) return showToast('请先上传照片', 'warn');
    const before = historySnapshot();
    job.stickers ||= [];
    const defaultScale = asset.scale ?? (asset.category === 'film-135' ? .22 : asset.category === 'film-120' ? .26 : asset.category.startsWith('camera-') ? .20 : .18);
    const sticker = { id: uid(), assetId: asset.id, name: asset.name, src: asset.src, ratio: asset.ratio || 1, attribution: asset.attribution || null,
      x: Math.max(0, Math.min(1, position?.x ?? .5)), y: Math.max(0, Math.min(1, position?.y ?? .5)), scale: defaultScale, rotation: 0, opacity: 1,
      strokeWidth: 0, strokeColor: '#ffffff', shadowEnabled: true, shadowBlur: .035, shadowDistance: .025, shadowOpacity: .28 };
    if (asset.terrain) sticker.terrain = asset.terrain;
    job.stickers.push(sticker);
    pushHistorySnapshot(before, sticker.terrain ? '添加地图叠层' : '添加贴图');
    editorUI.selectFrameLayer(sticker.id);
    schedulePreview();
  }

  function hitCanvasSticker(job,layout,px,py) {
    return [...(job.stickers || [])].reverse().find(sticker => {
      const { x,y,width,height } = CanvasRenderer.stickerFrameGeometry(layout,sticker);
      const angle = -(sticker.rotation || 0) * Math.PI / 180; const dx = px - x; const dy = py - y;
      const localX = dx * Math.cos(angle) - dy * Math.sin(angle); const localY = dx * Math.sin(angle) + dy * Math.cos(angle);
      return Math.abs(localX) <= width / 2 && Math.abs(localY) <= height / 2;
    });
  }

  function deleteSelectedSticker() {
    const job = activeJob(); const sticker = selectedSticker();
    if (!job || !sticker) return;
    const before = historySnapshot();
    job.stickers = job.stickers.filter(item => item.id !== sticker.id); state.selectedStickerId = null;
    pushHistorySnapshot(before, '删除贴图'); syncStickerInspector(); editorUI.refreshFrameLayers(); schedulePreview();
  }

  function duplicateSelectedSticker() {
    const job = activeJob(); const sticker = selectedSticker();
    if (!job || !sticker) return;
    const before = historySnapshot();
    const copy = { ...structuredClone(sticker), id: uid(), x: Math.min(.95, sticker.x + .035), y: Math.min(.95, sticker.y + .035) };
    job.stickers.push(copy);
    pushHistorySnapshot(before, '复制贴图'); editorUI.selectFrameLayer(copy.id); schedulePreview();
  }

  function moveStickerLayer(front) {
    const job = activeJob(); const sticker = selectedSticker();
    if (!job || !sticker) return;
    const index = job.stickers.indexOf(sticker);
    if (index === (front ? job.stickers.length - 1 : 0)) return;
    const before = historySnapshot();
    job.stickers.splice(index, 1); front ? job.stickers.push(sticker) : job.stickers.unshift(sticker);
    pushHistorySnapshot(before, front ? '贴图置顶' : '贴图置底'); syncStickerInspector(); editorUI.refreshFrameLayers(); schedulePreview();
  }

  function syncStickerInspector() {
    if (state.layoutEditing) {
      document.getElementById('sticker-inspector').hidden = true;
      return;
    }
    const sticker = selectedSticker(); const inspector = document.getElementById('sticker-inspector');
    if (inspector) inspector.hidden = !sticker;
    terrainEditor?.sync(sticker);
    if (!sticker) { updateStickerTransformHandle(); return; }
    const stickers = activeJob().stickers;
    document.getElementById('btn-sticker-back').disabled = sticker === stickers[0];
    document.getElementById('btn-sticker-front').disabled = sticker === stickers[stickers.length-1];
    document.getElementById('sticker-selected-name').textContent = sticker.name;
    document.getElementById('sticker-image-effects').hidden = Boolean(sticker.terrain);
    document.getElementById('sticker-scale').max = sticker.terrain ? 1.2 : .7;
    [['scale', sticker.scale, `${Math.round(sticker.scale * 100)}%`], ['rotation', sticker.rotation, `${Math.round(sticker.rotation)}°`], ['opacity', sticker.opacity, `${Math.round(sticker.opacity * 100)}%`],
      ['stroke-width', sticker.strokeWidth ?? 0, `${Math.round((sticker.strokeWidth ?? 0) * 100)}%`], ['shadow-blur', sticker.shadowBlur ?? .035, `${Math.round((sticker.shadowBlur ?? .035) * 100)}%`],
      ['shadow-distance', sticker.shadowDistance ?? .025, `${Math.round((sticker.shadowDistance ?? .025) * 100)}%`], ['shadow-opacity', sticker.shadowOpacity ?? .28, `${Math.round((sticker.shadowOpacity ?? .28) * 100)}%`]].forEach(([key, value, label]) => {
      document.getElementById(`sticker-${key}`).value = value; document.getElementById(`sticker-${key}-label`).textContent = label;
    });
    document.getElementById('sticker-stroke-color').value = sticker.strokeColor || '#ffffff';
    document.getElementById('sticker-shadow-color').value = sticker.shadowColor || '#000000';
    document.getElementById('sticker-shadow-enabled').checked = sticker.shadowEnabled ?? true;
    const attribution = document.getElementById('sticker-attribution');
    if (attribution) {
      attribution.hidden = !sticker.attribution;
      if (sticker.attribution) {
        attribution.href = sticker.attribution.source;
        attribution.textContent = `照片：${sticker.attribution.author || 'Wikimedia Commons 作者'} · ${sticker.attribution.license}`;
      }
    }
    updateStickerTransformHandle();
  }

  function updateStickerTransformHandle() {
    const handle = document.getElementById('sticker-transform-handle'); const sticker = selectedSticker(); const canvas = document.getElementById('canvas-preview');
    if (!handle) return;
    if (state.layoutEditing || !sticker || state.activeTab !== 'stickers' || state.cropMode || state.slotCropMode ||
      state.borderResizeMode || state.textPosMode || !canvas || !canvas.width) { handle.hidden = true; return; }
    const rect = canvas.getBoundingClientRect(), layout = CanvasRenderer.getLastLayout();
    if (!rect.width || !rect.height || !layout) { handle.hidden = true; return; }
    const geometry = CanvasRenderer.stickerFrameGeometry(layout,sticker);
    const sx = rect.width / layout.canvasW, sy = rect.height / layout.canvasH;
    const width = geometry.width * sx, height = geometry.height * sy;
    const cx = rect.left + geometry.x * sx, cy = rect.top + geometry.y * sy;
    handle.classList.toggle('compact',width < 130);
    handle.hidden = false; handle.style.left = `${cx - width / 2}px`; handle.style.top = `${cy - height / 2}px`;
    handle.style.width = `${width}px`; handle.style.height = `${height}px`; handle.style.transform = `rotate(${sticker.rotation || 0}deg)`;
    handle.dataset.cx = cx; handle.dataset.cy = cy; document.getElementById('sticker-handle-label').textContent = sticker.name;
  }

  function stickerExtent(sticker, layout) {
    const {x,y,width,height} = CanvasRenderer.stickerFrameGeometry(layout,sticker);
    return CanvasRenderer.rotatedExtent(x,y,width,height,sticker.rotation);
  }

  function stickerSnapTargets(job, sticker, layout) {
    const targets = CanvasRenderer.rotatedExtent(layout.bLeft + layout.photoW/2,layout.bTop + layout.photoH/2,layout.photoW,layout.photoH);
    for (const other of job.stickers || []) {
      if (other.id === sticker.id || other.opacity === 0) continue;
      const extent = stickerExtent(other,layout);
      targets.x.push(...extent.x);
      targets.y.push(...extent.y);
    }
    return targets;
  }

  function setupStickerTransform() {
    const handle = document.getElementById('sticker-transform-handle'); if (!handle) return;
    const guides = document.getElementById('sticker-snap-guides');
    handle.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0 || _stickerDragState || e.target.closest('button')) return;
      const sticker = selectedSticker(); const canvas = document.getElementById('canvas-preview'); if (!sticker || !canvas) return;
      const layout = CanvasRenderer.getLastLayout();
      if (!layout) return;
      e.preventDefault(); e.stopPropagation(); handle.setPointerCapture(e.pointerId);
      const rect = canvas.getBoundingClientRect(); const cx = Number(handle.dataset.cx); const cy = Number(handle.dataset.cy);
      const mode = e.target.classList.contains('sticker-transform-corner') ? 'scale' : e.target.classList.contains('sticker-transform-rotate') ? 'rotate' : 'move';
      _stickerDragState = { mode, sticker, rect, layout, pointer:e.pointerId, moved:false,
        extent:stickerExtent(sticker,layout), targets:stickerSnapTargets(activeJob(),sticker,layout),
        startX:e.clientX, startY:e.clientY, x:sticker.x, y:sticker.y, scale:sticker.scale, rotation:sticker.rotation || 0,
        distance:Math.hypot(e.clientX-cx,e.clientY-cy) || 1, angle:Math.atan2(e.clientY-cy,e.clientX-cx), cx,cy, before:historySnapshot() };
      Object.assign(guides.style,{ left:rect.left+'px', top:rect.top+'px', width:rect.width+'px', height:rect.height+'px' });
    });
    handle.addEventListener('pointermove', e => {
      const d = _stickerDragState; if (d?.pointer !== e.pointerId) return;
      const dx = e.clientX-d.startX, dy = e.clientY-d.startY;
      if (!d.moved && Math.hypot(dx,dy) < 3) return;
      d.moved = true;
      handle.classList.add('transforming');
      if (d.mode === 'move') {
        for (const axis of ['x','y']) {
          const length = axis === 'x' ? d.layout.canvasW : d.layout.canvasH;
          const scale = (axis === 'x' ? d.rect.width : d.rect.height) / length;
          const delta = (axis === 'x' ? dx : dy) / scale;
          const [start,,end] = d.extent[axis];
          const size = end-start;
          const snap = snapMovingRect(start+delta,size,length,e.altKey ? -1 : 7/scale,d.targets[axis]);
          const center = (snap.value + size/2) / length;
          d.sticker[axis] = Math.max(0,Math.min(1,center));
          const line = guides.querySelector('[data-axis="'+axis+'"]');
          line.hidden = snap.guide == null || d.sticker[axis] !== center;
          if (!line.hidden) line.style[axis === 'x' ? 'left' : 'top'] = (snap.guide/length*100)+'%';
        }
        guides.hidden = false;
      }
      else if (d.mode === 'scale') d.sticker.scale = Math.max(.04, Math.min(d.sticker.terrain ? 1.2 : .7, d.scale * Math.hypot(e.clientX - d.cx, e.clientY - d.cy) / d.distance));
      else d.sticker.rotation = Math.round(d.rotation + (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) - d.angle) * 180 / Math.PI);
      syncStickerInspector(); schedulePreviewNow();
    });
    const finish = event => {
      const drag = _stickerDragState;
      if (drag?.pointer !== event.pointerId) return;
      _stickerDragState = null;
      handle.classList.remove('transforming');
      guides.hidden = true;
      if (!drag.moved) return;
      if (event.type !== 'pointerup') {
        for (const key of ['x','y','scale','rotation']) drag.sticker[key] = drag[key];
        syncStickerInspector(); schedulePreviewNow();
        return;
      }
      if (['x','y','scale','rotation'].some(key => drag.sticker[key] !== drag[key])) {
        pushHistorySnapshot(drag.before, '变换贴图'); scheduleSessionSave();
      }
    };
    for (const type of ['pointerup','pointercancel','lostpointercapture']) handle.addEventListener(type,finish);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 会话持久化
  // ══════════════════════════════════════════════════════════════════════════

  /** 节流保存：800ms 内只触发一次 */
  function scheduleSessionSave() {
    clearTimeout(sessionSaveDebounce);
    sessionSaveDebounce = setTimeout(doSaveSession, 800);
  }

  /** 保存所有 job 元数据 + 当前激活状态到 IndexedDB */
  function doSaveSession() {
    sessionSaveInFlight = sessionSaveInFlight.then(persistSession, persistSession);
    return sessionSaveInFlight;
  }

  async function persistSession() {
    try {
      for (const job of state.jobs) {
        const { file: _f, ...meta } = job; // 去掉 File 对象
        await SessionStore.saveJob(meta);
      }
      await SessionStore.saveSessionState({
        activePresetId: state.activePresetId,
        activeJobId:    state.activeJobId,
        projectPresets: state.presets,
        output: { format: state.exportFormat, quality: state.exportQuality, longEdge: state.exportLongEdge, filenameTemplate: state.exportFilenameTemplate },
        jobIds: state.jobs.map(job => job.id),
        collageBook: CollageStudio.sessionBook(),
      });
    } catch (e) {
      console.warn('会话保存失败', e);
    }
  }

  /** 页面加载时尝试恢复上次未完成的编辑 */
  async function initSession() {
    try {
      const { jobs, sessionState } = await SessionStore.restoreSession();
      if (!jobs.length) return;

      if (sessionState?.jobIds) {
        const order = new Map(sessionState.jobIds.map((id, index) => [id, index]));
        jobs.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
      }
      state.jobs = jobs;
      if (sessionState?.collageBook) CollageStudio.restoreSession(sessionState.collageBook);
      if (sessionState?.projectPresets?.length) {
        // Upgrade only untouched legacy panorama defaults, keeping custom margins.
        const legacy = {'612-h':[.04,.26,.03,.03], '617':[.04,.28,.02,.02],
          'xpan-h':[.04,.28,.03,.03], '3dxpan':[.03,.26,.03,.03],
          'lomo-rocket-h':[.04,.28,.03,.03], 'lomo-rocket-v':[.03,.14,.03,.03], 'holga-612':[.05,.26,.04,.04]};
        state.presets = withInstantCatalog(sessionState.projectPresets.map(preset => {
          const old = legacy[preset.id], current = window.PRESETS.find(p => p.id === preset.id);
          if (!preset.isCustom && old && current && ['top','bottom','left','right'].every((edge,i) => preset.border?.[edge] === old[i])) {
            return {...preset, border:{...preset.border, ...Object.fromEntries(['top','bottom','left','right'].map(edge => [edge,current.border[edge]]))}};
          }
          return preset;
        }), jobs);
      }
      if (sessionState?.output) {
        state.exportFormat = sessionState.output.format; state.exportQuality = sessionState.output.quality;
        state.exportLongEdge = sessionState.output.longEdge; state.exportFilenameTemplate = sessionState.output.filenameTemplate;
        setVal('output-format', state.exportFormat); setVal('output-quality', state.exportQuality);
        setVal('output-resolution', state.exportLongEdge); setVal('output-filename', state.exportFilenameTemplate);
        document.getElementById('quality-label').textContent = state.exportQuality + '%';
      }

      // 恢复激活状态
      if (sessionState?.activeJobId && jobs.find(j => j.id === sessionState.activeJobId)) {
        state.activeJobId = sessionState.activeJobId;
      } else {
        state.activeJobId = jobs[0].id;
      }
      if (sessionState?.activePresetId) {
        state.activePresetId = sessionState.activePresetId;
        // 更新预设网格高亮
        renderPresetGrid();
      }

      // 重建缩略图（thumbUrl 已存入 DB，但如果缺失则重新生成）
      const builtInStickers = new Map((window.StickerLibrary?.builtIns || []).map(asset => [asset.id, asset]));
      for (const job of state.jobs) {
        if (!Array.isArray(job.stickers)) job.stickers = [];
        job.stickers.forEach(sticker => {
          const latest = builtInStickers.get(sticker.assetId);
          if (latest) Object.assign(sticker, { name: latest.name, src: latest.src, ratio: latest.ratio, attribution: latest.attribution || null });
          sticker.strokeWidth ??= 0; sticker.strokeColor ||= '#ffffff'; sticker.shadowEnabled ??= true;
          sticker.shadowColor ||= '#000000'; sticker.shadowBlur ??= .035; sticker.shadowDistance ??= .025; sticker.shadowOpacity ??= .28;
        });
        if (!job.thumbUrl || !job.presetId) queuePhotoImport(job);
      }

      selectJob(state.activeJobId);
      updateEmptyState();

      showToast(`已恢复上次编辑（${jobs.length} 张）`, 'info');
    } catch (e) {
      console.warn('会话恢复失败', e);
    }
  }

  /** 清空会话按钮设置 */
  function setupClearSession() {
    const btn = document.getElementById('btn-clear-session');
    if (!btn) return;
    btn.addEventListener('click', async () => {
      if (!confirm(`确认清空所有 ${state.jobs.length} 张照片？此操作不可恢复。`)) return;
      try {
        await SessionStore.clearAll();
      } catch (e) {
        console.warn('清空失败', e);
      }
      state.jobs = [];
      exitCollageMode(); CollageStudio.restore(null);
      CreativeTools.photosChanged();
      state.activeJobId = null;
      clearPreview();
      updateFilmstrip();
      updateEmptyState();
      showToast('已清空所有照片', 'info');
      updateStorageUsage();
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 启动
  // ══════════════════════════════════════════════════════════════════════════
  document.addEventListener('DOMContentLoaded', init);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(e => console.warn('离线缓存注册失败', e));
  }

})();
