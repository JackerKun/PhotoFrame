const { test, expect } = require('@playwright/test');
const path = require('node:path');
const sample = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><path fill="#508b82" d="M0 0h1200v800H0z"/><circle cx="800" cy="260" r="110" fill="#f3d7a2"/></svg>',
);

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile');
  await page.goto('/');
});
async function openPanel(page, panel) {
  await page.locator(`.mobile-nav-tab[data-panel="${panel}"]`).tap();
  if (panel === 'border') await page.locator('#btn-mobile-live-more').tap();
  await expect(page.locator('#panel-left')).toHaveClass(/mobile-open/);
}
async function hitTarget(locator) {
  await locator.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      locator.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit === el || el.contains(hit) ? 'target' : hit?.id || hit?.className || 'outside';
      }),
    )
    .toBe('target');
}
async function upload(page) {
  await page.locator('#file-input').setInputFiles([
    { name: 'one.svg', mimeType: 'image/svg+xml', buffer: sample },
    { name: 'two.svg', mimeType: 'image/svg+xml', buffer: sample },
  ]);
  await expect(page.locator('#btn-export-single')).toBeEnabled();
}

test('selection outline follows the photo and frame across repeated bottom menu switches', async ({ page }) => {
  const portrait = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200" fill="#508b82"/></svg>');
  await page.locator('#file-input').setInputFiles({ name: 'portrait.svg', mimeType: 'image/svg+xml', buffer: portrait });
  await expect(page.locator('#frame-layer-outline')).toBeVisible();
  const tab = name => page.locator(`.mobile-nav-tab[data-panel="${name}"]`);
  async function checkOutline(layer) {
    await expect(page.locator(`#editor-layer-rows [data-layer-key="${layer}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(layer => {
      const canvas = document.getElementById('canvas-preview');
      const rect = canvas.getBoundingClientRect();
      const outline = document.getElementById('frame-layer-outline').getBoundingClientRect();
      const layout = CanvasRenderer.getLastLayout();
      const sx = rect.width / canvas.width, sy = rect.height / canvas.height;
      const photo = layer === 'photo';
      return Math.max(
        Math.abs(outline.left - (rect.left + (photo ? layout.bLeft * sx : 0))),
        Math.abs(outline.top - (rect.top + (photo ? layout.bTop * sy : 0))),
        Math.abs(outline.width - (photo ? layout.photoW * sx : rect.width)),
        Math.abs(outline.height - (photo ? layout.photoH * sy : rect.height)),
      );
    }, layer)).toBeLessThan(1);
  }
  for (const layer of ['photo', 'border']) {
    if (layer === 'border') {
      await tab('border').tap();
      await expect(page.locator('#border-resize-overlay')).toBeVisible();
    }
    for (const name of ['presets', 'info', 'layers', 'stickers', 'export', 'stickers', 'export', 'export']) {
      await tab(name).tap();
      await checkOutline(layer);
    }
  }
});

test('mobile caption focus keeps the bottom bar attached and contains scrolling with a hardware keyboard', async ({ page }) => {
  await upload(page);
  await openPanel(page, 'info');
  const title = page.getByRole('textbox', { name: '主标题', exact: true });
  const details = page.locator('#info-automatic');
  const navigation = page.locator('.mobile-nav');
  await title.tap();
  await expect(title).toBeFocused();
  await expect(navigation).toBeVisible();
  await expect(details.locator('.control-group-body')).toHaveCSS('display', 'none');
  await expect.poll(() => title.evaluate(field => !field.dispatchEvent(new WheelEvent('wheel', {
    deltaY: 100, bubbles: true, cancelable: true,
  })))).toBe(true);
  const bottomGap = await navigation.evaluate(nav => {
    const viewport = window.visualViewport;
    return viewport.pageTop - window.scrollY + viewport.height - nav.getBoundingClientRect().bottom;
  });
  expect(Math.abs(bottomGap)).toBeLessThanOrEqual(1);

  await details.locator('summary').tap();
  await expect(details.locator('.control-group-body')).toBeVisible();
  await title.tap();
  await expect.poll(() => title.evaluate(field => field.dispatchEvent(new WheelEvent('wheel', {
    deltaY: 100, bubbles: true, cancelable: true,
  })))).toBe(true);
});

test('mobile information opens the photo picker, then focuses the direct title field above the canvas dock', async ({ page }) => {
  await openPanel(page, 'info');
  const picker = page.locator('#btn-info-upload');
  await hitTarget(picker);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), picker.tap()]);
  await chooser.setFiles({ name: 'caption.svg', mimeType: 'image/svg+xml', buffer: sample });
  const title = page.getByRole('textbox', { name: '主标题', exact: true });
  await expect(title).toHaveCSS('font-size', '16px');
  await expect(title).toHaveCSS('touch-action', 'manipulation');
  await hitTarget(title);
  await title.tap();
  await expect(title).toBeFocused();
  expect(await page.evaluate(() => visualViewport.scale)).toBe(1);
  await title.fill('上海 · 外滩');
  await expect(page.locator('#panel-left')).toHaveClass(/mobile-open/);
  const infoTab = page.locator('.mobile-nav-tab[data-panel="info"]');
  await expect(page.locator('#mobile-sheet-title')).toHaveText('信息');
  await page.locator('#btn-close-mobile-panel').tap();
  await expect(page.locator('#mobile-panel-backdrop')).toBeHidden();
  await expect(infoTab).toBeFocused();
  await openPanel(page, 'info');
  await expect(title).toHaveValue('上海 · 外滩');
  await infoTab.tap();
  await expect(infoTab).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#mobile-panel-backdrop')).toBeHidden();
  await infoTab.press('Enter');
  await expect(page.locator('#btn-close-mobile-panel')).toBeFocused();
});

test('the compact info dock resolves existing metadata and edits the selected caption from the sizing tool', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await upload(page);
  await openPanel(page, 'info');
  const summary = page.locator('#info-automatic > summary');
  const location = page.locator('#input-location');
  const title = page.getByRole('textbox', { name: '主标题', exact: true });
  const subtitle = page.getByRole('textbox', { name: '副标题', exact: true });
  await expect(location).toBeHidden();
  const canvas = page.locator('#canvas-preview');
  await expect(canvas).toBeVisible();
  const dock = await page.locator('#panel-left').boundingBox();
  expect(dock.height).toBeLessThan(180);
  let image = await canvas.boundingBox();
  expect(image.y + image.height).toBeLessThanOrEqual(dock.y + 1);

  await summary.tap();
  await location.fill('绍兴');
  await page.locator('#input-camera').fill('南京');
  await page.locator('#input-film').fill('北京');
  await expect(title).toHaveValue('绍兴');
  await expect(subtitle).toHaveValue('南京 / 北京');
  await summary.tap();
  await title.fill('桥上看水');
  await expect(page.locator('#input-title-tpl')).toHaveValue('{location}');
  await expect.poll(() => page.evaluate(() => Boolean(CanvasRenderer.getLastLayout()?.textBounds))).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('320x568-info-captions.png') });
  await page.locator('#btn-close-mobile-panel').tap();
  await page.locator('#btn-text-pos').tap();
  await page.getByRole('button', { name: '副标题字号', exact: true }).tap();
  const edit = page.getByRole('button', { name: '编辑副标题', exact: true });
  await hitTarget(edit);
  await page.screenshot({ path: testInfo.outputPath('320x568-info-edit-shortcut.png') });
  await edit.tap();
  await expect(subtitle).toBeFocused();
  await expect(subtitle).toHaveValue('南京 / 北京');
  await subtitle.fill('');
  await page.locator('#btn-close-mobile-panel').tap();
  await expect.poll(() => page.evaluate(async () => {
    const { jobs } = await SessionStore.restoreSession();
    return jobs.find(job => job.file.name === 'one.svg')?.infoOverrides.subtitleText;
  })).toBe('');
  await page.reload();
  await expect(page.locator('#btn-export-single')).toBeEnabled();
  await openPanel(page, 'info');
  await expect(title).toHaveValue('桥上看水');
  await expect(subtitle).toHaveValue('');
  await summary.tap();
  await page.getByRole('button', { name: '副标题使用模板' }).tap();
  await expect(subtitle).toHaveValue('南京 / 北京');
  image = await canvas.boundingBox();
  expect(image.height).toBeGreaterThan(50);
});

test('editor gestures stay inside the canvas or control while page zoom remains available elsewhere', async ({ page }) => {
  await upload(page);
  const measure = () => page.evaluate(() => {
    const permitsGesture = selector => document.querySelector(selector).dispatchEvent(
      new Event('gesturestart', { bubbles: true, cancelable: true }),
    );
    return {
      preview: permitsGesture('#preview-wrapper'),
      toolbar: permitsGesture('#btn-zoom-fit'),
      outsideEditor: permitsGesture('.preview-toolbar'),
      scale: visualViewport.scale,
      viewport: document.querySelector('meta[name="viewport"]').content,
    };
  });
  const before = await measure();
  expect(before).toMatchObject({ preview: false, toolbar: false, outsideEditor: true, scale: 1 });
  expect(before.viewport).not.toMatch(/user-scalable|maximum-scale/);
  await expect(page.getByRole('button', { name: '适应画布' })).toBeVisible();
  await expect(page.locator('#btn-zoom-in')).toBeHidden();
  await expect(page.locator('#btn-zoom-out')).toBeHidden();
});

test('browser page magnification keeps the mobile bottom bar inside the visible viewport', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.12 });
  await expect.poll(() => page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1.05);
  await expect.poll(() => page.locator('.mobile-nav').evaluate(nav => {
    const visibleBottom = visualViewport.pageTop - scrollY + visualViewport.height;
    return Math.abs(visibleBottom - nav.getBoundingClientRect().bottom);
  })).toBeLessThanOrEqual(1);
});

test('the mobile filmstrip opens on demand and can add or switch photos', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await upload(page);
  const toggle = page.getByRole('button', { name: /照片列表/ });
  const strip = page.locator('#filmstrip-bar');
  const workspace = page.locator('#preview-wrapper');
  await expect(strip).toBeHidden();
  await expect(toggle).toHaveAccessibleName('照片列表，2 张');
  const before = await workspace.boundingBox();
  await toggle.tap();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(strip).toBeVisible();
  expect((await workspace.boundingBox()).height).toBeLessThan(before.height);
  await page.screenshot({ path: testInfo.outputPath('320x568-filmstrip-open.png') });
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: '继续添加照片' }).tap(),
  ]);
  await chooser.setFiles({ name: 'added.svg', mimeType: 'image/svg+xml', buffer: sample });
  await expect(page.locator('.strip-item img')).toHaveCount(3);
  await page.locator('.strip-item').last().tap();
  await expect(page.locator('.strip-item.active')).toHaveAttribute('aria-label', 'added.svg');
  await toggle.tap();
  await expect(toggle).toHaveAccessibleName('照片列表，3 张');
  await expect(strip).toBeHidden();
  expect((await workspace.boundingBox()).height).toBe(before.height);
  await toggle.press('Enter');
  await expect(page.locator('.strip-item.active')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(strip).toBeHidden();
  await expect(toggle).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('320x568-filmstrip-closed.png') });
});

test('the export sheet can save the current photo without scrolling to an action', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openPanel(page, 'export');
  const save = page.getByRole('button', { name: '保存当前照片', exact: true }).and(page.locator('#btn-mobile-export-single'));
  await expect(save).toBeDisabled();
  await upload(page);
  await expect(save).toBeInViewport();
  const [download] = await Promise.all([page.waitForEvent('download'), save.tap()]);
  expect(download.suggestedFilename()).toBe('one_frame_01.jpg');
  expect(await download.failure()).toBeNull();
  await expect(page.locator('#toast')).toContainText('保存成功');
});

for (const theme of ['studio', 'darkroom', 'warm', 'midnight']) {
  test(`all five mobile tools remain touchable and scrollable in ${theme}`, async ({ page }) => {
    await upload(page);
    await page.locator('#theme-select').selectOption(theme);
    for (const [panel, id] of [
      ['presets', 'preset-search'],
      ['info', 'input-subtitle'],
      ['border', 'border-top-num'],
      ['stickers', 'sticker-search'],
      ['export', 'output-filename'],
    ]) {
      await openPanel(page, panel);
      if (panel === 'presets') await page.locator('#btn-mobile-preset-tools').tap();
      const control = page.locator('#' + id);
      await hitTarget(control);
      await control.tap();
      await expect(control).toBeFocused();
      await expect(page.locator('#panel-left')).toHaveClass(/mobile-open/);
      await expect(page.locator('#mobile-panel-backdrop')).toBeHidden();
      await page.locator('#btn-close-mobile-panel').tap();
      await expect(page.locator('#panel-left')).not.toHaveClass(/mobile-open/);
      await expect(page.locator('#mobile-panel-backdrop')).toBeHidden();
    }
  });
}

for (const withPhoto of [false, true]) {
  test('template cards scroll vertically under horizontal filters ' + (withPhoto ? 'below a photo' : 'in the empty editor'), async ({ page, context }) => {
    if (withPhoto) await upload(page);
    await openPanel(page, 'presets');
    await page.locator('#btn-graphic-presets').tap();
    const grid = page.locator('#layout-templates');
    const filters = page.locator('#layout-template-groups');
    const cards = grid.locator('.layout-template');
    await expect(cards.first()).toBeVisible();
    expect(await filters.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(await grid.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight > el.clientHeight)).toBe(true);
    const first = await cards.first().boundingBox();
    const second = await cards.nth(1).boundingBox();
    expect(second.y).toBe(first.y);
    expect((await cards.last().boundingBox()).y).toBeGreaterThan(first.y);
    const filterTop = (await filters.boundingBox()).y;
    const area = await grid.boundingBox(), x = area.x + area.width / 2;
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x,y:area.y + area.height * .85}]});
    for (const position of [.7,.55,.4,.25]) {
      await cdp.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x,y:area.y + area.height * position}]});
    }
    await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
    await cdp.detach();
    await expect.poll(() => grid.evaluate(el => el.scrollTop)).toBeGreaterThan(20);
    expect((await filters.boundingBox()).y).toBe(filterTop);
    await filters.getByRole('button',{name:'杂志与手册',exact:true}).tap();
    await expect(grid).toContainText('拍摄现场手册');
    await expect.poll(() => grid.evaluate(el => el.scrollTop)).toBe(0);
    await cards.last().tap();
    await expect(page.locator('.workspace')).toHaveClass(/layout-editing/);
  });
}

test('mobile presets swipe horizontally below the image and apply without covering it', async ({ page, context }, testInfo) => {
  await page.locator('#file-input').setInputFiles(path.join(__dirname, '../docs/screenshots/demo-photo.jpg'));
  await expect(page.locator('.strip-item img')).toHaveCount(1);
  await openPanel(page, 'presets');
  const canvas = page.locator('#canvas-preview');
  const grid = page.locator('#preset-grid');
  await expect.poll(() => page.evaluate(() => {
    const panel = document.getElementById('panel-left').getBoundingClientRect();
    const image = document.getElementById('canvas-preview').getBoundingClientRect();
    const toolbar = document.querySelector('.preview-toolbar').getBoundingClientRect();
    const tags = document.getElementById('category-filter');
    return image.bottom <= panel.top + 1 && toolbar.bottom <= panel.top + 1 && panel.height <= 190
      && tags.scrollWidth > tags.clientWidth && tags.clientHeight <= 42;
  })).toBe(true);
  await expect(page.locator('#mobile-panel-backdrop')).toBeHidden();
  await expect(grid.locator('image.preset-photo-preview').first()).toBeVisible();

  const cdp = await context.newCDPSession(page);
  for (const strip of [page.locator('#category-filter'), grid]) {
    const bounds = await strip.boundingBox();
    const x = bounds.x + bounds.width - 38;
    const y = bounds.y + bounds.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x, y }] });
    for (const offset of [40, 75, 105, 150, 210]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: x - offset, y }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => strip.evaluate(el => el.scrollLeft)).toBeGreaterThan(100);
  }
  await cdp.detach();
  const before = await canvas.evaluate(el => el.toDataURL());
  await grid.locator('[data-id="66"]').tap();
  await expect(grid.locator('.preset-card.active')).toHaveAttribute('data-id', '66');
  await expect.poll(() => canvas.evaluate(el => el.toDataURL())).not.toBe(before);
  await page.screenshot({ path: testInfo.outputPath('390x844-mobile-presets.png') });
  await page.locator('#btn-mobile-preset-tools').tap();
  await expect(page.locator('#preset-search')).toBeVisible();
  await expect(page.locator('#mobile-panel-backdrop')).toBeHidden();
  await page.locator('#btn-mobile-preset-tools').tap();
  await expect(page.locator('#preset-search')).toBeHidden();
});

test('mobile border and type sliders update a fully visible portrait before the finger lifts', async ({ page, context }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const portrait = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><path fill="#59786e" d="M0 0h800v1200H0z"/><circle fill="#e0ba85" cx="510" cy="340" r="140"/><path fill="#293e3d" d="M0 1200V800l380-250 420 400v250z"/></svg>');
  await page.locator('#file-input').setInputFiles({ name: 'portrait.svg', mimeType: 'image/svg+xml', buffer: portrait });
  await expect(page.locator('.strip-item img')).toHaveCount(1);
  await openPanel(page, 'info');
  await page.locator('#input-title').fill('上海 · 外滩');
  await page.locator('#input-subtitle').fill('2026 · 胶片');
  await page.locator('#btn-close-mobile-panel').tap();
  const backdrop = page.locator('#mobile-panel-backdrop');
  const canvas = page.locator('#canvas-preview');
  const range = page.locator('#mobile-live-range');
  const cdp = await context.newCDPSession(page);

  async function assertUncovered(by) {
    const bounds = await canvas.boundingBox();
    const control = await by.boundingBox();
    expect(bounds.y).toBeGreaterThanOrEqual(44);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(control.y + 1);
    const hit = await canvas.evaluate(el => {
      const r = el.getBoundingClientRect();
      const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 3);
      return target === (document.getElementById('border-resize-overlay').hidden ? el : document.getElementById('frame-photo-mover'));
    });
    expect(hit).toBe(true);
    await expect(backdrop).toBeHidden();
  }

  async function dragBeforeRelease(verify) {
    const box = await range.boundingBox();
    const y = box.y + box.height / 2;
    const value = await range.evaluate(el => (Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min)));
    const start = { id: 1, x: box.x + 9 + (box.width - 18) * value, y };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    try {
      for (const fraction of [.6, .7, .8]) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove', touchPoints: [{ id: 1, x: box.x + box.width * fraction, y }],
        });
      }
      await verify();
    } finally {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  }

  await page.locator('.mobile-nav-tab[data-panel="border"]').tap();
  const quick = page.locator('#mobile-live-adjustment');
  await expect(quick).toBeVisible();
  await expect(range).toHaveAccessibleName('下边框');
  await assertUncovered(quick);
  const bottom = () => page.evaluate(() => CanvasRenderer.getLastLayout()?.bBottom);
  await expect.poll(bottom).toBeGreaterThan(0);
  const beforeBorder = await bottom();
  await dragBeforeRelease(async () => await expect.poll(bottom).toBeGreaterThan(beforeBorder));
  await page.screenshot({ path: testInfo.outputPath('320x568-live-border.png') });
  const currentBorder = await range.inputValue();
  await page.locator('#btn-mobile-live-more').tap();
  await expect(page.locator('#border-bottom')).toHaveValue(currentBorder);
  await assertUncovered(page.locator('#panel-left'));
  await page.screenshot({ path: testInfo.outputPath('320x568-live-advanced.png') });
  await page.locator('#btn-close-mobile-panel').tap();

  await page.locator('#btn-text-pos').tap();
  await expect(range).toHaveAccessibleName('主标题字号');
  await assertUncovered(quick);
  await expect(page.locator('#text-pos-handle')).toBeVisible();
  const pixels = () => canvas.evaluate(el => el.toDataURL());
  const beforeText = await pixels();
  await dragBeforeRelease(async () => await expect.poll(pixels).not.toBe(beforeText));
  await page.screenshot({ path: testInfo.outputPath('320x568-live-type.png') });
  const titleSize = await range.inputValue();
  await page.locator('#btn-mobile-undo').tap();
  await expect(range).not.toHaveValue(titleSize);
  const toast = page.locator('#toast');
  await expect(toast).toContainText('已撤销');
  const notice = await toast.boundingBox();
  const controls = await quick.boundingBox();
  expect(notice.y + notice.height).toBeLessThan(controls.y);
  await page.locator('#btn-mobile-redo').tap();
  await expect(range).toHaveValue(titleSize);
  await page.getByRole('button', { name: '副标题字号' }).tap();
  await expect(range).toHaveAccessibleName('副标题字号');
  await page.locator('#btn-mobile-live-done').tap();
  await expect(quick).toBeHidden();
  await expect(page.locator('#text-pos-handle')).toBeHidden();
  await expect(page.locator('#btn-text-pos')).toBeFocused();
  await page.locator('#btn-text-pos').tap();
  await page.locator('#btn-mobile-live-more').tap();
  await expect(page.locator('#tab-info #group-typography')).toHaveAttribute('open','');
  await expect(page.locator('#tab-info #font-scale')).toBeVisible();
  await expect(page.locator('.mobile-nav-tab[data-panel="info"]')).toHaveAttribute('aria-expanded','true');
});

test('mobile crop keeps all transforms in one usable icon row', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await upload(page);
  await page.locator('#btn-adjust-crop').tap();
  const overlay = page.locator('#crop-overlay');
  await expect(overlay).toBeVisible();
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.locator('.mobile-nav')).toBeHidden();
  const controls = overlay.getByRole('button');
  await expect(controls).toHaveCount(7);
  const row = await Promise.all((await controls.all()).map(button => button.boundingBox()));
  for (const bounds of row) {
    expect(bounds.y).toBe(row[0].y);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
    expect(bounds.width).toBeGreaterThanOrEqual(34);
    expect(bounds.height).toBeGreaterThanOrEqual(34);
  }
  await expect(overlay.getByRole('button', { name: '右转 90°' }).locator('.mobile-action-icon')).toBeVisible();
  await overlay.getByRole('button', { name: '右转 90°' }).tap();
  await overlay.getByRole('button', { name: '水平翻转' }).tap();
  await page.screenshot({ path: testInfo.outputPath('320x568-mobile-crop.png') });
  const canvas = page.locator('#crop-canvas');
  const title = await page.locator('#crop-title').innerText();
  const size = () => canvas.evaluate(el => el.width / devicePixelRatio);
  await page.setViewportSize({ width: 740, height: 390 });
  await expect.poll(size).toBe(740);
  await expect(page.locator('#crop-title')).toHaveText(title);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect.poll(size).toBe(320);
  await overlay.getByRole('button', { name: '完成构图' }).tap();
  await expect(overlay).toBeHidden();
  const cropButton = page.locator('#btn-adjust-crop');
  await expect(cropButton).toHaveClass(/has-crop/);
  expect(await cropButton.evaluate(button => getComputedStyle(button, '::after').content)).toBe('none');
  await expect(page.locator('#btn-mobile-filmstrip')).toBeVisible();
  await expect(page.locator('#filmstrip-bar')).toBeHidden();
});

test('save-preset dialog and its buttons are above an open mobile sheet', async ({ page }) => {
  await openPanel(page, 'presets');
  await page.locator('#btn-save-preset').tap();
  const input = page.locator('#preset-name-input');
  await hitTarget(input);
  await input.tap();
  await input.fill('手机可操作预设');
  await page.locator('#btn-modal-save').tap();
  await expect(page.locator('#modal-save-preset')).toBeHidden();
  await expect(page.locator('.preset-card').filter({ hasText: '手机可操作预设' })).toHaveCount(1);
  await expect(page.locator('#panel-left')).toHaveClass(/mobile-open/);
  await page.locator('.preset-card').last().locator('.preset-menu-btn').tap();
  const menu = page.locator('.ctx-menu');
  await expect(menu).toBeVisible();
  const box = await menu.boundingBox(),
    viewport = page.viewportSize();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  await hitTarget(menu.locator('.ctx-item').first());
  await menu.locator('.ctx-item').first().tap();
  await expect(page.locator('.preset-rename-input')).toBeFocused();
});

for (const viewport of [
  { width: 390, height: 480 },
  { width: 320, height: 568 },
]) {
  test(`sync dialog stays within ${viewport.width}x${viewport.height} and can scroll to confirmation`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await upload(page);
    await page.locator('#btn-sync-edits').tap();
    const modal = page.locator('#sync-edits-overlay .modal');
    await expect(modal).toBeVisible();
    const box = await modal.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    const option = page
      .locator('label.sync-option')
      .filter({ has: page.locator('#sync-text-content') });
    await hitTarget(option);
    await option.tap();
    await expect(page.locator('#sync-text-content')).toBeChecked();
    const confirm = page.locator('#btn-sync-confirm');
    await hitTarget(confirm);
    await confirm.tap();
    await expect(page.locator('#sync-edits-overlay')).toBeHidden();
  });
}

test('choosing a collage dismisses the sheet and its photo picker and crop controls receive touch', async ({
  page,
}) => {
  await upload(page);
  await openPanel(page, 'presets');
  await page.getByRole('button', { name: '拼图', exact: true }).tap();
  await page.locator('.preset-card[data-id="cl-2h"]').tap();
  for(let i=0;i<2;i++)await page.locator('.cf-photo').nth(i).click();await page.locator('#cf-start').click();
  await expect(page.locator('#panel-left')).not.toHaveClass(/mobile-open/);
  await expect(page.locator('#mobile-panel-backdrop')).toBeHidden();
  await expect(page.locator('#collage-overlay')).toBeVisible();
  await page.locator('.collage-slots-panel').scrollIntoViewIfNeeded();
  const slot = page.locator('.collage-slot-card').first();
  const replace = slot.getByRole('button', { name: '换图', exact: true });
  await hitTarget(replace);
  await replace.tap();
  const chosen = page.locator('.photo-picker-item').last();
  await hitTarget(chosen);
  await chosen.tap();
  await expect(page.locator('#photo-picker-overlay')).toBeHidden();
  await slot.getByRole('button', { name: '裁切', exact: true }).tap();
  await expect(page.locator('#crop-overlay')).toBeVisible();
  await expect(page.locator('#crop-transform-tools')).toBeHidden();
  await hitTarget(page.locator('#btn-crop-cancel'));
  await page.locator('#btn-crop-cancel').tap();
  await expect(page.locator('#crop-overlay')).toBeHidden();
  await hitTarget(page.locator('#btn-collage-cancel'));
  await page.locator('#btn-collage-cancel').tap();
  await expect(page.locator('#collage-overlay')).toBeHidden();
});

test('orientation changes clear stale mobile backdrops and allow reopening tools', async ({
  page,
}) => {
  await openPanel(page, 'info');
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('#panel-left')).not.toHaveClass(/mobile-open/);
  await expect(page.locator('#mobile-panel-backdrop')).toHaveAttribute('hidden', '');
  await page.setViewportSize({ width: 390, height: 844 });
  await openPanel(page, 'info');
  await hitTarget(page.locator('#btn-info-upload'));
  await expect(page.locator('#btn-info-upload')).toBeVisible();
});
