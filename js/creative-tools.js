/** Local photo finishing workflows. No photo or font is uploaded. */
window.CreativeTools = (() => {
  'use strict';
  let app, dialog, busy = false, cancelled = false, fonts = [], fontRestore;
  let carousel = { pages: 1, width: 1080, height: 1350, color: '#f4efe4', items: [] };
  let recipes = [
    { name: '竖版发布', width: 1800, height: 2400, fit: 'contain' },
    { name: '方形封面', width: 1800, height: 1800, fit: 'contain' },
    { name: '高清存档', width: 0, height: 3000, fit: 'contain' },
  ];
  let deliverySettings = {}, recipeOffsets = {}, selectedItem = null, previewVersion = 0;
  const $ = id => document.getElementById(id);
  const clone = value => structuredClone(value);
  const id = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || 0));
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { app.showToast('本机存储空间不足，请保存工程备份', 'warn'); } };
  const deliveryIds = ['contact-title','contact-cols','contact-rows','contact-style','contact-meta','recipe-format','recipe-limit','recipe-metadata'];
  function persist() {
    for (const key of deliveryIds) if ($(key)) deliverySettings[key] = $(key).type === 'checkbox' ? $(key).checked : $(key).value;
    write('pf_creative', { carousel, recipes, recipeOffsets, deliverySettings }); app.save();
  }
  function applyDeliverySettings() {
    for (const key of deliveryIds) if ($(key) && deliverySettings[key] !== undefined) {
      if ($(key).type === 'checkbox') $(key).checked = Boolean(deliverySettings[key]);
      else $(key).value = deliverySettings[key];
    }
  }
  function checkCancel() { if (cancelled) throw new DOMException('操作已取消，未下载部分结果', 'AbortError'); }
  function status(text) {
    $('creative-status').textContent = text;
    if (app.state.layoutEditing) $('layout-status').textContent = text;
  }
  async function run(task) {
    if (busy) return;
    busy = true; cancelled = false; status('正在准备…');
    dialog.querySelectorAll('[data-creative-page], .creative-nav, .creative-scope').forEach(el => { el.inert = true; });
    const inline = !dialog.open;
    const layoutControls = ['graphic-presets-editor','tab-layout','layout-toolbar-tools','layout-output-tools','carousel-text'];
    if (inline) layoutControls.forEach(id => { $(id).inert = true; });
    const cancel = $(inline ? 'layout-cancel' : 'creative-cancel');
    cancel.hidden = false; $('creative-close').disabled = true;
    $('layout-back-to-frames').disabled = inline;
    $('layout-clear-effects').disabled = inline;
    try { await app.ready(); await fontRestore; checkCancel(); await task(); status('已完成'); }
    catch (error) { status(error.message || '操作失败'); app.showToast(error.message || '操作失败', error.name === 'AbortError' ? 'info' : 'error'); }
    finally {
      busy = false; cancelled = false; layoutControls.forEach(id => { $(id).inert = false; });
      dialog.querySelectorAll('[data-creative-page], .creative-nav, .creative-scope').forEach(el => { el.inert = false; });
      cancel.hidden = true; $('creative-close').disabled = false; $('layout-back-to-frames').disabled = false; $('layout-clear-effects').disabled = false;
    }
  }
  function jobs() {
    const scope = $('creative-scope').value;
    const result = app.state.jobs.filter(job => scope === 'all' || (scope === 'keep' ? job.pick === 'keep' : scope === 'selected' ? app.state.selectedJobIds.has(job.id) : (job.pick || 'pending') === 'pending'));
    if (!result.length) throw new Error('当前范围没有照片，请先导入照片或调整范围');
    return result;
  }
  function requireJob() { const job = app.activeJob(); if (!job) throw new Error('请先导入并选择照片'); return job; }
  async function image(job, edge = 1600) { return CanvasRenderer.render(job.file, app.merged(job), job, edge); }
  function canvas(width, height, color) {
    const out = document.createElement('canvas'); out.width = width; out.height = height;
    if (color) { const ctx = out.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, width, height); }
    return out;
  }
  function drawFit(ctx, source, x, y, width, height, fit = 'contain', offset = { x: .5, y: .5 }) {
    const scale = (fit === 'cover' ? Math.max : Math.min)(width / source.width, height / source.height);
    const w = source.width * scale, h = source.height * scale;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, width, height); ctx.clip();
    ctx.drawImage(source, x + (width - w) * offset.x, y + (height - h) * offset.y, w, h); ctx.restore();
  }
  async function downloadZip(zip, name) {
    checkCancel(); status('正在打包…');
    const blob = await zip.generateAsync({ type: 'blob' }, meta => { checkCancel(); status(`正在打包 ${Math.round(meta.percent)}%`); });
    checkCancel(); saveAs(blob, name);
  }
  function layoutIcon(id, label, icon, attributes = '') {
    return `<button type="button" class="btn layout-icon" ${id ? `id="${id}"` : ''} title="${label}" aria-label="${label}" ${attributes}><svg aria-hidden="true"><use href="#icon-${icon}"/></svg></button>`;
  }
  function mountLayoutControls() {
    $('btn-graphic-presets').insertAdjacentHTML('afterend', `
      <button id="layout-clear-effects" class="btn layout-mode-action" type="button" title="清空当前排版并回到边框预设，可恢复图文" aria-label="清空效果" hidden><svg aria-hidden="true"><use href="#icon-clear"/></svg><span>清空效果</span></button>
      <button id="layout-restore-effects" class="btn layout-mode-action" type="button" title="恢复刚刚清空的图文排版" aria-label="恢复图文" hidden><svg aria-hidden="true"><use href="#icon-undo"/></svg><span>恢复图文</span></button>`);
    $('tab-presets').insertAdjacentHTML('beforeend', `<section id="graphic-presets-editor" class="layout-controls layout-library" aria-label="图文模板与素材" hidden>
            <section data-layout-library-panel="templates">
              <div class="template-search-row">
                <label class="preset-search-wrap"><input id="layout-template-search" type="search" aria-label="搜索图文模板" placeholder="搜索模板"></label>
                <div class="layout-template-actions" role="group" aria-label="模板库操作">
                  ${layoutIcon('layout-browse-all','打开全部模板，可分类筛选和逐页预览','grid','aria-haspopup="dialog"')}
                  ${layoutIcon('layout-resume','继续编辑当前图文草稿','edit-text','hidden')}
                  ${layoutIcon('layout-new-from-library','新建空白画布','page-add')}
                  ${layoutIcon('layout-save-preset','保存为我的预设','save','hidden')}
                  <details class="template-assets-menu">
                    <summary aria-label="打开照片和贴图素材" title="打开照片和贴图素材"><svg aria-hidden="true"><use href="#icon-layers"/></svg></summary>
                    <div>
                      <button type="button" class="btn" data-layout-library="photos">照片</button>
                      <button type="button" class="btn" data-layout-library="stickers">贴图</button>
                    </div>
                  </details>
                </div>
              </div>
              <div id="layout-template-groups" class="layout-template-groups catalog-filters" role="group" aria-label="模板分类"></div>
              <form id="layout-save-form" hidden>
                <label for="layout-save-name">预设名称</label>
                <input id="layout-save-name" type="text" maxlength="40" required>
                <div><button class="btn btn-primary" type="submit">保存</button><button class="btn" type="button" id="layout-save-dismiss">取消</button></div>
              </form>
              <div id="layout-templates" class="layout-templates"></div>
            </section>
            <section data-layout-library-panel="photos" hidden>
              <div class="layout-library-actions">
                ${layoutIcon('','返回模板','back','data-layout-library="templates"')}
                <h3 id="layout-photo-title" class="layout-library-title">照片素材</h3>
                ${layoutIcon('layout-import','导入照片','upload')}<input type="file" id="layout-photo-file" accept="image/*,.heic,.heif,.tif,.tiff" multiple hidden>
                ${layoutIcon('carousel-fill','用照片自动排版','grid','data-task')}
              </div>
              <p id="layout-photo-prompt">导入照片后即可填充图位。</p><div id="layout-photos" class="layout-photos"></div>
            </section>
            <section data-layout-library-panel="stickers" hidden>
              <div class="layout-library-actions">
                ${layoutIcon('','返回模板','back','data-layout-library="templates"')}
                <h3 class="layout-library-title">贴图素材</h3>
                ${layoutIcon('layout-add-shape','添加色块','page-add')}
              </div>
              <label class="layout-search"><input id="layout-sticker-search" type="search" aria-label="搜索贴图" placeholder="搜索贴图"></label>
              <div id="layout-stickers" class="layout-photos"></div>
            </section>
          </section>`);
    $('tab-layout').innerHTML = `<div class="layout-controls layout-properties" aria-label="画布与元素属性">
            <h3 id="layout-property-name" class="layout-property-title">画布属性</h3>
            <div class="layout-property-body">
              <div id="layout-canvas-fields" class="layout-canvas-fields">
                <div class="creative-form-grid"><label>页数<input id="carousel-pages" type="number" min="1" max="10"></label><label>画布背景<input id="carousel-color" type="color"></label><label>单页宽 · px<input id="carousel-width" type="number" min="320" max="2400"></label><label>单页高 · px<input id="carousel-height" type="number" min="320" max="3000"></label></div>
                <button class="btn" id="layout-new" type="button">新建空白画布</button>
              </div>
              <div id="layout-item-fields" hidden>
                <label class="creative-element-select">当前图层<select id="carousel-items"></select></label>
                <div class="layout-layer-actions">
                  <div id="layout-photo-tools" class="layout-library-actions" hidden>
                    ${layoutIcon('', '编辑照片边框', 'layer-frame','data-layout-photo-tool="border"')}
                    ${layoutIcon('', '编辑照片信息和字体', 'info','data-layout-photo-tool="info"')}
                    ${layoutIcon('layout-replace-photo','替换照片','photos')}
                  </div>
                  ${layoutIcon('carousel-back','下移一层','prev')}
                  ${layoutIcon('carousel-front','上移一层','next')}
                  ${layoutIcon('layout-duplicate','复制元素','page-copy')}
                  ${layoutIcon('carousel-remove','删除元素','trash')}
                  ${layoutIcon('layout-canvas-properties','查看画布属性','page')}
                </div>
                <details id="layout-photo-picker" hidden>
                  <summary title="浏览照片缩略图">
                    <span class="layout-current-thumb"><img id="layout-current-photo" alt="" hidden><svg aria-hidden="true"><use href="#icon-photos"/></svg></span>
                    <span class="layout-current-photo-label"><strong>替换照片</strong><small id="layout-current-photo-name"></small></span>
                    <svg class="layout-photo-picker-chevron" aria-hidden="true"><use href="#icon-next"/></svg>
                  </summary>
                  <div class="layout-photo-picker-body">
                    <div id="layout-photo-choices" class="layout-photo-choices" role="group" aria-label="照片缩略图"></div>
                    <div class="layout-photo-picker-actions">
                      <button id="layout-photo-picker-import" class="btn" type="button" data-task>导入照片</button>
                      <input id="layout-photo-picker-file" type="file" accept="image/*,.heic,.heif,.tif,.tiff" multiple hidden>
                      <button id="layout-photo-clear" class="btn" type="button">清空图位</button>
                    </div>
                  </div>
                </details>
                <div id="carousel-inspector" class="creative-row"></div>
              </div>
            </div>
          </div>`;
    $('tab-output').insertAdjacentHTML('afterbegin', `
      <div class="layout-controls layout-export-options" id="layout-output-tools" hidden>
        <label>作品导出<select id="layout-export-format"><option value="zip">切页 ZIP</option><option value="jpg">当前页图片</option><option value="pdf">整组 PDF</option></select></label>
        <button id="carousel-export" class="btn btn-primary" type="button">导出排版作品</button>
      </div>`);
    $('filmstrip-bar').insertAdjacentHTML('beforebegin', `
      <div id="layout-page-controls" class="layout-controls layout-page-strip" aria-label="画布页" hidden>
        <span id="layout-document-name"></span>
        ${layoutIcon('carousel-prev-page','上一页','prev')}
        <div id="layout-pages" class="layout-pages"></div>
        ${layoutIcon('carousel-next-page','下一页','next')}
        ${layoutIcon('layout-page-photos','照片素材：替换选中图位或放入当前页','photos')}
        <div id="layout-mobile-history"></div>
        <span id="layout-status" role="status" aria-live="polite"></span>
        <button type="button" class="btn" id="layout-cancel" hidden>取消操作</button>
      </div>`);
    $('carousel-text').insertAdjacentHTML('beforebegin', `
      <div class="layout-controls layout-toolbar-tools" id="layout-toolbar-tools" hidden>
        <button class="btn" id="layout-back-to-frames" type="button" aria-label="返回单张照片" title="回到边框预设，保留图文草稿"><svg aria-hidden="true"><use href="#icon-back"/></svg><span>回到边框</span></button>
        <button class="btn" id="carousel-photo" type="button" aria-label="添加当前照片" title="添加当前照片"><svg aria-hidden="true"><use href="#icon-photos"/></svg><span>加照片</span></button>
        <label class="layout-toggle-icon" title="对齐吸附，拖动时按 Alt 临时暂停"><input id="carousel-snap" type="checkbox" aria-label="对齐吸附" checked><svg aria-hidden="true"><use href="#icon-magnet"/></svg></label>
        <label class="layout-toggle-icon" title="显示参考线"><input id="carousel-guides" type="checkbox" aria-label="显示参考线" checked><svg aria-hidden="true"><use href="#icon-guides"/></svg></label>
        <label class="layout-toggle-icon" id="layout-pan-option" title="拖动浏览画布"><input id="carousel-pan" type="checkbox" aria-label="拖动浏览画布"><svg aria-hidden="true"><use href="#icon-hand"/></svg></label>
      </div>`);
    for (const host of ['graphic-presets-editor','tab-layout','layout-output-tools','layout-toolbar-tools']) decorateFields($(host));
  }
  function setup(adapter) {
    app = adapter;
    const saved = read('pf_creative', null);
    if (saved?.carousel?.items && Array.isArray(saved.recipes)) {
      carousel = saved.carousel; recipes = saved.recipes; recipeOffsets = saved.recipeOffsets || {}; deliverySettings = saved.deliverySettings || {};
    }
    document.body.insertAdjacentHTML('beforeend', `
      <dialog id="creative-dialog" class="creative-dialog" aria-labelledby="creative-title">
        <header class="creative-header">
          <h2 id="creative-title">作品工具</h2>
          <button id="creative-close" class="btn creative-close" type="button" aria-label="关闭作品工具" title="关闭"><svg aria-hidden="true"><use href="#icon-close"/></svg></button>
        </header>
        <nav class="creative-nav" aria-label="作品工具分类">
          ${[
            ['style', '配色与签名', '配色签名', 'M12 3a9 9 0 1 0 0 18h1a2 2 0 1 0 0-4h-1a2 2 0 0 1 0-4h5a4 4 0 0 0 4-4c0-4-4-6-9-6Z'],
            ['pick', '选片', '选片', 'm8 12 3 3 5-6M4 3h16v18H4z'],
            ['project', '工程', '工程', 'M3 7V4h6l3 3h9v13H3z'],
            ['contact', '联系表', '联系表', 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18'],
            ['recipes', '多规格导出', '多规格', 'M4 4h10v10H4zM10 18v3h11V10h-3'],
            ['carousel', '图文模板', '模板', 'M2 6h8v12H2zM14 6h8v12h-8zM10 12h4'],
          ].map(([key, label, shortLabel, path]) => `<button type="button" class="btn" data-page="${key}" aria-label="${label}" aria-pressed="${key === 'style'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><span class="creative-nav-full">${label}</span><span class="creative-nav-short">${shortLabel}</span></button>`).join('')}
        </nav>
        <div class="creative-scope"><label><span>处理范围</span><select id="creative-scope"><option value="all">全部照片</option><option value="keep">仅保留</option><option value="pending">仅待定</option><option value="selected">胶片条中选中的照片</option></select></label><span id="creative-count"></span></div>
        <div class="creative-body">
        <section data-creative-page="style" class="creative-style-grid">
          <article class="creative-card creative-palette-card">
            <div class="creative-card-heading"><h3>照片配色</h3></div>
            <div class="creative-palette-layout">
              <div class="creative-palette-source"><span class="creative-caption">照片中的颜色</span><div id="palette-swatches" class="palette-swatches" aria-label="照片主色"></div><button class="btn" id="palette-extract" data-task>提取照片配色 <span aria-hidden="true">↗</span></button></div>
              <div><div class="creative-form-grid"><label>配色方案 <select id="palette-mode"><option value="dominant">主色边框</option><option value="light">浅色留白</option><option value="dark">深色展览</option></select></label><label>批量方式 <select id="palette-batch"><option value="individual">每张照片分别取色</option><option value="shared">整组使用当前选色</option></select></label></div>
              <div class="creative-action-row"><label><input id="palette-text" type="checkbox" checked>同步文字与描边</label><button id="palette-apply" class="btn btn-primary" data-task>应用配色</button></div></div>
            </div>
          </article>
          <article class="creative-card creative-font-card"><div class="creative-card-heading"><h3>我的字体</h3></div>
            <label class="btn creative-upload">＋ 导入字体<input id="creative-font-file" type="file" accept=".ttf,.otf,.woff,.woff2" hidden multiple></label><span class="creative-hint">TTF / OTF / WOFF · 单个最大 20 MB</span><ul id="creative-fonts"></ul>
          </article>
          <article class="creative-card creative-signature-card"><div class="creative-card-heading"><h3>签名样式</h3></div>
            <div class="creative-input-action"><label>保存新样式<input id="signature-name" maxlength="80" placeholder="例如：我的摄影署名"></label><button class="btn" id="signature-save" data-task>保存签名</button></div>
            <div class="creative-input-action"><label>使用已有样式<select id="signature-list"></select></label><button class="btn btn-primary" id="signature-apply" data-task>应用签名</button><button class="btn creative-danger" id="signature-delete">删除</button></div>
          </article>
        </section>
        <section data-creative-page="pick" hidden>
          <article class="creative-card"><div class="creative-card-heading"><h3>选片标记</h3></div>
          <div class="creative-pick-toolbar"><label>胶片条筛选<select id="pick-filter"><option value="all">全部</option><option value="keep">保留</option><option value="pending">待定</option><option value="reject">排除</option></select></label>
          <div class="creative-actions">${[['keep','保留'],['pending','待定'],['reject','排除']].map(([key,label]) => `<button class="btn" data-mark="${key}">标记为${label}</button>`).join('')}</div></div>
          <div id="pick-grid" class="pick-grid"></div></article>
        </section>
        <section data-creative-page="project" hidden>
          <div class="creative-project-grid"><article class="creative-card"><h3>保存工程</h3><button class="btn btn-primary" id="project-save" data-task>保存 .photoframe 工程</button><span class="creative-hint">包含原图 · 仅在本机打包</span></article>
          <article class="creative-card"><h3>打开工程</h3><label class="btn creative-upload">选择工程文件<input id="project-file" type="file" accept=".photoframe" hidden></label></article></div>
          <div id="project-review" class="creative-card" hidden><p id="project-summary"></p><p>打开后将替换当前工作区，请先保存当前工程。</p><button class="btn btn-primary" id="project-open" data-task>打开已检查的工程</button></div>
        </section>
        <section data-creative-page="contact" hidden>
          <article class="creative-card"><div class="creative-card-heading"><h3>胶卷联系表</h3></div>
          <div class="creative-form-grid creative-form-four"><label>标题<input id="contact-title" value="我的胶卷" maxlength="120"></label><label>样式<select id="contact-style"><option value="clean">简洁选片</option><option value="film">胶片收藏</option></select></label><label>列数<input id="contact-cols" type="number" min="2" max="8" value="6"></label><label>每页行数<input id="contact-rows" type="number" min="2" max="8" value="6"></label></div>
          <div class="creative-action-row"><label><input id="contact-meta" type="checkbox" checked>显示文件名、日期与器材</label><div class="creative-actions"><button class="btn" id="contact-preview" data-task>预览首页</button><button class="btn" id="contact-jpg" data-task>导出 JPG</button><button class="btn btn-primary" id="contact-pdf" data-task>导出 PDF</button></div></div></article>
          <div class="creative-preview-stage"><canvas id="contact-canvas" hidden class="creative-preview" aria-label="联系表预览"></canvas><span class="creative-preview-empty">暂无预览</span></div>
        </section>
        <section data-creative-page="recipes" hidden>
          <article class="creative-card"><div class="creative-card-heading"><h3>导出方案</h3><button id="recipe-add" class="btn">＋ 添加方案</button></div><div id="recipe-list"></div></article>
          <article class="creative-card"><div class="creative-card-heading"><div><h3>文件与拍摄信息</h3><p>图片会重新编码并移除原始 EXIF / GPS。需要时可另附 JSON 拍摄信息。</p></div></div>
          <div class="creative-form-grid creative-form-three"><label>文件格式<select id="recipe-format"><option value="jpeg">JPEG</option><option value="png">PNG</option></select></label><label>JPEG 大小上限 · MB<input id="recipe-limit" type="number" min="0" max="50" step="0.1" value="0"><small>0 为不限，必要时会降低尺寸</small></label><label>拍摄信息附档<select id="recipe-metadata"><option value="none">不附带元数据</option><option value="camera">相机、镜头与日期（不含 GPS）</option><option value="gps">拍摄信息与 GPS</option></select></label></div></article>
          <article class="creative-card"><div class="creative-card-heading"><h3>检查裁切</h3></div><div class="creative-form-grid creative-form-three"><label>预览方案<select id="recipe-preview-choice"></select></label><label>水平位置<input id="recipe-x" type="range" min="0" max="1" step="0.01" value="0.5"></label><label>垂直位置<input id="recipe-y" type="range" min="0" max="1" step="0.01" value="0.5"></label></div>
          <div class="creative-actions"><button id="recipe-preview" class="btn" data-task>预览并估算大小</button><span id="recipe-estimate" class="creative-hint"></span></div><canvas id="recipe-canvas" hidden class="creative-preview" aria-label="多规格裁切预览"></canvas></article>
          <div class="creative-page-actions"><button id="recipe-export" class="btn btn-primary" data-task>导出所选方案 ZIP</button></div>
        </section>
        </div>
        <footer><span class="creative-status-dot" aria-hidden="true"></span><p id="creative-status" role="status" aria-live="polite">所有处理均在本机完成。</p><button id="creative-cancel" class="btn" hidden>取消操作</button></footer>
      </dialog>`);
    dialog = $('creative-dialog');
    mountLayoutControls();
    decorateFields(dialog);
    $('btn-creative-tools').onclick = () => { dialog.showModal(); renderPicks(); refreshCount(); };
    $('btn-graphic-presets').onclick = () => openGraphicPresets();
    $('btn-frame-presets').onclick = () => showPresetGroup(false);
    $('layout-back-to-frames').onclick = closeGraphicPresets;
    $('layout-clear-effects').onclick = clearLayoutEffects;
    $('layout-restore-effects').onclick = restoreLayoutEffects;
    $('layout-page-photos').onclick = openLayoutPhotos;
    $('layout-cancel').onclick = $('creative-cancel').onclick = () => { cancelled = true; status('正在取消，等待当前照片处理结束…'); };
    $('creative-close').onclick = () => { if (!busy) dialog.close(); };
    dialog.addEventListener('keydown', event => { if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && ['z','y'].includes(event.key.toLowerCase()))) event.stopPropagation(); });
    dialog.addEventListener('cancel', event => { if (busy) { event.preventDefault(); cancelled = true; } });
    dialog.querySelectorAll('[data-page]').forEach(button => { button.onclick = () => showPage(button.dataset.page); });
    $('creative-scope').onchange = refreshCount;
    $('palette-extract').onclick = () => run(extractCurrent);
    $('palette-apply').onclick = () => run(applyPalette);
    $('creative-font-file').onchange = event => run(async () => { for (const file of event.target.files) { checkCancel(); await importFont(file); } event.target.value = ''; });
    setupSignatures(); setupPicks(); setupProject(); setupContact(); setupRecipes(); setupCarousel();
    applyDeliverySettings();
    dialog.addEventListener('change', event => { if (deliveryIds.includes(event.target.id)) persist(); });
    fontRestore = restoreFonts();
    // Contextual shortcuts keep common actions close to existing controls.
    const shortcut = (parent, label, icon, page) => {
      const host = $(parent);
      host.insertAdjacentHTML('beforeend',layoutIcon('',label,icon));
      const button = host.lastElementChild;
      button.classList.add('creative-shortcut','property-icon');
      button.onclick = () => { dialog.showModal(); showPage(page); refreshCount(); };
    };
    shortcut('group-background', '从照片自动配色', 'eyedropper', 'style');
    shortcut('group-typography', '导入字体 / 我的签名', 'edit-text', 'style');
    shortcut('tab-output', '联系表 / 多规格 / 工程', 'grid', 'contact');
  }
  function decorateFields(root) {
    root.querySelectorAll('label').forEach(label => {
      if (label.classList.contains('btn')) return;
      const control = label.querySelector('input, select, textarea');
      if (!control) return;
      label.classList.add(control.type === 'checkbox' ? 'creative-check' : 'creative-field');
      const textNodes = [...label.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      if (textNodes.length) {
        const caption = document.createElement('span'); caption.textContent = textNodes.map(node => node.textContent.trim()).join(' ');
        textNodes[0].replaceWith(caption); textNodes.slice(1).forEach(node => node.remove());
      }
    });
  }
  function showPresetGroup(graphic) {
    $('graphic-presets-editor').hidden = !graphic;
    $('panel-left').classList.toggle('graphic-library-open',graphic);
    for (const [button,active] of [['btn-graphic-presets',graphic],['btn-frame-presets',!graphic]]) {
      $(button).classList.toggle('active',active);
      $(button).setAttribute('aria-pressed',String(active));
    }
  }
  function openGraphicPresets(resume = false) {
    if (busy) return;
    if (dialog.open) dialog.close();
    showPresetGroup(true);
    selectLayoutLibrary('templates');
    app.editorUI.showPresets();
    if (resume) activateLayout();
    syncCarousel(); renderLayoutLibrary();
    app.ready().then(() => {
      if (app.state.layoutEditing && separateFrameStickers()) persist();
      if (!$('graphic-presets-editor').hidden) { renderItemOptions(); renderLayoutLibrary(); renderCarousel(); }
    });
  }
  function activateLayout() {
    if (app.state.layoutEditing) return;
    clearedLayoutPage = null;
    layoutPageWidth = 0;
    if (separateFrameStickers()) persist();
    clearCarouselCache();
    app.editorUI.setLayout(true);
    const canvas = $('canvas-preview');
    canvas.style.touchAction = $('carousel-pan').checked ? 'pan-x pan-y' : 'none';
    syncCarousel(); renderCarousel();
  }
  function closeGraphicPresets() {
    if (busy) return;
    ++previewVersion; layoutGuides = {};
    $('canvas-preview').style.touchAction = '';
    $('canvas-preview').style.removeProperty('--layout-pointer');
    $('canvas-preview').removeAttribute('aria-busy');
    app.editorUI.setLayout(false);
    showPresetGroup(false);
    syncLayoutModeActions();
    const returnTo = matchMedia('(max-width: 768px)').matches
      ? document.querySelector('.mobile-nav-tab[data-panel="presets"]') : $('btn-frame-presets');
    returnTo.focus({ preventScroll:true });
  }
  let clearedLayoutPage = null;
  function syncLayoutModeActions() {
    $('layout-clear-effects').hidden = !app.state.layoutEditing || !carousel.items.length;
    $('layout-restore-effects').hidden = app.state.layoutEditing || clearedLayoutPage === null;
    $('layout-resume').hidden = app.state.layoutEditing || !carousel.items.length;
  }
  function clearLayoutEffects() {
    if (busy || !app.state.layoutEditing || !carousel.items.length) return;
    const previousPage = layoutPage;
    rememberLayout();
    carousel = { pages:1, width:1080, height:1350, color:'#f4efe4', items:[] };
    selectedItem = null; layoutPage = 0; clearedLayoutPage = previousPage;
    persist(); closeGraphicPresets();
    app.editorUI.showPresets();
    app.showToast('已清空图文效果，可在预设旁恢复图文。');
  }
  function restoreLayoutEffects() {
    if (busy || clearedLayoutPage === null) return;
    const page = clearedLayoutPage;
    stepLayoutHistory(layoutPast,layoutFuture);
    openGraphicPresets(true);
    goToLayoutPage(page);
    app.editorUI.inspectLayout({mobile:false});
    status('已恢复图文排版');
  }
  function showPage(page) {
    if (page === 'carousel') { openGraphicPresets(true); return; }
    dialog.querySelectorAll('[data-creative-page]').forEach(section => { section.hidden = section.dataset.creativePage !== page; });
    dialog.querySelectorAll('[data-page]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.page === page)));
    $('creative-dialog').querySelector('.creative-body').scrollTop = 0;
    if (page === 'pick') renderPicks();

  }
  function refreshCount() { try { $('creative-count').textContent = `${jobs().length} 张照片`; } catch { $('creative-count').textContent = '0 张照片'; } }

  // Quantized histogram, sampled at low resolution; no full-resolution pixel copy.
  async function palette(job) {
    const source = await CanvasRenderer.loadPreviewSource(job.file);
    const tiny = canvas(64, 64); const ctx = tiny.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source.image, 0, 0, 64, 64);
    const pixels = ctx.getImageData(0, 0, 64, 64).data, histogram = new Map();
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 128) continue;
      const key = [pixels[i], pixels[i+1], pixels[i+2]].map(n => Math.min(240, Math.round(n / 32) * 32)).join(',');
      histogram.set(key, (histogram.get(key) || 0) + 1);
    }
    const chosen = [];
    for (const [key] of [...histogram].sort((a,b) => b[1]-a[1])) {
      const rgb = key.split(',').map(Number);
      if (chosen.every(other => rgb.reduce((sum,n,i) => sum + (n-other[i])**2, 0) > 2500)) chosen.push(rgb);
      if (chosen.length === 6) break;
    }
    return (chosen.length ? chosen : [[240,240,240]]).map(rgb => '#' + rgb.map(n => n.toString(16).padStart(2,'0')).join(''));
  }
  let chosenColor = '#f4efe4';
  async function extractCurrent() {
    const colors = await palette(requireJob()); chosenColor = colors[0];
    $('palette-swatches').replaceChildren(...colors.map(color => {
      const button = document.createElement('button'); button.type = 'button'; button.style.background = color;
      button.setAttribute('aria-label', `选择配色 ${color}`); button.setAttribute('aria-pressed', String(color === chosenColor)); button.title = color;
      button.onclick = () => { chosenColor = color; $('palette-swatches').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === button))); };
      return button;
    }));
  }
  function themeColor(hex, mode) {
    const rgb = hex.match(/\w\w/g).map(n => parseInt(n,16));
    return '#' + rgb.map(n => Math.round(mode === 'light' ? n*.18 + 255*.82 : mode === 'dark' ? n*.2 : n).toString(16).padStart(2,'0')).join('');
  }
  function textColor(hex) {
    const rgb = hex.match(/\w\w/g).map(n => { const c = parseInt(n,16)/255; return c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4; });
    return rgb[0]*.2126 + rgb[1]*.7152 + rgb[2]*.0722 > .179 ? '#171717' : '#ffffff';
  }
  async function applyPalette() {
    const targets = jobs(), patches = [];
    for (const [i, job] of targets.entries()) {
      checkCancel(); status(`配色 ${i+1} / ${targets.length}`);
      const base = $('palette-batch').value === 'individual' ? (await palette(job))[0] : chosenColor;
      patches.push([job, themeColor(base, $('palette-mode').value)]);
    }
    checkCancel(); app.recordHistory('自动照片配色');
    for (const [job, color] of patches) {
      const film = app.merged(job).border.film;
      if (film) job.borderOverrides.film = { ...film, colorPalette: { base: color, ...($('palette-text').checked ? { ink: textColor(color), marks: textColor(color) } : {}) } };
      Object.assign(job.borderOverrides, { color, backgroundMode: 'solid' });
      if ($('palette-text').checked) { job.infoOverrides.fontColor = textColor(color); job.borderOverrides.photoStrokeColor = textColor(color); }
    }
    app.refresh();
  }
  async function loadFont(record) {
    const face = new FontFace(record.id, await record.file.arrayBuffer()); await face.load(); document.fonts.add(face);
    FontLibrary.register(record.id, record.name); return face;
  }
  async function importFont(file, family = `PF_${id().replaceAll('-','')}`) {
    if (file.size > 20 * 1024 * 1024) throw new Error('单个字体文件不能超过 20 MB');
    const record = { id: family, name: file.name.replace(/\.[^.]+$/, ''), file };
    await loadFont(record); await SessionStore.saveFont(record);
    fonts = [...fonts.filter(font => font.id !== family), record]; renderFonts();
  }
  async function restoreFonts() {
    try { fonts = await SessionStore.listFonts(); for (const font of fonts) await loadFont(font); renderFonts(); app.refresh(); }
    catch { app.showToast('部分字体恢复失败，请重新导入字体文件', 'warn'); }
  }
  function renderFonts() { $('creative-fonts').replaceChildren(...fonts.map(font => { const li = document.createElement('li'); li.textContent = `${font.name} · 摄影 Film`; li.style.fontFamily = FontLibrary.cssFamily(font.id); return li; })); }
  function signatures() { return read('pf_signatures', []); }
  function signatureOptions() { $('signature-list').replaceChildren(new Option('选择已保存的签名', ''), ...signatures().map(item => new Option(item.name,item.id))); }
  function setupSignatures() {
    signatureOptions();
    $('signature-save').onclick = () => run(async () => {
      const job = requireJob(), name = $('signature-name').value.trim(); if (!name) throw new Error('请输入签名样式名称');
      const list = signatures(); list.push({ id: id(), name, info: clone(app.merged(job).infoBar) }); write('pf_signatures',list); signatureOptions(); $('signature-list').value = list.at(-1).id;
    });
    $('signature-apply').onclick = () => run(async () => {
      const signature = signatures().find(item => item.id === $('signature-list').value); if (!signature) throw new Error('请先保存或选择签名');
      const targets = jobs(); app.recordHistory('应用签名'); targets.forEach(job => { job.infoOverrides = clone(signature.info); }); app.refresh();
    });
    $('signature-delete').onclick = () => { write('pf_signatures', signatures().filter(item => item.id !== $('signature-list').value)); signatureOptions(); };
  }
  const markNames = { keep: '保留', pending: '待定', reject: '排除' };
  function setupPicks() {
    $('pick-filter').onchange = () => { app.state.pickFilter = $('pick-filter').value; const first = app.state.jobs.find(job => app.state.pickFilter === 'all' || (job.pick || 'pending') === app.state.pickFilter); if (first) app.selectJob(first.id); app.refresh(); renderPicks(); };
    dialog.querySelectorAll('[data-mark]').forEach(button => { button.onclick = () => run(async () => {
      const targets = jobs(); app.recordHistory('选片标记'); targets.forEach(job => { job.pick = button.dataset.mark; }); app.refresh(); renderPicks(); refreshCount();
    }); });
  }
  function renderPicks() {
    $('pick-grid').replaceChildren(...app.state.jobs.filter(job => $('pick-filter').value === 'all' || (job.pick || 'pending') === $('pick-filter').value).map(job => {
      const card = document.createElement('div'), button = document.createElement('button'), select = document.createElement('select');
      button.type = 'button'; button.className = 'pick-photo'; const img = document.createElement('img'); img.src = job.thumbUrl || ''; img.alt = job.file.name; button.append(img);
      button.setAttribute('aria-label', `选择照片 ${job.file.name}`); button.setAttribute('aria-pressed',String(job.id === app.state.activeJobId));
      button.onclick = () => { app.selectJob(job.id); renderPicks(); };
      for (const [key, label] of Object.entries(markNames)) select.add(new Option(label,key));
      select.value = job.pick || 'pending'; select.setAttribute('aria-label', `${job.file.name} 选片标记`);
      select.onchange = () => { app.recordHistory('选片标记'); job.pick = select.value; app.refresh(); renderPicks(); refreshCount(); };
      const name = document.createElement('small'); name.textContent = job.file.name; card.append(button,name,select); return card;
    }));
  }

  // Versioned archive: File objects have explicit binary entries, all other edits stay JSON.
  async function packProject() {
    const zip = new JSZip(), binaries = new Map();
    async function encode(value) {
      checkCancel();
      if (value instanceof Blob) {
        if (!binaries.has(value)) {
          const path = `files/${binaries.size}`; binaries.set(value,path); zip.file(path,value);
        }
        return { $file: binaries.get(value), name: value.name || 'asset', type: value.type, lastModified: value.lastModified || 0 };
      }
      if (Array.isArray(value)) return Promise.all(value.map(encode));
      if (value && typeof value === 'object') {
        const result = {};
        for (const [key, item] of Object.entries(value)) {
          if (key === 'thumbUrl' || key === 'status') continue;
          result[key] = await encode(item);
        }
        return result;
      }
      return value;
    }
    photosChanged();
    const state = app.state;
    const payload = {
      jobs: state.jobs, presets: state.presets, activePresetId: state.activePresetId, activeJobId: state.activeJobId,
      deliverySettings, presetBundle: Storage.exportPresetBundle(), customStickers: state.customStickers, fonts, signatures: signatures(), carousel, recipes, recipeOffsets,
      output: { format: state.exportFormat, quality: state.exportQuality, longEdge: state.exportLongEdge, filenameTemplate: state.exportFilenameTemplate },
      collageBook: CollageStudio.exportBook(), collageTemplates: CollageStudio.exportTemplates(),
      collage: state.collageMode ? { layout: state.collageLayout, cells: state.collageCells, style: state.collageStyle, title: $('collage-title-input').value, subtitle: $('collage-subtitle-input').value } : null,
    };
    status('正在整理原图与素材…');
    zip.file('project.json', JSON.stringify({ format:'PhotoFrame', version:1, data: await encode(payload) }));
    await downloadZip(zip, `PhotoFrame_${new Date().toISOString().slice(0,10)}.photoframe`);
  }
  async function unpackProject(file) {
    if (file.size > 1024**3) throw new Error('工程文件超过 1 GB，请拆分工程后打开');
    const zip = await JSZip.loadAsync(file);
    const entries = Object.values(zip.files);
    if (entries.length > 500) throw new Error('工程文件条目过多');
    const inflated = entries.reduce((sum, entry) => sum + (entry._data?.uncompressedSize || 0), 0);
    if (inflated > 1024**3) throw new Error('解压后工程超过 1 GB');
    if (!zip.file('project.json')) throw new Error('不是有效的 PhotoFrame 工程');
    const manifest = JSON.parse(await zip.file('project.json').async('string'));
    if (manifest.format !== 'PhotoFrame' || manifest.version !== 1) throw new Error('暂不支持此工程版本');
    const cache = new Map(); let nodes = 0;
    async function decode(value, depth = 0) {
      if (++nodes > 200000 || depth > 40) throw new Error('工程结构过于复杂');
      checkCancel();
      if (value?.$file) {
        if (!/^files\/\d+$/.test(value.$file) || !zip.file(value.$file)) throw new Error('工程缺少原图或字体');
        if (!cache.has(value.$file)) cache.set(value.$file, new File([await zip.file(value.$file).async('arraybuffer')],value.name,{type:value.type,lastModified:value.lastModified}));
        return cache.get(value.$file);
      }
      if (Array.isArray(value)) { const out = []; for (const item of value) out.push(await decode(item, depth+1)); return out; }
      if (value && typeof value === 'object') {
        const out = {};
        for (const [key,item] of Object.entries(value)) {
          if (['__proto__','constructor','prototype'].includes(key)) throw new Error('工程含不支持的字段');
          out[key] = await decode(item,depth+1);
        }
        return out;
      }
      return value;
    }
    const data = await decode(manifest.data);
    if (!Array.isArray(data.jobs) || data.jobs.length > 72 || !Array.isArray(data.presets) || !data.presets.length || data.presets.length > 1000 || data.jobs.some(job => !(job.file instanceof File) || typeof job.id !== 'string')) throw new Error('工程照片或预设数据不完整');
    if (data.presets.some(p => !p || typeof p.id !== 'string' || !p.border || !p.infoBar) || !Array.isArray(data.customStickers)) throw new Error('工程预设或贴图数据无效');
    for (const job of data.jobs) {
      if (!job.overrides || !job.borderOverrides || !job.infoOverrides || !Array.isArray(job.stickers)) throw new Error('工程照片编辑数据无效');
    }
    if (data.collageBook) CollageEngine.validate(data.collageBook);
    if (data.collageTemplates) {
      if(!Array.isArray(data.collageTemplates)||data.collageTemplates.length>30)throw new Error('拼图版式库无效');
      data.collageTemplates.forEach(t=>{if(typeof t.name!=='string')throw new Error('拼图版式名称无效');CollageEngine.validate({pages:[t.page],index:0});});
    }
    if (data.collage && (!data.collage.layout?.cellCount || !Array.isArray(data.collage.cells) || data.collage.cells.length !== data.collage.layout.cellCount || data.collage.cells.some(cell => cell.file !== null && !(cell.file instanceof File)) || !data.collage.style)) throw new Error('工程拼图数据无效');
    if (new Set(data.jobs.map(job => job.id)).size !== data.jobs.length) throw new Error('工程照片 ID 重复');
    if (!Array.isArray(data.fonts) || data.fonts.length > 100 || !Array.isArray(data.signatures)) throw new Error('工程字体或签名数据无效');
    validateCarousel(data.carousel, data.jobs, data.customStickers);
    validateRecipes(data.recipes);
    // Validate font binaries before changing the current editor.
    for (const font of data.fonts) {
      if (!(font.file instanceof File) || font.file.size > 20*1024**2 || !/^PF_[a-zA-Z0-9]+$/.test(font.id)) throw new Error('工程字体数据无效');
      await new FontFace(font.id, await font.file.arrayBuffer()).load();
    }
    return data;
  }
  function setupProject() {
    let pendingProject = null;
    $('project-save').onclick = () => run(packProject);
    $('project-file').onchange = event => {
      const file = event.target.files[0]; if (!file) return;
      pendingProject = null; $('project-review').hidden = true;
      run(async () => {
        const data = await unpackProject(file); checkCancel(); pendingProject = data;
        $('project-summary').textContent = `已检查：${data.jobs.length} 张照片、${data.fonts.length} 个字体、${data.carousel.items.length} 个多页元素${data.collage ? '，含当前拼图' : ''}。`;
        $('project-review').hidden = false;
      });
      event.target.value = '';
    };
    $('project-open').onclick = () => run(async () => {
      if (!pendingProject) throw new Error('请先选择并检查工程');
      const data = pendingProject;
      // Keep an in-memory copy until replacement succeeds; archives are explicitly opened by the user.
      for (const font of data.fonts) await importFont(font.file,font.id);
      if (cancelled) checkCancel();
      $('creative-cancel').hidden = true;
      await app.replaceProject(data);
      $('pick-filter').value = 'all';
      clearedLayoutPage = null;
      layoutPast.length = 0; layoutFuture.length = 0; selectedItem = null; carousel = data.carousel; recipes = data.recipes; recipeOffsets = data.recipeOffsets || {}; deliverySettings = data.deliverySettings || {}; applyDeliverySettings();
      write('pf_signatures',data.signatures); signatureOptions(); persist(); renderRecipes(); syncCarousel();
      if (data.output) {
        Object.assign(app.state, { exportFormat:data.output.format, exportQuality:data.output.quality, exportLongEdge:data.output.longEdge, exportFilenameTemplate:data.output.filenameTemplate });
        $('quality-label').textContent = data.output.quality + '%';
        $('output-filename').value = data.output.filenameTemplate;
        for (const [key,value] of Object.entries({ 'output-format':data.output.format, 'output-quality':data.output.quality, 'output-resolution':data.output.longEdge })) if ($(key)) $(key).value = value;
      }
      pendingProject = null; $('project-review').hidden = true; renderPicks(); refreshCount(); app.refresh();
    });
  }

  function contactOptions() {
    return { cols:Math.round(clamp($('contact-cols').value,2,8)), rows:Math.round(clamp($('contact-rows').value,2,8)), dark:$('contact-style').value === 'film', meta:$('contact-meta').checked, title:$('contact-title').value };
  }
  async function contactPage(list, pageIndex, options) {
    const { cols,rows,dark,meta,title } = options;
    const width = 2400, margin = 80, gap = 24, cellW = (width-margin*2-gap*(cols-1))/cols;
    const photoH = cellW*.72, cellH = photoH + (meta ? 105 : 48), height = Math.ceil(160+rows*cellH+gap*(rows-1)+80);
    const out = canvas(width,height,dark ? '#171717' : '#ffffff'), ctx = out.getContext('2d');
    ctx.fillStyle = dark ? '#e9dfc7' : '#222'; ctx.font = '40px system-ui'; ctx.fillText(title || 'PhotoFrame 联系表',margin,70,width-margin*2);
    ctx.font = '22px system-ui'; ctx.fillText(`第 ${pageIndex+1} 页 · ${list.length} 张照片`,margin,110);
    const start = pageIndex*cols*rows;
    for (let i = start; i < Math.min(list.length,start+cols*rows); i++) {
      checkCancel(); status(`联系表 ${i+1} / ${list.length}`);
      const job = list[i], local = i-start, x = margin+(local%cols)*(cellW+gap), y = 160+Math.floor(local/cols)*(cellH+gap);
      const source = await image(job,Math.ceil(cellW*2)); drawFit(ctx,source,x,y,cellW,photoH); source.width = source.height = 0;
      const pick = markNames[job.pick || 'pending'];
      ctx.fillStyle = dark ? '#e9dfc7' : '#222'; ctx.font = '22px system-ui';
      ctx.fillText(`${String(i+1).padStart(2,'0')} · ${pick}`,x,y+photoH+30,cellW);
      if (meta) {
        ctx.font = '18px system-ui'; ctx.fillText(job.file.name,x,y+photoH+56,cellW);
        ctx.fillText(job.overrides?.date || job.exif?.date || '',x,y+photoH+79,cellW);
        ctx.fillText(job.overrides?.camera || job.exif?.camera || '',x,y+photoH+102,cellW);
      }
    }
    return out;
  }
  function showCanvas(target, source) { target.hidden = false; target.width = source.width; target.height = source.height; target.getContext('2d').drawImage(source,0,0); }
  // Minimal PDF writer embeds JPEG pages with exact byte offsets and no external dependency.
  async function makePDF(pages) {
    const encoder = new TextEncoder(), chunks = [], offsets = [0]; let length = 0;
    const put = value => { const bytes = typeof value === 'string' ? encoder.encode(value) : value; chunks.push(bytes); length += bytes.length; };
    const object = (n,body,stream) => {
      offsets[n] = length; put(`${n} 0 obj\n${body}`);
      if (stream) { put('\nstream\n'); put(stream); put('\nendstream'); }
      put('\nendobj\n');
    };
    put('%PDF-1.4\n'); object(1,'<< /Type /Catalog /Pages 2 0 R >>');
    object(2,`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_,i) => `${3+i*3} 0 R`).join(' ')}] >>`);
    for (const [i,page] of pages.entries()) {
      const n = 3+i*3, h = 595*page.height/page.width;
      object(n,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 ${h}] /Resources << /XObject << /Im ${n+1} 0 R >> >> /Contents ${n+2} 0 R >>`);
      object(n+1,`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.length} >>`,page.bytes);
      const stream = encoder.encode(`q 595 0 0 ${h} 0 0 cm /Im Do Q`); object(n+2,`<< /Length ${stream.length} >>`,stream);
    }
    const xref = length, count = 3+pages.length*3;
    put(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let i=1;i<count;i++) put(`${String(offsets[i]).padStart(10,'0')} 00000 n \n`);
    put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(chunks,{type:'application/pdf'});
  }
  function setupContact() {
    $('contact-preview').onclick = () => run(async () => { const page = await contactPage(jobs(),0,contactOptions()); showCanvas($('contact-canvas'),page); page.width = page.height = 0; });
    for (const type of ['jpg','pdf']) $('contact-'+type).onclick = () => run(async () => {
      const list = jobs(), options = contactOptions(), count = Math.ceil(list.length/(options.cols*options.rows)), zip = new JSZip(), pages = [];
      for (let i=0;i<count;i++) {
        checkCancel(); const page = await contactPage(list,i,options), width = page.width, height = page.height;
        const blob = await CanvasRenderer.canvasToBlob(page,'jpeg',.93); page.width = page.height = 0;
        if (type === 'pdf') pages.push({width,height,bytes:new Uint8Array(await blob.arrayBuffer())});
        else zip.file(`联系表_${String(i+1).padStart(2,'0')}.jpg`,blob);
      }
      checkCancel();
      if (type === 'pdf') { const blob = await makePDF(pages); checkCancel(); saveAs(blob,'PhotoFrame_联系表.pdf'); }
      else await downloadZip(zip,'PhotoFrame_联系表.zip');
    });
  }

  function validateRecipes(list) {
    if (!Array.isArray(list) || list.length < 1 || list.length > 12 || list.some(recipe => !Number.isInteger(recipe.width) || !Number.isInteger(recipe.height) || recipe.width < 0 || recipe.width > 6000 || recipe.height < 320 || recipe.height > 6000 || (recipe.width !== 0 && recipe.width < 320) || !['contain','cover'].includes(recipe.fit) || typeof recipe.name !== 'string')) throw new Error('导出方案尺寸无效：宽为 0 或 320–6000，高为 320–6000');
  }
  function renderRecipes() {
    $('recipe-list').replaceChildren(...recipes.map((recipe,i) => {
      const row = document.createElement('div'); row.className = 'recipe-row';
      row.innerHTML = `<label><input type="checkbox" data-key="enabled" ${recipe.enabled !== false ? 'checked' : ''}>导出</label>
        <label>名称<input data-key="name" value="${esc(recipe.name)}" maxlength="50"></label>
        <label>宽（0 为等比）<input data-key="width" type="number" min="0" max="6000" value="${recipe.width}"></label>
        <label>高<input data-key="height" type="number" min="320" max="6000" value="${recipe.height}"></label>
        <label>适配<select data-key="fit"><option value="contain">完整留白</option><option value="cover">裁切填满</option></select></label>
        <button class="btn" type="button" aria-label="删除方案 ${i+1}">删除</button>`;
      row.querySelector('select').value = recipe.fit;
      row.querySelectorAll('[data-key]').forEach(input => { input.onchange = () => {
        const key = input.dataset.key;
        recipe[key] = key === 'enabled' ? input.checked : ['width','height'].includes(key) ? Math.round(Number(input.value)) : input.value;
        persist(); recipeChoices();
      }; });
      row.querySelector('button').onclick = () => { if (recipes.length === 1) return app.showToast('至少保留一个导出方案','warn'); recipes.splice(i,1); recipeOffsets = {}; persist(); renderRecipes(); };
      decorateFields(row); return row;
    }));
    recipeChoices();
  }
  function recipeChoices() {
    const previous = $('recipe-preview-choice').value;
    $('recipe-preview-choice').replaceChildren(...recipes.map((recipe,i) => new Option(recipe.name,String(i))));
    $('recipe-preview-choice').value = Number(previous) < recipes.length ? previous || '0' : '0';
  }
  function offsetKey(job,index) { return `${job.id}:${index}`; }
  async function recipeCanvas(job,recipe,index) {
    const source = await image(job,recipe.width === 0 ? recipe.height : Math.min(6000,Math.max(recipe.width,recipe.height)));
    if (!recipe.width) return source;
    const out = canvas(recipe.width,recipe.height,app.merged(job).border?.color || '#ffffff');
    drawFit(out.getContext('2d'),source,0,0,out.width,out.height,recipe.fit,recipeOffsets[offsetKey(job,index)] || {x:.5,y:.5});
    source.width = source.height = 0; return out;
  }
  async function encodeSize(source, format, limitMB) {
    let quality = .95, out = source, owned = false;
    const limit = format === 'jpeg' && limitMB > 0 ? limitMB*1024**2 : Infinity;
    try {
      for (let pass=0;pass<40;pass++) {
        checkCancel();
        const blob = await CanvasRenderer.canvasToBlob(out,format,quality);
        if (blob.size <= limit) return {blob,width:out.width,height:out.height};
        if (quality > .46) quality = Math.max(.45,quality-.1);
        else {
          const scaled = canvas(Math.max(1,Math.floor(out.width*.8)),Math.max(1,Math.floor(out.height*.8)));
          scaled.getContext('2d').drawImage(out,0,0,scaled.width,scaled.height);
          if (owned) out.width = out.height = 0;
          out = scaled; owned = true; quality = .8;
        }
      }
      throw new Error('无法满足文件大小上限，请调高上限或降低输出尺寸');
    } finally { if (owned) out.width = out.height = 0; }
  }
  function setupRecipes() {
    renderRecipes();
    $('recipe-add').onclick = () => {
      if (recipes.length >= 12) return app.showToast('最多 12 个导出方案','warn');
      recipes.push({name:`自定义 ${recipes.length+1}`,width:1800,height:2400,fit:'contain'}); persist(); renderRecipes();
    };
    $('recipe-preview-choice').onchange = () => {
      const job = app.activeJob(), offset = job && recipeOffsets[offsetKey(job,Number($('recipe-preview-choice').value))];
      $('recipe-x').value = offset?.x ?? .5; $('recipe-y').value = offset?.y ?? .5;
    };
    for (const axis of ['x','y']) $('recipe-'+axis).oninput = () => {
      const job = app.activeJob(); if (!job) return;
      recipeOffsets[offsetKey(job,Number($('recipe-preview-choice').value))] = { x:Number($('recipe-x').value), y:Number($('recipe-y').value) }; persist();
    };
    $('recipe-preview').onclick = () => run(async () => {
      validateRecipes(recipes); const job = requireJob(), index = Number($('recipe-preview-choice').value);
      const source = await recipeCanvas(job,recipes[index],index);
      try {
        const result = await encodeSize(source,$('recipe-format').value,clamp($('recipe-limit').value,0,50));
        showCanvas($('recipe-canvas'),source);
        $('recipe-estimate').textContent = `${result.width} × ${result.height} · ${(result.blob.size/1024**2).toFixed(2)} MB${result.width !== source.width ? ' · 为满足上限已降低分辨率' : ''}`;
      } finally { source.width = source.height = 0; }
    });
    $('recipe-export').onclick = () => run(async () => {
      validateRecipes(recipes);
      const list = jobs(), enabled = recipes.map((recipe,index) => ({recipe,index})).filter(({recipe}) => recipe.enabled !== false);
      if (!enabled.length) throw new Error('请至少勾选一个导出方案');
      const zip = new JSZip(), format = $('recipe-format').value, limit = clamp($('recipe-limit').value,0,50), report = [];
      for (const {recipe,index} of enabled) for (const [i,job] of list.entries()) {
        checkCancel(); status(`${recipe.name} · ${i+1} / ${list.length}`);
        const source = await recipeCanvas(job,recipe,index);
        try {
          const {blob,width,height} = await encodeSize(source,format,limit);
          const filename = BatchProcessor.resolveFilename(app.state.exportFilenameTemplate,job,i+1,format === 'jpeg' ? 'jpg' : 'png');
          const folder = `${String(index+1).padStart(2,'0')}_${recipe.name.replace(/[^\w\u4e00-\u9fff-]/g,'_') || '方案'}`;
          const path = `${folder}/${String(i+1).padStart(3,'0')}_${filename}`;
          zip.file(path,blob);
          if ($('recipe-metadata').value !== 'none') {
            const exif = job.exif || {}, manual = job.overrides || {};
            const metadata = { source:job.file.name, camera:manual.camera || exif.camera || '', lens:exif.lens || '', date:manual.date || exif.date || '', film:manual.film || '', aperture:exif.aperture || '', shutter:exif.shutter || '', iso:exif.iso || '', focalLength:exif.focalLength || '' };
            if ($('recipe-metadata').value === 'gps') metadata.gps = exif.gps || null;
            zip.file(path.replace(/\.[^.]+$/,'.json'),JSON.stringify(metadata,null,2));
          }
          report.push(`${folder}/${filename}\t${width}x${height}\t${blob.size} bytes`);
        } finally { source.width = source.height = 0; }
      }
      zip.file('导出说明.txt',`所有照片已重新编码，图片不包含原图 EXIF 和 GPS。拍摄信息附档：${$('recipe-metadata').selectedOptions[0].textContent}。JPEG 超过上限时会降低质量，必要时降低尺寸。\n${report.join('\n')}`);
      await downloadZip(zip,'PhotoFrame_多规格.zip');
    });
  }

  function validateCarousel(data, jobList, customStickers = app.state.customStickers) {
    if (!data || !Array.isArray(data.items) || data.items.length > 200 || !Number.isInteger(data.pages) || data.pages < 1 || data.pages > 10 || !Number.isInteger(data.width) || data.width < 320 || data.width > 2400 || !Number.isInteger(data.height) || data.height < 320 || data.height > 3000 || !/^#[0-9a-f]{6}$/i.test(data.color)) throw new Error('多页画布数据或尺寸无效');
    const jobIds = new Set(jobList.map(job => job.id));
    const stickerIds = new Set([...StickerLibrary.builtIns,...customStickers].map(asset => asset.id));
    for (const item of data.items) {
      if (item.type === 'collage') CollageEngine.validate({pages:[item.page],index:0});
      if (!Object.prototype.hasOwnProperty.call(layoutTypes, item.type) || typeof item.id !== 'string' || ![item.x,item.y,item.w,item.h,item.rotation || 0].every(Number.isFinite) || item.w < 1 || item.h < 1 || Math.abs(item.x) > 50000 || Math.abs(item.y) > 50000 || item.w > 50000 || item.h > 50000 || (item.type === 'photo' && item.jobId && !jobIds.has(item.jobId)) || (item.type === 'text' && (typeof item.text !== 'string' || item.text.length > 2000))) throw new Error('多页元素数据无效或引用照片缺失');
      if (item.type === 'sticker') {
        const map = item.terrain;
        const source = item.src;
        const validMap = map && TerrainMap.validPoint(map.center) && Number.isFinite(map.widthKm) && map.widthKm > 0;
        const validSource = typeof source === 'string' && /^data:image\/(png|jpeg|webp|svg\+xml);base64,/i.test(source);
        if ((!stickerIds.has(item.stickerId) && !validSource && !validMap) || (source && !validSource) || (map && !validMap)) {
          throw new Error('贴图素材缺失或无效');
        }
      }
    }
  }
  const layoutPast = [], layoutFuture = [];
  const layoutTypes = { photo: '照片', text: '文字', collage: '拼图', sticker: '贴图', shape: '色块' };
  let layoutPage = 0, layoutGroup = 0, layoutGuides = {}, userLayoutTemplates = [];
  let layoutPageWidth = 0, requestedLayoutScroll = null;

  function rememberLayout(entry = { document: clone(carousel), selectedItem }) {
    layoutPast.push(entry);
    if (layoutPast.length > 32) layoutPast.shift();
    layoutFuture.length = 0;
    syncLayoutHistory();
  }
  function syncLayoutHistory() {
    app.editorUI.syncHistory();
  }
  function stepLayoutHistory(source, destination) {
    if (!source.length) return;
    const snapshot = source.pop();
    if (snapshot.photos) {
      destination.push({photos:app.historySnapshot()});
      app.restoreHistory(snapshot.photos);
      syncLayoutHistory(); refreshLayoutPhotos();
      return;
    }
    if (app.state.borderResizeMode) app.editorUI.inspectLayout();
    destination.push({ document: clone(carousel), selectedItem });
    carousel = snapshot.document; selectedItem = snapshot.selectedItem; layoutGuides = {};
    repairLayoutPhotoRefs();
    persist(); syncCarousel(); renderLayoutTemplates(); renderCarousel();
  }
  function selectLayoutLibrary(panel) {
    $('graphic-presets-editor').querySelectorAll('[data-layout-library]').forEach(button => button.setAttribute('aria-pressed', button.dataset.layoutLibrary === panel));
    $('graphic-presets-editor').querySelectorAll('[data-layout-library-panel]').forEach(section => { section.hidden = section.dataset.layoutLibraryPanel !== panel; });
  }
  function currentItem() { return carousel.items.find(item => item.id === selectedItem); }
  function layoutJob(jobId) { return app.state.jobs.find(job => job.id === jobId); }
  function layoutStickers() { return [...StickerLibrary.builtIns,...app.state.customStickers]; }
  function stickerAsset(stickerId) { return layoutStickers().find(sticker => sticker.id === stickerId); }
  function layoutMetadata(item, composition) {
    const photo = composition.items.find(layer => layer.type === 'photo' && layer.slot === item.metadataSlot);
    const job = layoutJob(photo?.jobId);
    return [
      job?.overrides?.camera || job?.exif?.camera,
      job?.overrides?.film || job?.exif?.lens,
      job?.exif?.focalLength, job?.exif?.aperture, job?.exif?.shutter, job?.exif?.iso,
    ].filter(Boolean).join('  /  ');
  }
  function layoutText(item, composition = carousel) {
    return item.metadataSlot === undefined ? item.text : layoutMetadata(item, composition);
  }
  function layoutItemName(item) {
    if (item.type === 'text') return (layoutText(item) || item.text).trim().slice(0, 40) || '空白文字';
    if (item.type === 'photo') return layoutJob(item.jobId)?.file.name || '空照片位';
    if (item.type === 'sticker') return item.name || stickerAsset(item.stickerId)?.name || '贴图';
    if (item.type === 'collage') return '拼图页面';
    return layoutTypes[item.type];
  }
  function syncCarousel() {
    for (const key of ['pages','width','height','color']) $('carousel-'+key).value = carousel[key];
    $('layout-document-name').textContent = carousel.name || '';
    syncLayoutModeActions();
    $('layout-save-preset').hidden = !app.state.layoutEditing || !carousel.items.length;
    if (app.state.layoutEditing) $('preview-size-info').textContent = `画布 ${carousel.width} × ${carousel.height}px`;
    layoutPage = clamp(layoutPage, 0, carousel.pages - 1);
    const pages = $('layout-pages');
    pages.replaceChildren(...Array.from({length: carousel.pages}, (_, index) => {
      const button = layoutButton(`第 ${index + 1} 页`, 'btn', () => navigateLayoutPage(index));
      return button;
    }));
    syncLayoutPages(); syncLayoutHistory(); renderItemOptions();
  }
  function syncLayoutPages() {
    Array.from($('layout-pages').children).forEach((button, index) => button.setAttribute('aria-pressed', index === layoutPage));
    $('carousel-prev-page').disabled = layoutPage === 0;
    $('carousel-next-page').disabled = layoutPage === carousel.pages - 1;
    $('carousel-prev-page').hidden = $('carousel-next-page').hidden = carousel.pages === 1;
  }
  function goToLayoutPage(index) {
    layoutPage = clamp(index, 0, carousel.pages - 1);
    const scroll = $('canvas-preview').parentElement;
    scroll.scrollLeft = layoutPage * layoutPageWidth;
    requestedLayoutScroll = scroll.scrollLeft;
    syncLayoutPages();
    const button = $('layout-pages').children[layoutPage];
    if (button) {
      const list = button.parentElement;
      if (button.offsetLeft < list.scrollLeft) list.scrollLeft = button.offsetLeft;
      else if (button.offsetLeft + button.offsetWidth > list.scrollLeft + list.clientWidth) {
        list.scrollLeft = button.offsetLeft + button.offsetWidth - list.clientWidth;
      }
    }
  }
  function navigateLayoutPage(index) {
    goToLayoutPage(index);
    const item = currentItem();
    if (!item) return;
    const bounds = layoutExtent(item);
    if (bounds.x[2] <= layoutPage * carousel.width || bounds.x[0] >= (layoutPage + 1) * carousel.width) {
      selectLayoutItem(null);
      app.editorUI.inspectLayout({mobile:false});
    }
  }
  function layoutButton(label, className, action) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = className; button.textContent = label; button.onclick = action;
    return button;
  }
  function selectLayoutItem(item, reveal = false) {
    const next = item?.id || null;
    if (app.state.borderResizeMode) app.editorUI.finishFrameEditing();
    if (next !== selectedItem) $('tab-layout').scrollTop = 0;
    selectedItem = next;
    if (item?.type === 'photo' && item.jobId && layoutJob(item.jobId) && app.activeJob()?.id !== item.jobId) app.selectJob(item.jobId);
    renderItemOptions(); renderCarousel();
    if (reveal) app.editorUI.inspectLayout();
  }
  function renderItemOptions() {
    $('carousel-items').replaceChildren(new Option('选择元素',''),...carousel.items.map((item,i) => new Option(`${i+1}. ${layoutItemName(item)}`,item.id)));
    $('carousel-items').value = selectedItem || '';
    renderLayoutLayers(); renderInspector();
  }
  function renderLayoutLayers() {
    if (!app.state.layoutEditing) return;
    const rows = [...carousel.items].reverse().map(item => ({
      key:item.id,type:item.type,name:layoutItemName(item),detail:item.locked ? '已锁定' : layoutTypes[item.type],
    }));
    rows.push({key:'layout-background',type:'background',name:'画布背景'});
    app.editorUI.renderLayerList(rows,selectedItem || 'layout-background',key => {
      const item = carousel.items.find(layer => layer.id === key);
      if (item) goToLayoutPage(Math.floor((item.x + item.w / 2) / carousel.width));
      selectLayoutItem(item,true);
    });
  }
  function templateGroups() {
    return [...LayoutTemplates.groups,{name:'我的预设',templates:userLayoutTemplates}];
  }

  function templateMatches(template, query, category = '') {
    if (!query) return true;
    const terms = `${template.name} ${category} ${template.pages > 1 ? '多页' : '单页'} ${template.width}×${template.height}`.toLowerCase();
    const words = query.toLowerCase().trim().replace(/(\d)\s*[x×]\s*(?=\d)/g,'$1×').split(/\s+/);
    return words.every(word => terms.includes(word));
  }

  let thumbnailQueue = Promise.resolve();
  const templateThumbnails = new IntersectionObserver(entries => {
    for (const {target,isIntersecting} of entries) {
      if (!isIntersecting) continue;
      templateThumbnails.unobserve(target);
      thumbnailQueue = thumbnailQueue.then(() => target.isConnected && target.paint()).catch(error => {
        if (target.isConnected) target.classList.add('has-preview-error');
        console.warn('模板缩略图生成失败', error);
      });
    }
  });

  function templatePreview(template, pageIndex = null, onPreview = null) {
    const detailed = pageIndex !== null;
    const sample = document.createElement('span');
    sample.className = 'layout-template-sample';
    sample.setAttribute('aria-hidden','true');
    sample.style.setProperty('--preview-page-ratio',template.width/template.height);
    const first = pageIndex ?? 0, count = detailed ? 1 : Math.min(template.pages,3);
    sample.style.setProperty('--preview-page-count',count);
    const pages = Array.from({length:count},() => {
      const page = canvas(1,1);
      page.className = 'layout-template-page';
      page.style.backgroundColor = template.color;
      sample.append(page);
      return page;
    });
    const paint = async () => {
      if (!sample.isConnected) return;
      const composition = templateComposition(template);
      const scale = Math.min(1,(detailed ? 1400 : 240)/Math.max(template.width,template.height));
      if (detailed) await fontRestore;
      for (const [offset,page] of pages.entries()) {
        if (!sample.isConnected) return;
        const issue = await paintCarousel(page,scale,false,first+offset,{composition,thumbnail:!detailed});
        page.dataset.ready = 'true';
        onPreview?.(issue);
      }
    };
    if (detailed) {
      requestAnimationFrame(() => paint().catch(error => onPreview?.(error.message)));
    } else {
      sample.paint = paint;
      templateThumbnails.observe(sample);
    }
    return sample;
  }

  function templateCard(template,onSelect,selected = false) {
    const button = layoutButton('','layout-template',onSelect);
    button.dataset.templateId = template.id;
    button.setAttribute('aria-pressed',String(selected));
    const caption = document.createElement('span'); caption.className = 'layout-template-caption';
    const name = document.createElement('strong'); name.textContent = template.name;
    const details = document.createElement('small');
    const photos = template.items.filter(item => item.type === 'photo').length;
    details.textContent = `${template.pages} 页 · ${photos} 图位`;
    caption.append(name,details); button.append(templatePreview(template),caption);
    return button;
  }

  function resetTemplateCards(list) {
    for (const sample of list.querySelectorAll('.layout-template-sample')) templateThumbnails.unobserve(sample);
    list.replaceChildren();
  }

  let renderedTemplateCatalog;
  function renderLayoutTemplates(resetScroll = false) {
    const groups = templateGroups(), filter = $('layout-template-groups');
    const previousFocus = [...filter.children].indexOf(document.activeElement);
    filter.replaceChildren(...groups.map((group,index) => {
      const button = layoutButton(group.name,'cat-btn',() => {
        layoutGroup = index; renderLayoutTemplates(true);
      });
      button.setAttribute('aria-pressed',String(index === layoutGroup));
      return button;
    }));
    if (previousFocus >= 0) filter.children[previousFocus]?.focus({preventScroll:true});
    const selectedGroup = groups[layoutGroup], query = $('layout-template-search').value.trim();
    const visible = (query ? groups : [selectedGroup]).flatMap(group => group.templates.filter(item => templateMatches(item,query,group.name)));
    let list = $('layout-templates');
    const signature = JSON.stringify([query,visible.map(item => item.id),app.state.jobs.map(job => [job.id,Boolean(job.thumbUrl)])]);
    if (signature === renderedTemplateCatalog) {
      for (const card of list.querySelectorAll('[data-template-id]')) card.setAttribute('aria-pressed',String(card.dataset.templateId === carousel.templateId));
      return;
    }
    renderedTemplateCatalog = signature;
    resetTemplateCards(list);
    if (resetScroll) {
      // A new results list starts at the top even during a touch fling.
      const nextList = list.cloneNode(false);
      list.replaceWith(nextList);
      list = nextList;
    }
    if (!visible.length) {
      list.textContent = query ? '没有匹配的图文模板。' : '编辑一个版面后，即可保存到这里。';
      return;
    }
    list.replaceChildren(...visible.map(template => {
      const button = templateCard(template,() => applyLayoutTemplate(template),carousel.templateId === template.id);
      if (!template.custom) return button;
      const entry = document.createElement('div'); entry.className = 'layout-template-entry'; entry.append(button);
      const remove = layoutButton('移除','btn layout-template-remove',() => {
        userLayoutTemplates = userLayoutTemplates.filter(item => item.id !== template.id);
        write('pf_layout_templates',userLayoutTemplates); renderLayoutTemplates();
        status(`已移除「${template.name}」`);
      });
      remove.setAttribute('aria-label',`移除预设 ${template.name}`);
      entry.append(remove);
      return entry;
    }));
  }

  function setupTemplateBrowser() {
    document.body.insertAdjacentHTML('beforeend',`
      <dialog id="template-browser" class="template-browser" aria-labelledby="template-browser-title">
        <header class="template-browser-header">
          <div><h2 id="template-browser-title">全部模板</h2><output id="template-browser-count" role="status"></output></div>
          <button type="button" class="btn layout-icon" id="template-browser-close" aria-label="关闭模板库"><svg aria-hidden="true"><use href="#icon-close"/></svg></button>
        </header>
        <div class="template-browser-filters">
          <label class="template-browser-search"><svg aria-hidden="true"><use href="#icon-search"/></svg><input type="search" id="template-browser-query" aria-label="搜索模板" placeholder="搜名称、用途或尺寸"></label>
          <div id="template-browser-category" class="template-filter-tags" role="group" aria-label="模板分类"></div>
          <div id="template-browser-pages" class="template-filter-tags" role="group" aria-label="模板页数"></div>
        </div>
        <div class="template-browser-body">
          <div id="template-browser-grid" class="template-browser-grid"></div>
          <aside class="template-browser-preview" aria-label="模板预览">
            <div id="template-browser-sample"></div>
            <output id="template-browser-note" role="status"></output>
            <div id="template-browser-pagination" class="template-browser-pagination" aria-label="模板预览页码" hidden>
              <button type="button" id="template-browser-prev" class="btn" aria-label="预览上一页"><svg aria-hidden="true"><use href="#icon-back"/></svg></button>
              <output id="template-browser-page" role="status"></output>
              <button type="button" id="template-browser-next" class="btn" aria-label="预览下一页"><svg aria-hidden="true"><use href="#icon-back"/></svg></button>
            </div>
            <div class="template-browser-selection">
              <div><h3 id="template-browser-name"></h3><p id="template-browser-detail"></p></div>
              <button type="button" id="template-browser-expand" class="btn" aria-label="预览大图" aria-expanded="false" aria-controls="template-browser-sample"><svg aria-hidden="true"><use href="#icon-eye"/></svg></button>
              <button type="button" id="template-browser-apply" class="btn btn-primary">应用模板</button>
            </div>
          </aside>
        </div>
      </dialog>`);
    const modal = $('template-browser'), category = $('template-browser-category'), grid = $('template-browser-grid');
    const search = $('template-browser-query'), pages = $('template-browser-pages'), apply = $('template-browser-apply');
    const expand = $('template-browser-expand'), sample = $('template-browser-sample');
    const prev = $('template-browser-prev'), next = $('template-browser-next');
    let chosen = null;
    let page = 0;
    let categoryFilter = '', pageFilter = '';

    let previewRequest = 0;
    function showPage(index) {
      page = index;
      const request = ++previewRequest;
      const note = $('template-browser-note');
      note.textContent = chosen ? '正在生成预览…' : '';
      sample.replaceChildren(...(chosen ? [templatePreview(chosen,page,issue => {
        if (request !== previewRequest) return;
        if (typeof issue === 'string') note.textContent = `预览失败：${issue}`;
        else if (issue.failed) note.textContent = '部分素材读取失败，可在应用后替换。';
        else note.textContent = issue.empty ? `本页有 ${issue.empty} 个空图位` : '';
      })] : []));
      $('template-browser-pagination').hidden = !chosen || chosen.pages < 2;
      $('template-browser-page').textContent = chosen ? `${page + 1} / ${chosen.pages}` : '';
      prev.disabled = page === 0;
      next.disabled = !chosen || page >= chosen.pages-1;
    }

    function setExpanded(value) {
      modal.classList.toggle('is-preview-expanded',value);
      expand.setAttribute('aria-expanded',String(value));
      expand.setAttribute('aria-label',value ? '返回模板列表' : '预览大图');
      expand.querySelector('use').setAttribute('href',value ? '#icon-back' : '#icon-eye');
    }

    function select(template) {
      const selectedPage = chosen?.id === template?.id ? page : 0;
      chosen = template;
      $('template-browser-name').textContent = template?.name || '选择模板';
      $('template-browser-detail').textContent = template ? `${template.width} × ${template.height} px · ${template.pages} 页` : '更改分类或搜索词可查看更多模板。';
      if (!template) setExpanded(false);
      showPage(selectedPage);
      expand.disabled = !template;
      apply.disabled = !template;
      for (const card of grid.querySelectorAll('[data-template-id]')) card.setAttribute('aria-pressed',String(card.dataset.templateId === chosen?.id));
    }

    function render() {
      const list = templateGroups().filter(group => !categoryFilter || group.name === categoryFilter)
        .flatMap(group => group.templates.filter(template => templateMatches(template,search.value,group.name)));
      const visible = list.filter(template => !pageFilter || (pageFilter === 'single' ? template.pages === 1 : template.pages > 1));
      resetTemplateCards(grid);
      grid.append(...visible.map(template => templateCard(template,() => select(template))));
      $('template-browser-count').textContent = `${visible.length} 套`;
      if (!visible.length) grid.append(Object.assign(document.createElement('p'),{textContent:'没有匹配的模板。'}));
      select(visible.find(template => template.id === chosen?.id) || visible[0] || null);
      grid.scrollTop = 0;
    }

    function mountFilters(container, options, change) {
      container.replaceChildren(...options.map(([value,label]) => {
        const button = layoutButton(label,'template-filter-tag',() => {
          for (const tag of container.children) tag.setAttribute('aria-pressed',String(tag === button));
          change(value); render();
        });
        button.setAttribute('aria-pressed',String(!value));
        return button;
      }));
      container.scrollLeft = 0;
    }
    $('layout-browse-all').onclick = () => {
      categoryFilter = ''; pageFilter = ''; search.value = ''; chosen = null;
      mountFilters(category,[['','全部分类'],...templateGroups().map(group => [group.name,group.name])],value => { categoryFilter = value; });
      mountFilters(pages,[['','任意页数'],['single','单页'],['multiple','多页']],value => { pageFilter = value; });
      setExpanded(false);
      render(); modal.showModal();
    };
    $('template-browser-close').onclick = () => modal.close();
    expand.onclick = () => setExpanded(!modal.classList.contains('is-preview-expanded'));
    prev.onclick = () => showPage(page-1);
    next.onclick = () => showPage(page+1);
    modal.addEventListener('keydown',event => { if (event.key === 'Escape') event.stopPropagation(); });
    search.oninput = render;
    apply.onclick = () => {
      if (!chosen) return;
      modal.close(); applyLayoutTemplate(chosen,page);
    };
  }
  function renderLayoutPhotos() {
    const selected = currentItem();
    const replace = selected?.type === 'photo' && !selected.locked;
    $('layout-photo-title').textContent = replace ? '替换照片' : '照片素材';
    $('layout-photo-prompt').hidden = app.state.jobs.length > 0;
    $('layout-photos').replaceChildren(...app.state.jobs.map(job => mediaTile(job.file.name, job.thumbUrl, () => {
      if (!replace) { appendLayoutItem(makeLayoutPhoto(job)); return; }
      replaceLayoutPhoto(selected,job);
    })));
    renderLayoutPhotoPicker(selected);
  }
  function replaceLayoutPhoto(item, job) {
    if (item?.type !== 'photo' || item !== currentItem() || item.locked || job?.status === 'error') return;
    if ((item.jobId || '') === (job?.id || '')) return;
    rememberLayout(); item.jobId = job?.id || '';
    if (job && app.activeJob()?.id !== job.id) app.selectJob(job.id);
    finishLayoutEdit();
  }
  function chooseLayoutPhoto(item, job) {
    const picker = $('layout-photo-picker');
    picker.open = false;
    replaceLayoutPhoto(item,job);
    picker.querySelector('summary').focus({preventScroll:true});
  }
  function renderLayoutPhotoPicker(item) {
    const picker = $('layout-photo-picker'), summary = picker.querySelector('summary');
    picker.hidden = item?.type !== 'photo';
    if (picker.hidden || picker.dataset.itemId !== item.id || item.locked) picker.open = false;
    if (picker.hidden) return;
    picker.dataset.itemId = item.id;
    summary.setAttribute('aria-disabled',String(Boolean(item.locked)));
    const job = layoutJob(item.jobId), thumb = $('layout-current-photo');
    $('layout-current-photo-name').textContent = job?.file.name || '空照片位';
    thumb.hidden = !job?.thumbUrl;
    if (job?.thumbUrl && thumb.getAttribute('src') !== job.thumbUrl) thumb.src = job.thumbUrl;
    if (!picker.open) return;
    const choices = $('layout-photo-choices');
    $('layout-photo-clear').hidden = !job;
    const tiles = app.state.jobs.map(option => {
      const tile = mediaTile(option.file.name,option.thumbUrl,() => chooseLayoutPhoto(item,option));
      tile.setAttribute('aria-pressed',String(option.id === job?.id));
      tile.disabled = option.status === 'error';
      if (tile.disabled) tile.title = `${option.file.name} · 无法读取`;
      return tile;
    });
    if (!tiles.length) {
      const empty = document.createElement('p');
      empty.textContent = '导入照片后可在这里选择。';
      tiles.push(empty);
    }
    choices.replaceChildren(...tiles);
  }
  function openLayoutPhotoPicker() {
    const item = currentItem();
    if (item?.type !== 'photo' || item.locked) return;
    app.editorUI.inspectLayout();
    const picker = $('layout-photo-picker');
    picker.open = true;
    picker.querySelector('summary').focus({preventScroll:true});
    picker.scrollIntoView({block:'nearest'});
  }
  function mediaTile(label, src, action) {
    const button = layoutButton('', 'layout-media-tile', action);
    if (src) {
      const preview = document.createElement('img'); preview.src = src; preview.loading = 'lazy'; preview.alt = '';
      button.append(preview);
    }
    const caption = document.createElement('span'); caption.textContent = label;
    button.append(caption); button.title = label;
    return button;
  }
  function renderLayoutStickers() {
    const query = $('layout-sticker-search').value.toLowerCase().trim();
    const list = layoutStickers();
    const matching = query ? list.filter(sticker => `${sticker.name} ${sticker.tags || ''}`.toLowerCase().includes(query))
      : ['leica-m6','135-portra400','travel-compass','shape-sparkle','shape-arrow','shape-heart']
        .map(stickerAsset).filter(Boolean);
    const results = $('layout-stickers');
    results.replaceChildren(...matching.slice(0, 24).map(sticker => mediaTile(sticker.name, sticker.src, () => addLayoutSticker(sticker))));
    if (!matching.length) results.textContent = '没有匹配的贴图。';
  }
  function renderLayoutLibrary() {
    renderLayoutTemplates(); renderLayoutPhotos(); renderLayoutStickers();
  }

  function commitLayoutProperty(item, key, value) {
    if (item[key] === value) return;
    rememberLayout();
    item[key] = value;
    persist();
    renderCarousel();
  }

  function layoutTextStyleControls(item) {
    const controls = document.createElement('div');
    controls.className = 'layout-wide-field layout-text-tools';
    controls.innerHTML = `<div class="layout-icon-group" role="group" aria-label="文字对齐">
      ${layoutIcon('', '左对齐', 'align-left', 'data-align="left"')}
      ${layoutIcon('', '居中对齐', 'align-center', 'data-align="center"')}
      ${layoutIcon('', '右对齐', 'align-right', 'data-align="right"')}
      </div><div class="layout-icon-group" role="group" aria-label="文字字形">
      ${layoutIcon('', '加粗', 'bold', 'data-style="bold"')}
      ${layoutIcon('', '斜体', 'italic', 'data-style="italic"')}
      </div><label class="layout-text-color" title="文字颜色">
        <input type="color" aria-label="元素文字颜色">
      </label>`;
    const buttons = controls.querySelectorAll('button');
    function sync() {
      for (const button of buttons) {
        const { align, style } = button.dataset;
        const pressed = align ? align === (item.align || 'left') : Boolean(item[style]);
        button.setAttribute('aria-pressed', String(pressed));
      }
    }
    for (const button of buttons) {
      button.disabled = Boolean(item.locked);
      button.onclick = () => {
        const { align, style } = button.dataset;
        if (align && button.getAttribute('aria-pressed') === 'true') return;
        if (align) commitLayoutProperty(item, 'align', align);
        else commitLayoutProperty(item, style, !item[style]);
        sync();
      };
    }
    const color = controls.querySelector('input');
    color.value = item.color || '#222222';
    color.disabled = Boolean(item.locked);
    color.onchange = () => commitLayoutProperty(item, 'color', color.value);
    sync();
    return controls;
  }

  function layoutRadiusLimit(item) {
    return Math.min(2000, Math.floor(Math.min(item.w, item.h) / 2));
  }

  function syncLayoutRange(input) {
    const value = input.value + input.dataset.unit;
    input.nextElementSibling.value = value;
    input.setAttribute('aria-valuetext', value);
  }

  function layoutRangeControl(item, { key, label, max, defaultValue, unit }) {
    const row = document.createElement('label');
    row.className = 'layout-wide-field layout-range-row';
    const caption = document.createElement('span');
    caption.textContent = label;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = max;
    input.value = item[key] ?? defaultValue;
    input.dataset.layoutRange = key;
    input.dataset.unit = unit;
    input.disabled = Boolean(item.locked);
    input.setAttribute('aria-label', `元素${label}`);
    const output = document.createElement('output');
    output.setAttribute('aria-hidden', 'true');
    row.append(caption, input, output);
    syncLayoutRange(input);

    let changing = false;
    function update() {
      const value = input.valueAsNumber;
      if ((item[key] ?? defaultValue) === value) return;
      if (!changing) { rememberLayout(); changing = true; }
      item[key] = value;
      syncLayoutRange(input);
      renderCarousel();
    }
    function finish() {
      if (!changing) return;
      changing = false;
      persist();
    }
    input.oninput = update;
    input.onchange = () => { update(); finish(); };
    input.onblur = finish;
    return row;
  }

  function layoutTransformControls(item) {
    const controls = document.createElement('div');
    controls.className = 'layout-wide-field layout-transform-controls';
    controls.setAttribute('role','group'); controls.setAttribute('aria-label','元素旋转与翻转');
    controls.innerHTML = `<div class="layout-transform-buttons">
      ${layoutIcon('', '左转 90°', 'rotate-left','data-angle="-90"')}
      ${layoutIcon('', '右转 90°', 'rotate-right','data-angle="90"')}
      ${['photo','sticker'].includes(item.type) ? layoutIcon('', '水平翻转', 'flip-horizontal','data-flip="flipX" aria-pressed="false"') : ''}
      ${['photo','sticker'].includes(item.type) ? layoutIcon('', '垂直翻转', 'flip-vertical','data-flip="flipY" aria-pressed="false"') : ''}
      </div><label class="layout-angle-field" title="精确旋转角度">
        <input type="number" aria-label="元素旋转角度" min="-360" max="360" step="1"><span aria-hidden="true">°</span>
      </label>`;
    const angle = controls.querySelector('input');
    const flips = [...controls.querySelectorAll('[data-flip]')];
    function sync() {
      angle.value = item.rotation ?? 0;
      for (const button of flips) button.setAttribute('aria-pressed',String(Boolean(item[button.dataset.flip])));
    }
    function set(key,value) {
      if (value !== (item[key] ?? 0)) commitLayoutProperty(item, key, value);
      sync();
    }
    for (const button of controls.querySelectorAll('button')) {
      button.disabled = Boolean(item.locked);
      button.onclick = () => {
        const { angle:step, flip } = button.dataset;
        if (flip) set(flip,!item[flip]);
        else set('rotation',((item.rotation || 0) + Number(step)) % 360);
      };
    }
    angle.disabled = Boolean(item.locked);
    angle.onchange = () => {
      if (angle.value === '') sync();
      else set('rotation',clamp(angle.value,-360,360));
    };
    sync();
    return controls;
  }

  function renderInspector() {
    const item = currentItem(), inspector = $('carousel-inspector');
    $('layout-canvas-fields').hidden = Boolean(item);
    $('layout-item-fields').hidden = !item;
    const propertyTitle = item ? `${layoutTypes[item.type]}属性` : '画布属性';
    $('layout-property-name').textContent = propertyTitle;
    if (app.state.layoutEditing) {
      app.editorUI.setLayoutTitle(propertyTitle);
      app.syncTerrain(currentMap());
    }
    const photo = item?.type === 'photo';
    $('layout-photo-tools').hidden = !photo;
    for (const button of $('layout-photo-tools').querySelectorAll('[data-layout-photo-tool]')) button.disabled = !photo || !layoutJob(item.jobId) || Boolean(item.locked);
    $('layout-replace-photo').disabled = !!item?.locked;
    if (app.state.layoutEditing) $('btn-adjust-crop').hidden = !framePresetTarget();
    $('layout-canvas-properties').hidden = !item;
    $('carousel-remove').disabled = Boolean(item?.locked);
    const layerIndex = carousel.items.indexOf(item);
    $('carousel-back').disabled = layerIndex < 1;
    $('carousel-front').disabled = layerIndex < 0 || layerIndex === carousel.items.length - 1;
    renderLayoutPhotos();
    inspector.replaceChildren();
    if (!item) return;
    if (item.terrain) {
      const button = layoutButton('编辑地图','btn layout-wide-field',app.editorUI.showStickerLibrary);
      button.disabled = Boolean(item.locked);
      inspector.append(button);
    }

    const numberField = (key, label, min, max, step = 1, defaultValue = 0) => ({ key, label, type:'number', min, max, step, defaultValue });
    const rangeField = (key, label, defaultValue, max = 100, unit = '%') => ({ key, label, type:'range', max, defaultValue, unit });
    const radiusField = rangeField('radius','圆角',0,layoutRadiusLimit(item),' px');
    const fields = [];
    if (item.type === 'text') {
      inspector.append(layoutTextStyleControls(item));
      fields.push({ key:'text', label:'文字', type:'textarea', value:layoutText(item) },
        { key:'font', label:'字体', type:'font', defaultValue:'system-ui' },
        numberField('size','字号',1,3600,1,64), numberField('lineHeight','行高',.7,4,.05,1.3));
    } else if (item.type === 'photo') {
      fields.push(
        { key:'source', label:'照片样式', options:[['original','原始照片'],['framed','使用加框效果']], defaultValue:'framed' },
        { key:'fit', label:'适配', options:[['cover','裁切填满'],['contain','完整显示']], defaultValue:'cover' },
        rangeField('offsetX','构图横向',50), rangeField('offsetY','构图纵向',50),
        radiusField);
    } else if (item.type === 'shape') {
      fields.push({ key:'color', label:'填充', type:'color', defaultValue:'#b8ab94' },radiusField);
    }
    fields.push(rangeField('opacity','不透明度',100),
      numberField('x','横坐标',-50000,50000), numberField('y','纵坐标',-50000,50000),
      numberField('w','宽',1,50000), numberField('h','高',1,50000),
      { key:'locked', label:'锁定图层', type:'checkbox' });

    for (const field of fields) {
      const {key, label, type, options, defaultValue} = field;
      if (type === 'range') {
        inspector.append(layoutRangeControl(item, field));
        continue;
      }
      if (key === 'x') {
        const heading = document.createElement('h4');
        heading.className = 'layout-wide-field layout-field-heading';
        heading.textContent = '位置与尺寸';
        inspector.append(layoutTransformControls(item),heading);
      }
      const wrap = document.createElement('label'); wrap.textContent = label;
      const input = document.createElement(type === 'textarea' ? 'textarea' : options || type === 'font' ? 'select' : 'input');
      if (['text','font'].includes(key)) wrap.classList.add('layout-wide-field');
      if (options) input.replaceChildren(...options.map(([value,caption]) => new Option(caption,value)));
      else if (type === 'font') FontLibrary.populate(input, item.font || defaultValue, { preview:false });
      else if (type === 'textarea') { input.maxLength = 2000; input.rows = 3; }
      else {
        input.type = type;
        if (type === 'number') { input.min = field.min; input.max = field.max; input.step = field.step; }
      }
      if (type === 'checkbox') input.checked = Boolean(item[key]);
      else input.value = field.value ?? item[key] ?? defaultValue ?? '';
      input.setAttribute('aria-label',`元素${label}`);
      input.disabled = Boolean(item.locked && key !== 'locked');
      let editingText = false;
      if (key === 'text') input.oninput = () => {
        if (!editingText) { rememberLayout(); editingText = true; }
        delete item.metadataSlot; item.text = input.value; persist(); renderLayoutLayers(); renderCarousel();
      };
      input.onchange = () => {
        if (key === 'text') {
          editingText = false;
          $('carousel-items').selectedOptions[0].textContent = `${carousel.items.indexOf(item) + 1}. ${layoutItemName(item)}`;
          return;
        }
        if (type === 'number' && input.value === '') { input.value = item[key] ?? defaultValue; return; }
        const value = type === 'number' ? clamp(input.value,field.min,field.max) : type === 'checkbox' ? input.checked : input.value;
        commitLayoutProperty(item, key, value);
        if (key === 'locked') renderItemOptions();
        else if (key === 'w' || key === 'h') {
          input.value = value;
          const radius = inspector.querySelector('[data-layout-range="radius"]');
          if (radius) {
            radius.max = layoutRadiusLimit(item);
            radius.value = item.radius ?? 0;
            syncLayoutRange(radius);
          }
        }
        else if (type === 'number') input.value = value;
      };
      wrap.append(input); inspector.append(wrap);
    }
    decorateFields(inspector);
  }
  function finishLayoutEdit() {
    persist(); syncCarousel(); renderLayoutTemplates(); renderCarousel();
  }
  function templateComposition(template) {
    let photoIndex = 0;
    return {
      name:template.name, templateId:template.id, pages:template.pages, width:template.width, height:template.height, color:template.color,
      items:template.items.map(item => {
        const layer = { ...item, id:id(), rotation: item.rotation || 0 };
        if (item.type === 'photo') {
          layer.slot = photoIndex;
          layer.jobId = app.state.jobs[photoIndex]?.id || '';
          photoIndex++;
        } else if (item.type === 'collage') {
          layer.page = CollageEngine.copy(item.page);
          for (const cell of layer.page.cells) {
            cell.jobId = app.state.jobs[photoIndex++]?.id || '';
            cell.file = null;
          }
        }
        return layer;
      }),
    };
  }
  function applyLayoutTemplate(template, page = 0) {
    rememberLayout();
    carousel = templateComposition(template);
    selectedItem = null;
    activateLayout();
    app.editorUI.inspectLayout({mobile:false});
    goToLayoutPage(page); finishLayoutEdit();
    status(`已应用「${template.name}」${carousel.items.some(item => item.type === 'photo' && !item.jobId) ? ' · 点空图位可替换照片' : ''}`);
  }
  function appendLayoutItem(item) {
    activateLayout();
    if (carousel.items.length >= 200) { status('画布已达到 200 个图层。'); return; }
    rememberLayout();
    item = { rotation:0, ...item, id:id() };
    carousel.items.push(item); selectedItem = item.id;
    finishLayoutEdit(); app.editorUI.inspectLayout();
    $('tab-layout').scrollTop = 0;
  }
  const photoCache = new Map();
  async function layoutPhoto(job, item, edge, cache) {
    const key = `${job.id}:${item.source || 'framed'}:${edge}:${Boolean(item.separateStickers)}`;
    const load = async () => item.source === 'original'
      ? ImageDecoder.downsample(await ImageDecoder.load(job.file),edge)
      : image(item.separateStickers ? { ...job, stickers:[] } : job,edge);
    if (!cache) return load();
    if (!photoCache.has(key)) {
      if (photoCache.size >= 24) photoCache.delete(photoCache.keys().next().value);
      photoCache.set(key, load().catch(error => { photoCache.delete(key); throw error; }));
    }
    return photoCache.get(key);
  }
  function clearCarouselCache() { photoCache.clear(); }
  function layoutRect(ctx, item) {
    const radius = Math.min(item.radius || 0, item.w / 2, item.h / 2);
    ctx.beginPath();
    if (radius && ctx.roundRect) ctx.roundRect(-item.w/2,-item.h/2,item.w,item.h,radius);
    else ctx.rect(-item.w/2,-item.h/2,item.w,item.h);
  }
  function paintLayoutText(ctx, item, composition) {
    const size = item.size || 64, lineHeight = size * (item.lineHeight || 1.3);
    ctx.font = `${item.italic ? 'italic ' : ''}${item.bold ? '700 ' : ''}${size}px ${FontLibrary.cssFamily(item.font || 'system-ui')}`;
    ctx.fillStyle = item.color || '#222222';
    ctx.textBaseline = 'top'; ctx.textAlign = item.align || 'left';
    const x = item.align === 'center' ? 0 : item.align === 'right' ? item.w / 2 : -item.w / 2;
    const lines = [];
    for (const paragraph of layoutText(item, composition).split('\n')) {
      let line = '';
      for (const token of paragraph.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|\s+/gu) || []) {
        if (line && ctx.measureText(line + token).width > item.w) { lines.push(line.trimEnd()); line = ''; }
        line += line ? token : token.trimStart();
      }
      lines.push(line);
    }
    lines.forEach((line, index) => ctx.fillText(line, x, -item.h / 2 + index * lineHeight, item.w));
  }
  function paintPhotoSlot(ctx, item, scale, failed = false) {
    ctx.fillStyle = '#dedbd3'; ctx.fillRect(-item.w/2,-item.h/2,item.w,item.h);
    ctx.strokeStyle = '#a6a091'; ctx.lineWidth = 1/scale; ctx.setLineDash([5/scale,4/scale]);
    ctx.strokeRect(-item.w/2,-item.h/2,item.w,item.h); ctx.setLineDash([]);
    if (item.w * scale < 55 || item.h * scale < 25) return;
    ctx.fillStyle = '#3b3a33'; ctx.font = `${12/scale}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(failed ? '照片读取失败' : '点击替换照片',0,0,item.w * .85);
  }
  function layoutTransform(ctx, item) {
    ctx.translate(item.x + item.w / 2,item.y + item.h / 2);
    ctx.rotate((item.rotation || 0) * Math.PI / 180);
  }
  function layoutExtent(item) {
    return CanvasRenderer.rotatedExtent(item.x + item.w/2,item.y + item.h/2,item.w,item.h,item.rotation);
  }
  const decodedThumbnails = new WeakMap();
  async function thumbnailPhoto(job) {
    const previous = decodedThumbnails.get(job);
    if (previous?.src === job.thumbUrl) return previous.image;
    const image = new Image();
    image.src = job.thumbUrl;
    const decoded = image.decode().then(() => image);
    decodedThumbnails.set(job,{src:job.thumbUrl,image:decoded});
    return decoded;
  }
  async function paintCarousel(target, scale, guides, pageIndex = null, catalog = null) {
    const composition = catalog?.composition || carousel;
    const isPreview = pageIndex === null, pageWidth = composition.width, height = composition.height;
    const offset = isPreview ? 0 : pageIndex * pageWidth;
    const width = isPreview ? composition.pages * pageWidth : pageWidth;
    target.lang = document.documentElement.lang;
    target.width = Math.max(1,Math.round(width*scale)); target.height = Math.max(1,Math.round(height*scale));
    const ctx = target.getContext('2d');
    ctx.scale(target.width / width, target.height / height);
    ctx.fillStyle = composition.color; ctx.fillRect(0,0,width,height); ctx.translate(-offset,0);
    const issues = {failed:false,empty:0};
    for (const item of composition.items) {
      if (!catalog) checkCancel();
      if (!isPreview) {
        const bounds = layoutExtent(item);
        if (bounds.x[2] <= offset || bounds.x[0] >= offset + width || bounds.y[2] <= 0 || bounds.y[0] >= height) continue;
      }
      ctx.save(); layoutTransform(ctx,item);
      ctx.globalAlpha = (item.opacity ?? 100) / 100;
      if (item.type !== 'sticker') { layoutRect(ctx,item); ctx.clip(); }
      try {
        if (item.type === 'photo') {
          const job = layoutJob(item.jobId);
          if (!job) {
            issues.empty++;
            if (isPreview || catalog) paintPhotoSlot(ctx,item,scale);
            continue;
          }
          const edge = isPreview ? 1100 : Math.min(6000,Math.ceil(Math.max(item.w,item.h)*scale));
          const useThumb = catalog?.thumbnail && item.source === 'original' && job.thumbUrl;
          const cached = isPreview || (catalog && item.source === 'original');
          const source = useThumb ? await thumbnailPhoto(job) : await layoutPhoto(job,item,edge,cached);
          ctx.scale(item.flipX ? -1 : 1,item.flipY ? -1 : 1);
          drawFit(ctx,source,-item.w/2,-item.h/2,item.w,item.h,item.fit || 'cover',{ x:(item.offsetX ?? 50)/100, y:(item.offsetY ?? 50)/100 });
          if (!cached && !useThumb) source.width = source.height = 0;
        } else if (item.type === 'collage') {
          const p = item.page, cells = p.cells.map(c => ({ ...c,file:c.file || layoutJob(c.jobId)?.file || null }));
          const source = await CollageRenderer.render(p.layout,cells,{ titleTemplate:p.title,subtitleTemplate:p.subtitle },isPreview ? 800 : Math.min(6000,Math.ceil(Math.max(item.w,item.h)*scale)),p.style);
          drawFit(ctx,source,-item.w/2,-item.h/2,item.w,item.h,'contain'); source.width = source.height = 0;
        } else if (item.type === 'sticker') {
          const src = item.src || stickerAsset(item.stickerId)?.src;
          if (!src && !item.terrain) throw new Error(`无法加载贴图「${layoutItemName(item)}」`);
          const style = item.stickerStyle || { shadowEnabled:false };
          ctx.scale(item.flipX ? -1 : 1,item.flipY ? -1 : 1);
          await CanvasRenderer.paintSticker(ctx, { src, terrain:item.terrain, ...style }, item.w, item.h, scale, !item.stickerStyle);
        } else if (item.type === 'shape') {
          ctx.fillStyle = item.color; ctx.fillRect(-item.w/2,-item.h/2,item.w,item.h);
        } else paintLayoutText(ctx,item,composition);
      } catch (error) {
        if ((!isPreview && !catalog) || error.name === 'AbortError') throw error;
        issues.failed = true; paintPhotoSlot(ctx,item,scale,true);
      } finally { ctx.restore(); }
    }
    if (!isPreview) return issues;
    if (issues.failed) status('有素材读取失败。请替换该图位或删除失败的图层。');
    const screenScale = layoutPageWidth / pageWidth || scale;
    ctx.lineWidth = 1 / screenScale;
    if (!carousel.items.length) {
      ctx.fillStyle = textColor(carousel.color); ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
      ctx.font = `${14 / screenScale}px system-ui`;
      ctx.fillText('选择模板，或添加照片和文字',pageWidth/2,height/2,pageWidth*.85);
    }
    if (guides) {
      ctx.strokeStyle = '#638978'; ctx.setLineDash([5/screenScale,5/screenScale]);
      for (let i = 0; i < carousel.pages; i++) {
        ctx.strokeRect(i * pageWidth,0,pageWidth,height);
        ctx.strokeRect(i * pageWidth + pageWidth*.05,height*.05,pageWidth*.9,height*.9);
      }
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = '#2e906e';
    for (const [axis,position] of Object.entries(layoutGuides)) {
      ctx.beginPath(); ctx.moveTo(axis === 'x' ? position : 0, axis === 'y' ? position : 0);
      ctx.lineTo(axis === 'x' ? position : width, axis === 'y' ? position : height); ctx.stroke();
    }
    const item = currentItem();
    if (!item) return;
    ctx.save(); layoutTransform(ctx,item); ctx.strokeStyle = '#258163'; ctx.lineWidth = 2 / screenScale;
    ctx.strokeRect(-item.w/2,-item.h/2,item.w,item.h);
    if (!item.locked) {
      ctx.fillStyle = '#ffffff';
      for (const [sx,sy] of layoutHandles(item)) {
        const side = (sx && sy ? 8 : 6) / screenScale;
        const x = sx*item.w/2, y = sy*item.h/2;
        ctx.fillRect(x-side/2,y-side/2,side,side); ctx.strokeRect(x-side/2,y-side/2,side,side);
      }
    }
    ctx.restore();
  }
  let carouselRendering = false, carouselQueued = false;
  function showingLayoutCanvas() { return app.state.layoutEditing && !app.state.borderResizeMode; }

  async function renderCarousel() {
    const target = $('canvas-preview'), stage = target?.parentElement;
    if (!showingLayoutCanvas() || !stage?.clientWidth || !stage.clientHeight) return;
    const padding = stage.clientWidth < 450 ? 20 : 48;
    const fit = Math.min(1.25,(stage.clientWidth - padding) / carousel.width,(stage.clientHeight - padding) / carousel.height);
    const size = Math.max(.04,fit * (app.state.zoom === 'fit' ? 1 : app.state.zoom));
    const nextWidth = size * carousel.width;
    const pageChangedSize = Math.abs(nextWidth - layoutPageWidth) > .1;
    target.style.transform = '';
    target.style.maxWidth = 'none'; target.style.maxHeight = 'none';
    target.style.height = `${size * carousel.height}px`;
    target.style.width = `${nextWidth * carousel.pages}px`;
    stage.style.setProperty('--layout-page-gutter',`${Math.max(padding/2,(stage.clientWidth-nextWidth)/2)}px`);
    layoutPageWidth = nextWidth;
    if (pageChangedSize) goToLayoutPage(layoutPage);
    if (carouselRendering) { carouselQueued = true; ++previewVersion; return; }
    carouselRendering = true;
    const version = ++previewVersion, out = canvas(1,1);
    target.setAttribute('aria-busy','true');
    try {
      const resolution = Math.min(size * Math.min(devicePixelRatio,2), 1100/carousel.height, 6500/(carousel.pages*carousel.width));
      await paintCarousel(out,resolution,$('carousel-guides').checked);
      if (version === previewVersion && showingLayoutCanvas()) {
        showCanvas(target,out);
        app.editorUI.syncPan();
      }
    } catch (error) { if (error.name !== 'AbortError') status(`预览失败：${error.message}`); }
    finally {
      out.width = out.height = 0; carouselRendering = false;
      if (showingLayoutCanvas()) target.setAttribute('aria-busy','false');
      if (carouselQueued) { carouselQueued = false; renderCarousel(); }
    }
  }
  function makeLayoutPhoto(job, x = layoutPage * carousel.width + carousel.width * .1, y = carousel.height * .13) {
    return { id:id(),type:'photo',jobId:job.id,x,y,w:carousel.width*.8,h:carousel.height*.7,rotation:0,fit:'cover' };
  }

  function snapLayoutItem(item, tolerance) {
    const extent = layoutExtent(item);
    const targets = { x:[], y:[0, carousel.height*.05, carousel.height/2, carousel.height*.95, carousel.height] };
    const first = clamp(Math.floor(extent.x[0] / carousel.width),0,carousel.pages-1);
    const last = clamp(Math.floor(extent.x[2] / carousel.width),first,carousel.pages-1);
    for (let page = first; page <= last; page++) {
      targets.x.push(...[0,.05,.5,.95,1].map(value => (page + value) * carousel.width));
    }
    for (const other of carousel.items) {
      if (other.id === item.id || other.opacity === 0) continue;
      const candidate = layoutExtent(other);
      if (candidate.x[0] > (last+1)*carousel.width || candidate.x[2] < first*carousel.width) continue;
      targets.x.push(...candidate.x); targets.y.push(...candidate.y);
    }
    for (const axis of ['x','y']) {
      let best = tolerance;
      for (const line of targets[axis]) for (const point of extent[axis]) {
        const delta = line - point;
        if (Math.abs(delta) >= Math.abs(best)) continue;
        best = delta; layoutGuides[axis] = line;
      }
      if (axis in layoutGuides) item[axis] += best;
    }
  }
  function localLayoutPoint(item, point) {
    const dx = point.x - item.x - item.w / 2, dy = point.y - item.y - item.h / 2, angle = (item.rotation || 0) * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    return { x:dx*cos + dy*sin, y:-dx*sin + dy*cos, cos, sin };
  }
  function hitsPhotoBorder(item, point) {
    if (item?.type !== 'photo' || item.locked || item.source === 'original') return false;
    const job = layoutJob(item.jobId);
    if (!job?.sourceWidth || !job.sourceHeight) return false;
    const frame = CanvasRenderer.calculateLayout(job.sourceWidth,job.sourceHeight,app.merged(job),job,0);
    const scale = (item.fit === 'contain' ? Math.min : Math.max)(item.w/frame.canvasW,item.h/frame.canvasH);
    const local = localLayoutPoint(item,point);
    const x = (local.x * (item.flipX ? -1 : 1) + item.w/2 - (item.w-frame.canvasW*scale)*(item.offsetX ?? 50)/100)/scale;
    const y = (local.y * (item.flipY ? -1 : 1) + item.h/2 - (item.h-frame.canvasH*scale)*(item.offsetY ?? 50)/100)/scale;
    if (x < 0 || y < 0 || x > frame.canvasW || y > frame.canvasH) return false;
    return x < frame.bLeft || y < frame.bTop || x > frame.bLeft + frame.photoW || y > frame.bTop + frame.photoH;
  }
  const layoutCorners = [[-1,-1],[1,-1],[-1,1],[1,1]];
  const layoutEdges = [[-1,0],[1,0],[0,-1],[0,1]];
  function layoutHandles(item) {
    return item.type === 'text' ? layoutCorners : [...layoutCorners,...layoutEdges];
  }
  function hitLayoutHandle(item, point, tolerance) {
    if (!item || item.locked) return null;
    const local = localLayoutPoint(item,point);
    let nearest = null, distance = tolerance;
    for (const handle of layoutHandles(item)) {
      const delta = Math.hypot(local.x-handle[0]*item.w/2,local.y-handle[1]*item.h/2);
      if (delta >= distance) continue;
      nearest = handle; distance = delta;
    }
    return nearest;
  }
  function hitLayoutItem(point) {
    return carousel.items.findLast(item => {
      const local = localLayoutPoint(item,point);
      return Math.abs(local.x) <= item.w/2 && Math.abs(local.y) <= item.h/2;
    });
  }
  function resizeCursor(item, [x,y]) {
    const angle = Math.atan2(y,x) * 180 / Math.PI + (item.rotation || 0);
    const direction = ((Math.round(angle/45) % 4) + 4) % 4;
    return ['ew-resize','nwse-resize','ns-resize','nesw-resize'][direction];
  }
  function resizeLayoutItem(item, original, point, handle, shift) {
    const p = localLayoutPoint(original,point);
    const [sx,sy] = handle, oppositeX = -sx * original.w/2, oppositeY = -sy * original.h/2;
    let w = sx ? Math.max(12,(p.x-oppositeX)*sx) : original.w;
    let h = sy ? Math.max(12,(p.y-oppositeY)*sy) : original.h;
    if (shift) {
      const scale = sx && sy ? Math.max(w/original.w,h/original.h) : sx ? w/original.w : h/original.h;
      w = original.w * scale; h = original.h * scale;
    }
    const dx = (w - original.w) / 2 * sx, dy = (h - original.h) / 2 * sy;
    item.x = Math.round(original.x + original.w / 2 + dx*p.cos - dy*p.sin - w/2);
    item.y = Math.round(original.y + original.h / 2 + dx*p.sin + dy*p.cos - h/2);
    item.w = Math.round(clamp(w,12,50000)); item.h = Math.round(clamp(h,12,50000));
    if (item.type === 'text') item.size = Math.round(clamp((original.size || 64) * h/original.h,1,3600));
  }
  function setupCarouselPointer() {
    const target = $('canvas-preview'), scroll = target.parentElement;
    let drag;
    const point = event => {
      const rect = target.getBoundingClientRect();
      return { x:(event.clientX-rect.left)*carousel.pages*carousel.width/rect.width, y:(event.clientY-rect.top)*carousel.height/rect.height };
    };
    function updateCursor(event) {
      if (!showingLayoutCanvas() || !layoutPageWidth || event.pointerType === 'touch') return;
      if ($('carousel-pan').checked) {
        target.style.setProperty('--layout-pointer','grab');
        return;
      }
      const current = currentItem(), p = point(event);
      const handle = drag ? drag.handle : hitLayoutHandle(current,p,12*carousel.width/layoutPageWidth);
      const item = drag ? drag.item : handle ? current : hitLayoutItem(p);
      const cursor = handle ? resizeCursor(item,handle) : !item ? 'default' : item.locked ? 'pointer' : drag?.moved ? 'grabbing' : 'move';
      target.style.setProperty('--layout-pointer',cursor);
    }
    target.onpointerdown = event => {
      if (!showingLayoutCanvas() || busy || !event.isPrimary || event.button !== 0 || !layoutPageWidth) return;
      if ($('carousel-pan').checked) return;
      const p = point(event), current = currentItem();
      const units = carousel.width / layoutPageWidth;
      const handle = hitLayoutHandle(current,p,12*units);
      const item = handle ? current : hitLayoutItem(p);
      selectLayoutItem(item);
      drag = { item, p, original:item && {...item}, handle, units, pointer:event.pointerId, moved:false };
      updateCursor(event);
      if (!item || item.locked) return;
      target.focus({preventScroll:true}); target.setPointerCapture(event.pointerId);
    };
    target.onpointermove = event => {
      updateCursor(event);
      if (!drag?.item || drag.pointer !== event.pointerId || !showingLayoutCanvas() || drag.item.locked || $('carousel-pan').checked) return;
      const p = point(event), {original,item,handle,units} = drag;
      const dx = p.x - drag.p.x, dy = p.y - drag.p.y;
      if (!drag.moved && Math.hypot(dx,dy) < 3*units) return;
      if (!drag.moved) { rememberLayout(); drag.moved = true; updateCursor(event); }
      layoutGuides = {};
      if (handle) resizeLayoutItem(item,original,p,handle,event.shiftKey || item.type === 'text');
      else {
        item.x = clamp(Math.round(original.x + dx),-50000,50000); item.y = clamp(Math.round(original.y + dy),-50000,50000);
        if ($('carousel-snap').checked && !event.altKey) snapLayoutItem(item,7*units);
        item.x = Math.round(item.x); item.y = Math.round(item.y);
      }
      renderCarousel();
    };
    const finish = event => {
      if (!drag || drag.pointer !== event.pointerId) return;
      const {item, original, moved, handle} = drag;
      drag = null; layoutGuides = {};
      if (!showingLayoutCanvas()) return;
      updateCursor(event);
      if (event.type === 'pointerup') {
        const emptyPhoto = !moved && item?.type === 'photo' && !item.jobId;
        if (!moved && !handle && hitsPhotoBorder(item,point(event))) { app.editorUI.openPhotoTools('border'); return; }
        app.editorUI.inspectLayout({ mobile:!emptyPhoto });
        if (emptyPhoto) openLayoutPhotoPicker();
      } else if (moved && item) Object.assign(item,original);
      if (moved) { persist(); renderInspector(); }
      renderCarousel();
    };
    target.onpointerup = finish; target.onpointercancel = finish; target.onlostpointercapture = finish;
    target.onpointerleave = () => { if (!drag?.moved) target.style.removeProperty('--layout-pointer'); };
    target.ondblclick = () => {
      if (!showingLayoutCanvas() || busy) return;
      const item = currentItem();
      if (item?.type === 'photo') {
        openLayoutPhotoPicker();
      } else if (item?.type === 'text' && !item.locked) {
        $('carousel-inspector').querySelector('textarea')?.focus({ preventScroll:true });
      }
    };
    target.onkeydown = event => {
      if (!showingLayoutCanvas() || busy) return;
      const item = currentItem();
      const movement = { ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1] };
      if (!item || item.locked || !movement[event.key]) return;
      event.preventDefault(); rememberLayout();
      const [dx,dy] = movement[event.key], step = event.shiftKey ? 10 : 1;
      item.x = clamp(item.x + dx*step,-50000,50000); item.y = clamp(item.y + dy*step,-50000,50000);
      persist(); renderInspector(); renderCarousel();
    };
    scroll.addEventListener('scroll', () => {
      if (!showingLayoutCanvas()) return;
      const range = scroll.scrollWidth - scroll.clientWidth;
      if (!layoutPageWidth || range < 1) return;
      if (requestedLayoutScroll === scroll.scrollLeft) { requestedLayoutScroll = null; return; }
      requestedLayoutScroll = null;
      if (scroll.scrollLeft < 1) layoutPage = 0;
      else if (range - scroll.scrollLeft < 1) layoutPage = carousel.pages - 1;
      else layoutPage = clamp(Math.round(scroll.scrollLeft/layoutPageWidth),0,carousel.pages-1);
      syncLayoutPages();
    });
    scroll.addEventListener('wheel', event => {
      if (!showingLayoutCanvas() || event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroll.clientWidth : 1);
      const next = clamp(scroll.scrollLeft + delta,0,scroll.scrollWidth - scroll.clientWidth);
      if (Math.abs(next - scroll.scrollLeft) < 1) return;
      event.preventDefault(); scroll.scrollLeft = next;
    },{passive:false});
    new ResizeObserver(renderCarousel).observe(scroll);

    $('carousel-pan').onchange = () => {
      if (!app.state.layoutEditing) return;
      const pan = $('carousel-pan').checked;
      target.style.touchAction = pan ? 'pan-x pan-y' : 'none';
      if (pan) target.style.setProperty('--layout-pointer','grab');
      else target.style.removeProperty('--layout-pointer');
      app.editorUI.syncPan();
    };
  }
  function setupLayoutPresets() {
    const saved = read('pf_layout_templates',[]);
    userLayoutTemplates = Array.isArray(saved) ? saved : [];
    const form = $('layout-save-form'), name = $('layout-save-name');
    $('layout-save-preset').onclick = () => {
      if (!carousel.items.length) { status('画布没有内容，请先添加元素或应用模板。'); return; }
      form.hidden = false;
      name.value = carousel.name ? `${carousel.name} 自订`.slice(0,40) : '';
      name.focus();
    };
    $('layout-save-dismiss').onclick = () => { form.hidden = true; };
    form.onsubmit = event => {
      event.preventDefault();
      const label = name.value.trim();
      if (!label) { status('请输入预设名称。'); name.focus(); return; }
      if (userLayoutTemplates.length >= 40) { status('已保存 40 套预设，请先移除一套。'); return; }
      if (userLayoutTemplates.some(item => item.name === label)) { status('已有同名预设，请修改名称。'); name.focus(); return; }
      const template = { ...clone(carousel), id:id(), name:label, custom:true };
      delete template.templateId; delete template.baseJobId; delete template.fixedOutputSize;
      const slots = new Map();
      let photoIndex = 0;
      for (const item of template.items) {
        delete item.id;
        if (item.type === 'photo') {
          if (item.slot !== undefined) slots.set(item.slot,photoIndex);
          item.slot = photoIndex++; delete item.jobId;
        } else if (item.type === 'collage') {
          for (const cell of item.page.cells) { cell.file = null; delete cell.jobId; photoIndex++; }
        }
      }
      for (const item of template.items) {
        if (item.metadataSlot === undefined) continue;
        if (slots.has(item.metadataSlot)) item.metadataSlot = slots.get(item.metadataSlot);
        else delete item.metadataSlot;
      }
      userLayoutTemplates.push(template);
      write('pf_layout_templates',userLayoutTemplates);
      form.hidden = true; layoutGroup = LayoutTemplates.groups.length; renderLayoutTemplates();
      status(`已保存到我的预设 · ${label}`);
    };
  }
  function openLayoutPhotos() {
    showPresetGroup(true);
    selectLayoutLibrary('photos');
    app.editorUI.showPresets();
  }

  function separateFrameStickers() {
    const job = layoutJob(carousel.baseJobId);
    const photo = carousel.items.find(item => item.type === 'photo' && item.jobId === job?.id);
    if (!photo || !job?.sourceWidth || !job.sourceHeight || photo.source === 'original' || photo.separateStickers) return false;
    const stickers = (job.stickers || []).filter(sticker => sticker.src || sticker.terrain);
    if (!stickers.length || stickers.length + carousel.items.length > 200) return false;
    const layout = CanvasRenderer.calculateLayout(job.sourceWidth,job.sourceHeight,app.merged(job),job,0);
    const fit = photo.fit === 'contain' ? Math.min : Math.max;
    const scale = fit(photo.w / layout.canvasW,photo.h / layout.canvasH);
    const shiftX = (photo.w - layout.canvasW * scale) * (photo.offsetX ?? 50) / 100 - photo.w / 2;
    const shiftY = (photo.h - layout.canvasH * scale) * (photo.offsetY ?? 50) / 100 - photo.h / 2;
    const rotation = photo.rotation || 0, angle = rotation * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const flipX = photo.flipX ? -1 : 1, flipY = photo.flipY ? -1 : 1;
    const layers = stickers.map(sticker => {
      const { x,y,width,height } = CanvasRenderer.stickerFrameGeometry(layout,sticker);
      const localX = (x * scale + shiftX) * flipX, localY = (y * scale + shiftY) * flipY;
      const w = clamp(width * scale,1,50000), h = clamp(height * scale,1,50000);
      const { strokeWidth, strokeColor, shadowEnabled, shadowBlur, shadowDistance, shadowOpacity, shadowColor } = sticker;
      return {
        type:'sticker', id:id(), stickerId:sticker.assetId, name:sticker.name,
        src:stickerAsset(sticker.assetId) ? undefined : sticker.src,
        terrain:sticker.terrain ? clone(sticker.terrain) : undefined,
        x:clamp(photo.x + (photo.w - w) / 2 + localX * cos - localY * sin,-50000,50000),
        y:clamp(photo.y + (photo.h - h) / 2 + localX * sin + localY * cos,-50000,50000),
        w, h, flipX:Boolean(photo.flipX), flipY:Boolean(photo.flipY),
        rotation:(rotation + (sticker.rotation || 0) * flipX * flipY) % 360,
        opacity:Math.round(clamp(sticker.opacity ?? 1,.05,1) * (photo.opacity ?? 100)),
        stickerStyle:{ strokeWidth, strokeColor, shadowEnabled, shadowBlur, shadowDistance, shadowOpacity, shadowColor },
      };
    });
    // The original frame keeps its own editable stickers when the user returns to it.
    photo.separateStickers = true;
    carousel.items.splice(carousel.items.indexOf(photo) + 1,0,...layers);
    return true;
  }

  async function addCanvasText() {
    if (busy) return;
    if (!app.state.layoutEditing) {
      const job = app.activeJob();
      if (!job || carousel.baseJobId !== job.id) {
        rememberLayout();
        let width = 1080, height = 1350;
        if (job) {
          const layout = CanvasRenderer.getLastLayout();
          if (layout) {
            const scale = Math.min(1,2400/layout.canvasW,3000/layout.canvasH);
            width = Math.max(320,Math.round(layout.canvasW*scale));
            height = Math.max(320,Math.round(layout.canvasH*scale));
          } else {
            const source = await CanvasRenderer.loadPreviewSource(job.file).catch(() => null);
            if (source) {
              const scale = Math.min(1,2400/source.width,3000/source.height);
              width = Math.max(320,Math.round(source.width*scale));
              height = Math.max(320,Math.round(source.height*scale));
            }
          }
        }
        carousel = { pages:1, width, height, color:'#ffffff', items:[], baseJobId:job?.id };
        if (job) carousel.items.push({ ...makeLayoutPhoto(job,0,0), w:width, h:height, fit:'contain', source:'framed' });
        layoutPage = 0; selectedItem = null;
        $('carousel-guides').checked = false;
      }
    }
    const titleFont = app.activeJob() && app.merged(app.activeJob())?.infoBar?.titleFont;
    appendLayoutItem({ type:'text',text:'输入文字',x:layoutPage*carousel.width+carousel.width*.08,y:carousel.height*.08,
      w:carousel.width*.8,h:carousel.height*.19,size:Math.round(carousel.width*.06),color:'#222222',font:titleFont || 'system-ui' });
    const input = $('carousel-inspector').querySelector('textarea');
    input?.focus({ preventScroll:true }); input?.select();
  }

  function framePresetTarget() {
    const item = currentItem();
    return item?.type === 'photo' && !item.locked ? layoutJob(item.jobId) : null;
  }

  function selectFrameTarget() {
    if (currentItem()?.type === 'photo') return framePresetTarget();
    const photos = carousel.items.filter(item => item.type === 'photo' && !item.locked && layoutJob(item.jobId));
    if (photos.length !== 1) return null;
    selectLayoutItem(photos[0]);
    return framePresetTarget();
  }

  function restoreFramePage() {
    layoutPageWidth = 0;
    clearCarouselCache();
    $('preview-size-info').textContent = `画布 ${carousel.width} × ${carousel.height}px`;
  }

  function usePhotoFrame(jobId) {
    const item = currentItem();
    if (framePresetTarget()?.id !== jobId || item.source !== 'original') return;
    rememberLayout(); item.source = 'framed';
    persist(); renderInspector();
  }

  function importLayoutPhotos(imported) {
    if (!app.state.layoutEditing || !imported.length) return;
    const chosen = currentItem();
    const slots = carousel.items.filter(item => item.type === 'photo' && !item.jobId && !item.locked);
    if (slots.includes(chosen)) {
      slots.splice(slots.indexOf(chosen),1); slots.unshift(chosen);
    }
    if (slots.length) {
      rememberLayout();
      slots.slice(0,imported.length).forEach((item,index) => { item.jobId = imported[index].id; });
      finishLayoutEdit();
    } else renderLayoutPhotos();
    app.ready().then(() => {
      if (app.state.layoutEditing) { renderLayoutPhotos(); renderLayoutTemplates(); refreshLayoutPhotos(); }
    });
  }

  function addLayoutSticker(asset,position) {
    if (busy) return;
    const width = Math.min(carousel.width,carousel.height) * (asset.scale ?? .24);
    const height = width / (asset.ratio || 1);
    const x = position?.x === undefined ? (layoutPage + .5) * carousel.width : clamp(position.x,0,1) * carousel.pages * carousel.width;
    const y = clamp(position?.y ?? .5,0,1) * carousel.height;
    const destination = Math.floor(x / carousel.width);
    const item = { type:'sticker',stickerId:asset.id,x:x-width/2,y:y-height/2,w:width,h:height };
    if (asset.terrain) Object.assign(item,{ name:asset.name, terrain:asset.terrain });
    goToLayoutPage(destination);
    appendLayoutItem(item);
  }

  function currentMap() {
    const item = currentItem();
    return item?.terrain && !item.locked ? item : null;
  }

  function refreshLayoutPhotos() {
    if (!app.state.layoutEditing) return;
    clearCarouselCache(); renderCarousel();
  }

  function setupCarousel() {
    setupLayoutPresets();
    setupTemplateBrowser();
    setupCarouselPointer();
    syncCarousel();
    $('graphic-presets-editor').querySelectorAll('[data-layout-library]').forEach(button => {
      button.onclick = () => {
        const menu = button.closest('details');
        if (menu) menu.open = false;
        selectLayoutLibrary(button.dataset.layoutLibrary);
      };
    });
    $('layout-sticker-search').oninput = renderLayoutStickers;
    $('layout-replace-photo').onclick = openLayoutPhotoPicker;
    const photoPicker = $('layout-photo-picker');
    photoPicker.ontoggle = () => { if (photoPicker.open) renderLayoutPhotoPicker(currentItem()); };
    photoPicker.querySelector('summary').onclick = event => { if (currentItem()?.locked) event.preventDefault(); };
    $('layout-photo-clear').onclick = () => chooseLayoutPhoto(currentItem(),null);
    $('layout-template-search').oninput = () => renderLayoutTemplates(true);
    $('layout-canvas-properties').onclick = () => selectLayoutItem(null, true);
    $('layout-resume').onclick = activateLayout;
    $('layout-new-from-library').onclick = () => $('layout-new').click();
    document.querySelectorAll('[data-layout-photo-tool]').forEach(button => {
      button.onclick = () => {
        const job = layoutJob(currentItem()?.jobId);
        if (!job) return;
        if (app.activeJob()?.id !== job.id) app.selectJob(job.id);
        usePhotoFrame(job.id); refreshLayoutPhotos();
        app.editorUI.openPhotoTools(button.dataset.layoutPhotoTool);
      };
    });
    $('layout-new').onclick = () => {
      rememberLayout();
      carousel = { pages:1, width:1080, height:1350, color:'#f4efe4', items:[] };
      selectedItem = null; activateLayout(); app.editorUI.inspectLayout({mobile:false}); goToLayoutPage(0); finishLayoutEdit(); status('已新建画布，可撤销恢复原作品。');
    };
    $('layout-add-shape').onclick = () => appendLayoutItem({ type:'shape', color:'#b8ab94',
      x:layoutPage * carousel.width + carousel.width*.15, y:carousel.height*.25, w:carousel.width*.7, h:carousel.height*.13 });
    $('canvas-preview').addEventListener('keydown', event => {
      if (!app.state.layoutEditing || busy || event.defaultPrevented) return;
      if (event.target === $('canvas-preview') && (key === 'delete' || key === 'backspace')) {
        event.preventDefault(); $('carousel-remove').click();
      }
    });
    for (const key of ['pages','width','height','color']) $('carousel-'+key).onchange = () => {
      const bounds = {pages:[1,10],width:[320,2400],height:[320,3000]};
      const input = $('carousel-'+key);
      const value = key === 'color' ? input.value : Math.round(clamp(input.value || carousel[key],...bounds[key]));
      if (value !== carousel[key]) {
        rememberLayout(); carousel[key] = value;
        if (['width','height'].includes(key)) carousel.fixedOutputSize = true;
      }
      finishLayoutEdit();
    };
    $('layout-import').onclick = () => $('layout-photo-file').click();
    $('layout-photo-picker-import').onclick = () => $('layout-photo-picker-file').click();
    const replaceImport = async (files,fillLayoutSlots) => {
      const imported = await app.importFiles(files,{fillLayoutSlots});
      await app.ready();
      renderLayoutPhotos(); renderLayoutTemplates();
      if (!imported?.length) throw new Error('没有导入照片，请检查文件类型或照片数量。');
    };
    for (const [input,fillLayoutSlots] of [['layout-photo-file',true],['layout-photo-picker-file',false]]) {
      $(input).onchange = event => {
        const files = Array.from(event.target.files); event.target.value = '';
        if (files.length) run(() => replaceImport(files,fillLayoutSlots));
      };
    }
    $('carousel-photo').onclick = () => {
      const job = app.activeJob();
      if (job) appendLayoutItem(makeLayoutPhoto(job));
      else { openLayoutPhotos(); status('请先导入照片。'); }
    };
    $('carousel-fill').onclick = () => run(async () => {
      const list = jobs();
      rememberLayout(); carousel.items = []; carousel.pages = Math.max(2,Math.min(10,list.length));
      delete carousel.templateId; carousel.name = '照片组';
      for (let page = 0; page < carousel.pages; page++) {
        const group = list.slice(Math.floor(page*list.length/carousel.pages),Math.floor((page+1)*list.length/carousel.pages));
        const cols = group.length > 2 ? 2 : 1, rows = Math.ceil(group.length/cols);
        const w = carousel.width*.88/cols, h = carousel.height*.8/Math.max(1,rows);
        group.forEach((job,i) => {
          const item = makeLayoutPhoto(job,page*carousel.width+carousel.width*.06+(i%cols)*w,carousel.height*.12+Math.floor(i/cols)*h);
          carousel.items.push({ ...item, w:w*.96, h:h*.96 });
        });
      }
      selectedItem = null; activateLayout(); goToLayoutPage(0); finishLayoutEdit();
    });
    $('carousel-text').onclick = addCanvasText;
    $('carousel-items').onchange = () => selectLayoutItem(carousel.items.find(item => item.id === $('carousel-items').value));
    $('carousel-guides').onchange = renderCarousel;
    $('carousel-snap').onchange = event => app.editorUI.setSnapping(event.target.checked);
    $('carousel-remove').onclick = () => {
      if (!currentItem() || currentItem().locked) return;
      rememberLayout(); carousel.items = carousel.items.filter(item => item.id !== selectedItem);
      selectedItem = null; finishLayoutEdit();
    };
    $('layout-duplicate').onclick = () => {
      if (!currentItem()) return;
      const item = clone(currentItem()); delete item.slot; item.locked = false;
      item.x = clamp(item.x + 24,-50000,50000); item.y = clamp(item.y + 24,-50000,50000);
      appendLayoutItem(item);
    };
    for (const [name,direction] of [['back',-1],['front',1]]) $('carousel-'+name).onclick = () => {
      const index = carousel.items.findIndex(item => item.id === selectedItem), next = index + direction;
      if (index<0 || next<0 || next>=carousel.items.length) return;
      rememberLayout();
      [carousel.items[index],carousel.items[next]] = [carousel.items[next],carousel.items[index]];
      finishLayoutEdit();
    };
    for (const [name,direction] of [['prev',-1],['next',1]]) $('carousel-'+name+'-page').onclick = () => navigateLayoutPage(layoutPage + direction);

    if (window.PhotoFrameMinitool) {
      $('layout-export-format').replaceChildren(new Option('保存整组到相册','zip'),new Option('保存当前页到相册','jpg'));
    }
    $('carousel-export').onclick = () => exportLayout();
  }

  function exportLayout(formatOverride) {
    return run(async () => {
      if (!carousel.items.length) throw new Error('请先添加照片、文字或贴图');
      const format = formatOverride || $('layout-export-format').value;
      const first = format === 'jpg' ? layoutPage : 0, end = format === 'jpg' ? layoutPage + 1 : carousel.pages;
      const missing = carousel.items.some(item => item.type === 'photo' && !item.jobId && (() => {
        const bounds = layoutExtent(item);
        return bounds.x[0] < end * carousel.width && bounds.x[2] > first * carousel.width && bounds.y[0] < carousel.height && bounds.y[2] > 0;
      })());
      if (missing) throw new Error('还有空照片位，请先替换照片或删除空图层。');
      validateCarousel(carousel,app.state.jobs); const zip=new JSZip();
      const quality = (app.state.exportQuality || 95) / 100;
      const imageFormat = format === 'jpg' && app.state.exportFormat === 'png' ? 'png' : 'jpeg';
      const pdfPages = [];
      const baseJob = layoutJob(carousel.baseJobId);
      const natural = baseJob && !carousel.fixedOutputSize ? await CanvasRenderer.getOutputLayout(baseJob.file,app.merged(baseJob),baseJob) : null;
      const outputScale = natural ? Math.min(natural.canvasW/carousel.width,natural.canvasH/carousel.height) : 1;
      for (let i = first; i < end; i++) {
        checkCancel(); status(`正在导出 ${i-first+1} / ${end-first}`);
        const page = canvas(1,1);
        let blob, width, height;
        try {
          await paintCarousel(page,outputScale,false,i);
          width = page.width; height = page.height;
          blob = await CanvasRenderer.canvasToBlob(page,imageFormat,quality);
        } finally { page.width = page.height = 0; }
        checkCancel();
        const number = String(i+1).padStart(2,'0');
        if (format === 'jpg') {
          if (window.PhotoFrameMinitool) await PhotoFrameMinitool.saveImage(blob);
          else {
            const ext = imageFormat === 'png' ? 'png' : 'jpg';
            const filename = baseJob ? BatchProcessor.resolveFilename(app.state.exportFilenameTemplate,baseJob,i+1,ext) : `PhotoFrame_${number}.${ext}`;
            saveAs(blob,filename);
          }
          return;
        }
        if (format === 'pdf') { pdfPages.push({ width, height, bytes:new Uint8Array(await blob.arrayBuffer()) }); continue; }
        zip.file(`PhotoFrame_${number}.jpg`,blob);
      }
      checkCancel();
      if (format === 'pdf') { saveAs(await makePDF(pdfPages),'PhotoFrame_排版作品.pdf'); return; }
      await downloadZip(zip,'PhotoFrame_连续多页.zip');
    });
  }
  function repairLayoutPhotoRefs(ids = new Set(app.state.jobs.map(job => job.id))) {
    for (const item of carousel.items) {
      if (item.type === 'photo' && !ids.has(item.jobId)) item.jobId = '';
    }
  }
  function photosChanged() {
    if (!app) return;
    const ids = new Set(app.state.jobs.map(job => job.id));
    repairLayoutPhotoRefs(ids);
    recipeOffsets = Object.fromEntries(Object.entries(recipeOffsets).filter(([key]) => ids.has(key.split(':')[0])));
    clearCarouselCache(); persist();
    if (app.state.layoutEditing || !$('graphic-presets-editor').hidden) { renderLayoutTemplates(); renderItemOptions(); renderCarousel(); }
  }
  function addCollagePage(page) {
    if(carousel.items.length>=200)throw new Error('最多 200 个多页元素');
    rememberLayout();
    const pageIndex=Math.min(carousel.pages-1,Math.floor(carousel.items.length));
    const saved=CollageEngine.copy(page);saved.cells.forEach(c=>{c.jobId=app.state.jobs.find(j=>j.file===c.file)?.id||null;c.file=null;});
    const item={id:id(),type:'collage',page:saved,x:pageIndex*carousel.width,y:0,w:carousel.width,h:carousel.height,rotation:0};
    carousel.items.push(item);selectedItem=item.id;persist();renderItemOptions();renderCarousel();
  }
  return {
    setup, photosChanged, addCollagePage, framePresetTarget, selectFrameTarget, restoreFramePage, usePhotoFrame, addLayoutSticker, importLayoutPhotos, exportLayout, refreshLayoutPhotos,
    renderLayout:renderCarousel, refreshLayerList:renderLayoutLayers, currentMap, rememberLayout, finishLayoutEdit,
    rememberPhotoEdits:photos => rememberLayout({photos}),
    historyState:() => ({undo:layoutPast.length,redo:layoutFuture.length}),
    editHistory:redo => redo ? stepLayoutHistory(layoutFuture,layoutPast) : stepLayoutHistory(layoutPast,layoutFuture),
  };
})();
