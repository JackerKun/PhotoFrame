const { test, expect } = require('@playwright/test');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const sample = path.join(__dirname, '../docs/screenshots/demo-photo.jpg');
const secondPhoto = {
  name: 'second-view.svg',
  mimeType: 'image/svg+xml',
  buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240"><rect width="360" height="240" fill="#9d523d"/></svg>'),
};

async function openStudio(page, files = []) {
  await page.goto('/');
  if (files.length) {
    await page.locator('#file-input').setInputFiles(files);
    await expect(page.locator('.strip-item img')).toHaveCount(files.length);
  }
  await openGraphicPresets(page);
  await expect(page.locator('.workspace')).toBeVisible();
}

async function openGraphicPresets(page) {
  await showPresetDock(page);
  await page.locator('#btn-graphic-presets').click();
  await expect(page.locator('#creative-dialog')).toBeHidden();
  await expect(page.locator('#graphic-presets-editor')).toBeVisible();
}

async function showPresetDock(page) {
  const mobilePresets = page.locator('.mobile-nav-tab[data-panel="presets"]');
  if (await mobilePresets.isVisible() && await mobilePresets.getAttribute('aria-expanded') !== 'true') await mobilePresets.click();
}
async function showLayers(page) {
  const mobileLayers = page.locator('.mobile-nav-tab[data-panel="layers"]');
  if (await mobileLayers.isVisible() && await mobileLayers.getAttribute('aria-expanded') !== 'true') await mobileLayers.click();
}
async function showMaterials(page, kind) {
  await page.locator('.template-assets-menu summary').click();
  await page.locator(`[data-layout-library="${kind}"]`).click();
}
async function showOutput(page) {
  const mobileExport = page.locator('.mobile-nav-tab[data-panel="export"]');
  if (await mobileExport.isVisible()) {
    if (await mobileExport.getAttribute('aria-expanded') !== 'true') await mobileExport.click();
  } else await page.locator('#frame-inspector .panel-tab[data-tab="output"]').click();
}

function field(page, label) {
  return page.getByLabel('元素' + label, { exact:true });
}

async function tapCanvas(page, x, y, mobile) {
  const canvas = page.locator('#canvas-preview');
  const box = await canvas.boundingBox();
  const options = { position:{ x:x/1080*box.width,y:y/1350*box.height } };
  if (mobile) await canvas.tap(options);
  else await canvas.click(options);
}

async function dragText(page, x, y, distance, mobile) {
  if (mobile) {
    const client = await page.context().newCDPSession(page);
    const touchPoints = offset => [{ x:x+offset,y,id:1 }];
    await client.send('Input.dispatchTouchEvent',{ type:'touchStart',touchPoints:touchPoints(0) });
    for (const step of [.25,.5,.75,1]) {
      await client.send('Input.dispatchTouchEvent',{ type:'touchMove',touchPoints:touchPoints(distance*step) });
    }
    await client.send('Input.dispatchTouchEvent',{ type:'touchEnd',touchPoints:[] });
    await client.detach();
    return;
  }
  await page.mouse.move(x,y); await page.mouse.down();
  await page.mouse.move(x+distance,y,{ steps:4 }); await page.mouse.up();
}

async function download(page, format) {
  await showOutput(page);
  await page.locator('#layout-export-format').selectOption(format);
  const waiting = page.waitForEvent('download');
  await page.locator('#carousel-export').click();
  const result = await waiting;
  await expect(page.locator('#creative-status')).toHaveText('已完成');
  return readFile(await result.path());
}

test('template artwork supports direct photo and text styling, text snapping, history and a clean JPG', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await page.setViewportSize(mobile ? { width:390,height:844 } : { width:1440,height:900 });
  await openStudio(page, [{ name:'demo-photo.jpg',mimeType:'image/jpeg',buffer:await readFile(sample) },secondPhoto]);
  await page.getByRole('button',{name:/山外来信.*1 页/}).click();
  await expect(page.locator('#layout-document-name')).toHaveText('山外来信');
  await expect(page.locator('#canvas-preview')).toHaveAttribute('aria-busy','false');
  await page.screenshot({ path:`test-results/layer-workspace/${mobile ? 'mobile' : 'desktop'}-templates.png` });
  await tapCanvas(page, 500, 500, mobile);
  await expect(page.locator('#layout-property-name')).toHaveText('照片属性');
  const editor = page.locator('#layout-photo-picker');
  await expect(editor.locator('#layout-current-photo')).toBeVisible();
  await editor.locator('summary').click();
  const replacement = editor.getByRole('button',{name:'second-view.svg',exact:true});
  await expect(replacement.locator('img')).toBeVisible();
  await page.screenshot({path:`test-results/workspace-visual-controls/${mobile?'mobile':'desktop'}-photo-picker.png`});
  await replacement.click();
  await expect(editor.locator('#layout-current-photo-name')).toHaveText('second-view.svg');
  await expect(editor).not.toHaveAttribute('open','');
  await expect(field(page,'横坐标')).toHaveValue('72');
  const radius = page.getByRole('slider',{name:'元素圆角'});
  await expect(radius).toHaveValue('0');
  await radius.press('ArrowRight');
  await expect(radius).toHaveAttribute('aria-valuetext','1 px');
  const compositionX = field(page,'构图横向');
  await expect(compositionX).toHaveAttribute('type','range');
  await compositionX.press('ArrowRight');
  await expect(compositionX).toHaveAttribute('aria-valuetext','51%');
  await page.getByRole('button',{name:'右转 90°',exact:true}).click();
  await expect(field(page,'旋转角度')).toHaveValue('90');
  await page.getByRole('button',{name:'左转 90°',exact:true}).click();
  await expect(field(page,'旋转角度')).toHaveValue('0');
  const flip = page.getByRole('button',{name:'水平翻转',exact:true});
  await flip.click();
  await expect(flip).toHaveAttribute('aria-pressed','true');
  await page.locator(mobile ? '#btn-mobile-undo' : '#btn-undo').click();
  await expect(flip).toHaveAttribute('aria-pressed','false');
  await expect(radius).toHaveValue('1');
  await page.screenshot({path:`test-results/workspace-visual-controls/${mobile?'mobile':'desktop'}-photo-controls.png`});
  await tapCanvas(page, 300, 1098, mobile);
  await expect(page.locator('#layout-property-name')).toHaveText('文字属性');
  await field(page,'文字').fill('雨后的山路');
  await field(page,'字号').fill('80');
  await field(page,'字号').press('Tab');
  const alignment = page.getByRole('group', { name:'文字对齐' });
  await expect(alignment.getByRole('button', { name:'左对齐' })).toHaveAttribute('aria-pressed','true');
  const center = alignment.getByRole('button', { name:'居中对齐' });
  await center.press('Space');
  await expect(center).toHaveAttribute('aria-pressed','true');
  const bold = page.getByRole('button', { name:'加粗', exact:true });
  await expect(bold).toHaveAttribute('aria-pressed','true');
  await bold.click();
  await expect(bold).toHaveAttribute('aria-pressed','false');
  if (!mobile) await page.locator('#carousel-pan').uncheck();
  const bounds = await page.locator('#canvas-preview').boundingBox();
  const x = bounds.x+300/1080*bounds.width, y = bounds.y+1098/1350*bounds.height;
  await dragText(page,x,y,-17/1080*bounds.width,mobile);
  await expect(field(page,'横坐标')).toHaveValue('54');
  await page.locator(mobile ? '#btn-mobile-undo' : '#btn-undo').click();
  await expect(field(page,'横坐标')).toHaveValue('72');
  await page.locator(mobile ? '#btn-mobile-redo' : '#btn-redo').click();
  await expect(field(page,'横坐标')).toHaveValue('54');
  await expect(page.locator('#canvas-preview')).toHaveAttribute('aria-busy','false');
  await page.locator('#tab-layout').evaluate(pane => { pane.scrollTop = 0; });
  await page.screenshot({ path:`test-results/layer-workspace/${mobile ? 'mobile' : 'desktop'}-text.png` });
  if (mobile) {
    await field(page,'文字').focus();
    await page.evaluate(() => {
      Object.defineProperty(visualViewport,'height',{ value:520,configurable:true });
      visualViewport.dispatchEvent(new Event('resize'));
    });
    await expect(page.locator('html')).toHaveClass(/mobile-keyboard-open/);
    expect(await page.locator('#app').evaluate(dialog => {
      const bottom = dialog.getBoundingClientRect().bottom;
      const field = dialog.querySelector('#carousel-inspector textarea').getBoundingClientRect();
      return bottom <= 521 && field.bottom <= bottom && dialog.querySelector('#canvas-preview').getBoundingClientRect().height > 50;
    })).toBeTruthy();
    await page.evaluate(() => {
      delete visualViewport.height;
      document.activeElement.blur();
      visualViewport.dispatchEvent(new Event('resize'));
    });
    await expect(page.locator('html')).not.toHaveClass(/mobile-keyboard-open/);
  }
  const jpg = await download(page,'jpg');
  expect(jpg.subarray(0,2).toString('hex')).toBe('ffd8');
  expect(await page.evaluate(async data => {
    const image = await createImageBitmap(new Blob([new Uint8Array(data)]));
    return [image.width,image.height];
  },Array.from(jpg))).toEqual([1080,1350]);
});

test('empty photo slots guide local import and multi-page document export works', async ({ page }) => {
  await openStudio(page);
  await page.locator('#layout-new-from-library').click();
  await showOutput(page);
  await page.locator('#carousel-export').click();
  await expect(page.locator('#creative-status')).toHaveText('请先添加照片、文字或贴图');
  await showPresetDock(page);
  await page.getByRole('button',{name:'摄影书与杂志',exact:true}).click();
  await page.getByRole('button',{name:/一格之外.*2 页/}).click();
  await expect(page.locator('#creative-status')).toContainText('空图位');
  await showOutput(page);
  await page.locator('#carousel-export').click();
  await expect(page.locator('#creative-status')).toContainText('还有空照片位');
  await showPresetDock(page);
  await showMaterials(page,'photos');
  const picking = page.waitForEvent('filechooser');
  await page.locator('#layout-import').click();
  const chooser = await picking;
  await chooser.setFiles(sample);
  await expect(page.locator('#creative-status')).toHaveText('已完成');
  await expect(page.locator('#layout-photos .layout-media-tile')).toHaveCount(1);
  await page.getByRole('button',{name:'第 2 页',exact:true}).click();
  await expect(page.getByRole('button',{name:'第 2 页',exact:true})).toHaveAttribute('aria-pressed','true');
  const pdf = await download(page,'pdf');
  expect(pdf.subarray(0,8).toString()).toBe('%PDF-1.4');
  expect(pdf.includes(Buffer.from('/Count 2'))).toBeTruthy();
});

test('shape and sticker layers have their own controls and survive a draft reload', async ({ page }) => {
  await openStudio(page);
  await showMaterials(page,'stickers');
  await page.locator('#layout-add-shape').click();
  await expect(page.locator('#layout-property-name')).toHaveText('色块属性');
  await field(page,'填充').fill('#964c32');
  await showPresetDock(page);
  await page.getByRole('button',{name:'闪光',exact:true}).click();
  await expect(page.locator('#layout-property-name')).toHaveText('贴图属性');
  await field(page,'锁定图层').check();
  await expect(field(page,'横坐标')).toBeDisabled();
  await expect(page.locator('#carousel-remove')).toBeDisabled();
  await page.reload();
  await expect(page.locator('#canvas-preview')).toBeHidden();
  await openGraphicPresets(page);
  await page.locator('#layout-resume').click();
  await showLayers(page);
  await page.locator('#editor-layer-rows').getByRole('button',{name:/闪光.*已锁定/}).click();
  await expect(field(page,'锁定图层')).toBeChecked();
  await field(page,'锁定图层').uncheck();
  await page.locator('#layout-duplicate').click();
  await expect(page.locator('#carousel-items option')).toHaveCount(4);
});

test('presets include 106 original layouts and a saved user layout can be reused with different photos', async ({ page }) => {
  await openStudio(page, [sample]);
  expect(await page.evaluate(() => LayoutTemplates.groups.flatMap(group => group.templates).length)).toBe(106);
  await page.getByRole('button',{name:/山外来信.*1 页/}).click();
  await page.locator('#carousel-text').click();
  await field(page,'文字').fill('自订说明');
  await showPresetDock(page);
  await page.locator('#layout-save-preset').click();
  await page.locator('#layout-save-name').fill('周末摄影模板');
  await page.locator('#layout-save-form button[type="submit"]').click();
  await expect(page.locator('#layout-status')).toContainText('已保存到我的预设');
  expect(await page.evaluate(() => {
    const preset = JSON.parse(localStorage.getItem('pf_layout_templates'))[0];
    return preset.items.some(item => item.type === 'photo' && !Object.hasOwn(item,'jobId'));
  })).toBeTruthy();
  await page.locator('#layout-back-to-frames').click();
  await expect(page.locator('.workspace')).toBeVisible();
  await page.reload();
  await openGraphicPresets(page);
  await page.getByRole('button',{name:'我的预设',exact:true}).click();
  await page.getByRole('button',{name:/周末摄影模板.*1 页/}).click();
  await expect(page.locator('#layout-document-name')).toHaveText('周末摄影模板');
  await expect(page.locator('#carousel-items')).toContainText('自订说明');
});

test('right-side tabs stay alongside their properties and the inspector can collapse and reopen', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile','Desktop inspector columns are exercised on desktop.');
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(sample);
  await expect(page.locator('#canvas-preview')).toBeVisible();
  const canvas = page.locator('#canvas-preview');
  await expect.poll(() => page.evaluate(() => Boolean(CanvasRenderer.getLastLayout()))).toBeTruthy();
  const bounds = await canvas.boundingBox();
  await canvas.click({position:{ x:bounds.width*.5,y:bounds.height*.4 }});
  await expect(page.locator('#frame-inspector-title')).toHaveText('照片属性');
  await expect(page.locator('#editor-tool-dock #btn-adjust-crop')).toBeVisible();
  const properties = page.locator('#photo-properties');
  await expect(properties).toBeVisible();
  await expect(properties.locator('#photo-property-name')).toHaveText('demo-photo.jpg');
  await expect(properties.locator('#photo-property-size')).toHaveText('2400 × 1600 px');
  await expect(properties.locator('#group-edges')).toBeVisible();
  await expect(page.locator('#frame-layer-outline')).toBeVisible();
  await page.screenshot({ path:'test-results/inspector-controls/desktop-photo.png' });
  await properties.getByRole('button',{name:'边框',exact:true}).click();
  await expect(page.locator('#frame-inspector-title')).toHaveText('边框');
  await expect(page.locator('#tab-border #group-edges')).toBeVisible();
  const borderDrag = page.locator('#group-dimensions #btn-border-dimensions');
  await expect(borderDrag).toBeInViewport();
  await expect(borderDrag).toHaveText('');
  await expect(page.locator('#border-resize-overlay')).toBeVisible();
  await expect(borderDrag).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.br-outer[data-corner="r"]')).toHaveCSS('cursor','ew-resize');
  await page.screenshot({path:'test-results/inspector-controls/desktop-border-drag.png'});
  await borderDrag.click();
  await expect(page.locator('#border-resize-overlay')).toBeHidden();
  await page.locator('#frame-inspector .panel-tab[data-tab="info"]').click();
  await expect(page.locator('#frame-inspector #tab-info')).toBeVisible();
  await page.locator('#group-typography > summary').click();
  await expect(page.locator('#tab-info #font-title')).toBeVisible();
  await expect(page.locator('#tab-border #font-title')).toHaveCount(0);
  await expect(page.locator('#panel-left #tab-presets')).toBeVisible();
  await expect(page.locator('#panel-left .panel-tab')).toHaveCount(0);
  await page.getByRole('button',{name:'折叠属性栏'}).click();
  await expect(page.locator('#frame-inspector-body')).toBeHidden();
  await page.getByRole('button',{name:'展开属性栏'}).click();
  await expect(page.locator('#frame-inspector #tab-info')).toBeVisible();
  await page.screenshot({ path:'test-results/inspector-controls/desktop-typography.png' });
});

test('browsing templates keeps the current photo canvas and adding text uses that same canvas and export', async ({page}) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(sample);
  const canvas = page.locator('#canvas-preview');
  await expect.poll(() => page.evaluate(() => Boolean(CanvasRenderer.getLastLayout()))).toBeTruthy();
  const reference = await canvas.elementHandle();
  const currentImage = await canvas.evaluate(node => node.toDataURL());
  const sourceDimensions = (await page.locator('#output-summary strong').textContent()).match(/[0-9]+/g).map(Number);
  await openGraphicPresets(page);
  await expect(page.locator('.workspace')).toBeVisible();
  await expect(page.locator('.workspace')).not.toHaveClass(/layout-editing/);
  expect(await canvas.evaluate(node => node.toDataURL())).toBe(currentImage);
  await page.locator('#carousel-text').click();
  await expect(page.locator('.workspace')).toHaveClass(/layout-editing/);
  await expect(page.locator('#layout-property-name')).toHaveText('文字属性');
  await field(page,'文字').fill('这张照片的手写说明');
  const opacity = field(page,'不透明度');
  await expect(opacity).toHaveAttribute('type','range');
  await opacity.evaluate(input => {
    for (const value of ['75','60']) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles:true }));
    }
    input.dispatchEvent(new Event('change', { bubbles:true }));
  });
  await expect(opacity).toHaveAttribute('aria-valuetext','60%');
  const mobile = await page.locator('#btn-mobile-undo').isVisible();
  await page.locator(mobile ? '#btn-mobile-undo' : '#btn-undo').click();
  await expect(opacity).toHaveValue('100');
  await page.locator(mobile ? '#btn-mobile-redo' : '#btn-redo').click();
  await expect(opacity).toHaveValue('60');
  await expect(page.locator('#carousel-items')).toContainText('demo-photo.jpg');
  expect(await canvas.evaluate((node,previous) => node === previous,reference)).toBeTruthy();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const file = page.waitForEvent('download');
  await page.locator('#btn-export-single').click();
  const saved = await file;
  expect(saved.suggestedFilename()).toMatch(/\.jpg$/);
  const bytes = await readFile(await saved.path());
  const actualDimensions = await page.evaluate(async data => {
    const result = await createImageBitmap(new Blob([new Uint8Array(data)]));
    return [result.width,result.height];
  },Array.from(bytes));
  actualDimensions.forEach((dim,index) => expect(Math.abs(dim-sourceDimensions[index])).toBeLessThanOrEqual(1));
  await expect(page.locator('#creative-status')).toHaveText('已完成');
});

test('an existing frame sticker and stickers added after text are selectable canvas layers', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(sample);
  await expect.poll(() => page.evaluate(() => Boolean(CanvasRenderer.getLastLayout()))).toBeTruthy();
  const openStickers = async () => {
    await page.locator(mobile ? '.mobile-nav-tab[data-panel="stickers"]' : '#frame-inspector [data-tab="stickers"]').click();
  };
  const addSticker = async (query, id) => {
    await page.locator('#sticker-search').fill(query);
    await page.locator(`#sticker-grid [data-sticker-id="${id}"]`).click();
  };
  await openStickers();
  await addSticker('Pentax 6×7', 'camera-real-pentax-6x7');
  const layers = page.locator('#editor-layer-rows');
  const camera = layers.getByRole('button', { name:/Pentax 6×7 · 实体/, includeHidden:true });
  await expect(camera).toHaveCount(1);
  await page.locator('#carousel-text').click();
  await expect(page.locator('#layout-property-name')).toHaveText('文字属性');
  await showLayers(page);
  await expect(camera).toBeVisible();
  await camera.click();
  await expect(page.locator('#layout-property-name')).toHaveText('贴图属性');
  await expect(camera).toHaveAttribute('aria-pressed', 'true');
  await field(page,'横坐标').fill('80');
  await field(page,'横坐标').press('Tab');
  await field(page,'纵坐标').fill('300');
  await field(page,'纵坐标').press('Tab');
  await openStickers();
  await addSticker('闪光', 'shape-sparkle');
  const sparkle = layers.getByRole('button', { name:/闪光/, includeHidden:true });
  await expect(sparkle).toHaveAttribute('aria-pressed','true');
  await expect(field(page,'不透明度')).toBeVisible();
  await expect(page.locator('#canvas-preview')).toHaveAttribute('aria-busy','false');
  const canvas = page.locator('#canvas-preview');
  const clickAt = async (x,y) => {
    const bounds = await canvas.boundingBox();
    const position = { x:bounds.width * x, y:bounds.height * y };
    if (mobile) await canvas.tap({ position });
    else await canvas.click({ position });
  };
  const selectedColor = () => canvas.evaluate(node => [...node.getContext('2d').getImageData(node.width / 2, node.height / 2, 1, 1).data]);
  await clickAt(.8,.68);
  await expect(page.locator('#layout-property-name')).toHaveText('照片属性');
  await expect(sparkle).toHaveAttribute('aria-pressed','false');
  await clickAt(.5,.5);
  await expect(sparkle).toHaveAttribute('aria-pressed','true');
  const withSticker = await selectedColor();
  await page.locator('#carousel-remove').click();
  await expect(sparkle).toHaveCount(0);
  await expect(page.locator('#canvas-preview')).toHaveAttribute('aria-busy','false');
  await expect.poll(selectedColor).not.toEqual(withSticker);
  await page.locator(mobile ? '#btn-mobile-undo' : '#btn-undo').click();
  await expect(sparkle).toHaveAttribute('aria-pressed','true');
  await expect.poll(selectedColor).toEqual(withSticker);
  await showLayers(page);
  await expect(camera).toBeVisible();
  await expect(sparkle).toBeVisible();
  await page.screenshot({path:`test-results/layer-properties/${mobile?'mobile':'desktop'}-sticker.png`});
  await expect.poll(() => page.evaluate(async () => (await SessionStore.restoreSession()).jobs.length)).toBe(1);
  await page.reload();
  await expect(page.locator('.strip-item img')).toHaveCount(1);
  await openGraphicPresets(page);
  await page.locator('#layout-resume').click();
  await showLayers(page);
  await expect(camera).toBeVisible();
  await expect(sparkle).toBeVisible();
});

test('a legacy frame preset styles the selected photo inside the template', async ({page},testInfo) => {
  test.skip(testInfo.project.name === 'mobile','The mobile touch path is exercised in the template artwork test.');
  await openStudio(page,[sample]);
  await page.getByRole('button',{name:/山外来信.*1 页/}).click();
  await expect(page.locator('#canvas-preview')).toHaveAttribute('aria-busy','false');
  await tapCanvas(page,500,500,false);
  await expect(field(page,'照片样式')).toHaveValue('original');
  await page.locator('#btn-frame-presets').click();
  await expect(page.locator('#frame-inspector-title')).toHaveText('照片属性');
  await page.locator('#preset-grid .preset-card').first().click();
  await expect(field(page,'照片样式')).toHaveValue('framed');
  await expect(page.locator('.workspace')).toHaveClass(/layout-editing/);
  await expect(page.locator('#layout-document-name')).toHaveText('山外来信');
});

test('the all-template browser searches and filters, previews without editing, and applies explicitly',async({page},testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await page.setViewportSize(mobile ? {width:390,height:844} : {width:1440,height:900});
  await openStudio(page,[sample]);
  await page.locator('#layout-browse-all').click();
  const modal = page.getByRole('dialog',{name:'全部模板'});
  await expect(modal).toBeVisible();
  await expect(page.locator('#template-browser-count')).toHaveText('106 套');
  const grid = page.locator('#template-browser-grid');
  await expect(grid.locator('.layout-template')).toHaveCount(106);
  const firstCard = await grid.locator('.layout-template').first().boundingBox();
  expect(firstCard.height).toBeGreaterThan(100);
  await expect(grid.locator('.layout-template-caption').first()).toBeInViewport();
  await expect.poll(() => grid.evaluate(el => el.scrollHeight > el.clientHeight)).toBeTruthy();
  await page.screenshot({path:`test-results/layer-workspace/${mobile?'mobile':'desktop'}-library-all.png`});
  const portfolioTag = modal.getByRole('group',{name:'模板分类'}).getByRole('button',{name:'摄影作品集',exact:true});
  const multipleTag = modal.getByRole('group',{name:'模板页数'}).getByRole('button',{name:'多页',exact:true});
  await portfolioTag.click();
  await multipleTag.click();
  await expect(portfolioTag).toHaveAttribute('aria-pressed','true');
  await expect(multipleTag).toHaveAttribute('aria-pressed','true');
  await expect.poll(() => modal.locator('#template-browser-category').evaluate(tags => tags.scrollWidth > tags.clientWidth)).toBe(mobile);
  await expect(page.locator('#template-browser-count')).toHaveText('7 套');
  await page.locator('#template-browser-query').fill('山风 1080 x 1440');
  await expect(page.locator('#template-browser-count')).toHaveText('1 套');
  await expect(page.locator('#template-browser-name')).toHaveText('山风影集');
  await expect(page.locator('.workspace')).not.toHaveClass(/layout-editing/);
  await page.locator('#template-browser-query').fill('没有这个名称');
  await expect(page.locator('#template-browser-apply')).toBeDisabled();
  await page.locator('#template-browser-query').fill('');
  await page.screenshot({path:`test-results/inspector-controls/${mobile?'mobile':'desktop'}-template-tags.png`});
  await modal.getByRole('button',{name:/山风影集/}).click();
  if (mobile) await modal.getByRole('button',{name:'预览大图'}).click();
  await modal.getByRole('button',{name:'预览下一页'}).click();
  await expect(page.locator('#template-browser-page')).toHaveText('2 / 4');
  await expect(page.locator('.workspace')).not.toHaveClass(/layout-editing/);
  if (mobile) {
    await page.screenshot({path:'test-results/layer-workspace/mobile-template-preview.png'});
    await modal.getByRole('button',{name:'返回模板列表'}).click();
    await expect(modal.getByRole('button',{name:/山风影集/})).toHaveAttribute('aria-pressed','true');
  }
  await page.locator('#template-browser-apply').click();
  await expect(modal).toBeHidden();
  await expect(page.locator('.workspace')).toHaveClass(/layout-editing/);
  await expect(page.locator('#layout-document-name')).toHaveText('山风影集');
  await expect(page.locator('#layout-pages button[aria-pressed="true"]')).toHaveText('第 2 页');
  await showPresetDock(page);
  await page.locator('#layout-browse-all').focus();
  await page.keyboard.press('Enter');
  await expect(modal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(page.locator('#layout-browse-all')).toBeFocused();
});

test('layers select the same canvas object and stay selected while browsing each preset catalog',async({page},testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await page.setViewportSize(mobile ? {width:390,height:844} : {width:1440,height:900});
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(sample);
  await expect.poll(() => page.evaluate(() => Boolean(CanvasRenderer.getLastLayout()))).toBeTruthy();
  await showLayers(page);
  const list = page.locator('#editor-layer-rows');
  const photo = list.getByRole('button',{name:/照片.*demo-photo/});
  await photo.click();
  await expect(photo).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#frame-layer-outline')).toBeVisible();
  if (mobile) {
    const actions = page.locator('#photo-property-actions');
    await expect(actions.getByRole('button',{name:'构图'})).toBeVisible();
    await expect(page.locator('#photo-property-name')).toHaveText('demo-photo.jpg');
    await page.screenshot({path:'test-results/inspector-controls/mobile-photo.png'});
    await actions.getByRole('button',{name:'边框',exact:true}).tap();
    await expect(page.locator('#btn-border-dimensions')).toBeInViewport();
    await expect(page.locator('#border-resize-overlay')).toBeVisible();
    await expect(page.locator('#btn-border-dimensions')).toHaveAttribute('aria-pressed','true');
    await page.locator('#btn-border-dimensions').tap();
    await expect(page.locator('#border-resize-overlay')).toBeHidden();
  }
  else await expect(page.locator('#editor-tool-dock #btn-adjust-crop')).toBeVisible();
  await openGraphicPresets(page);
  await page.getByRole('button',{name:/山外来信.*1 页/}).click();
  await showLayers(page);
  const mainPhoto = list.getByRole('button',{name:/demo-photo.*照片/});
  await mainPhoto.click();
  await expect(page.locator('#layout-photo-picker')).toBeVisible();
  await showPresetDock(page);
  await page.locator('#btn-frame-presets').click();
  await expect(page.locator('.workspace')).toHaveClass(/layout-editing/);
  await page.locator('#btn-graphic-presets').click();
  await showLayers(page);
  await expect(mainPhoto).toHaveAttribute('aria-pressed','true');
  await page.screenshot({path:`test-results/layer-workspace/${mobile?'mobile':'desktop'}-layers.png`});
  await page.locator('#layout-back-to-frames').click();
  await expect(page.locator('.workspace')).not.toHaveClass(/layout-editing/);
  await showLayers(page);
  const previousFrameLayer = mobile ? list.locator('[data-layer-key="border"]') : photo;
  await expect(previousFrameLayer).toHaveAttribute('aria-pressed','true');
  await openGraphicPresets(page);
  await page.locator('#layout-resume').click();
  await showLayers(page);
  await expect(mainPhoto).toHaveAttribute('aria-pressed','true');
});

test('template handles advertise the active drag direction and resize only their own axis',async({page},testInfo) => {
  test.skip(testInfo.project.name === 'mobile','Mouse cursors are available on desktop.');
  await openStudio(page,[sample]);
  await page.getByRole('button',{name:/山外来信.*1 页/}).click();
  await tapCanvas(page,500,500,false);
  const canvas = page.locator('#canvas-preview');
  await expect(field(page,'宽')).toHaveValue('936');
  const bounds = await canvas.boundingBox();
  const coordinates = (x,y) => ({x:bounds.x+x/1080*bounds.width,y:bounds.y+y/1350*bounds.height});
  const move = async (x,y) => {
    const at = coordinates(x,y);
    await page.mouse.move(at.x,at.y);
  };
  await move(72,166);
  await expect(canvas).toHaveCSS('cursor','nwse-resize');
  await move(1008,166);
  await expect(canvas).toHaveCSS('cursor','nesw-resize');
  await move(540,166);
  await expect(canvas).toHaveCSS('cursor','ns-resize');
  await move(1008,585);
  await expect(canvas).toHaveCSS('cursor','ew-resize');
  await page.mouse.down();
  await move(978,610);
  await page.mouse.up();
  await expect(field(page,'宽')).toHaveValue('906');
  await expect(field(page,'高')).toHaveValue('838');
  await move(500,500);
  await expect(canvas).toHaveCSS('cursor','move');
  await field(page,'锁定图层').check();
  await move(510,500);
  await expect(canvas).toHaveCSS('cursor','pointer');
});

test('desktop sidebars resize and collapse without letting layers squeeze the inspector',async({page},testInfo) => {
  test.skip(testInfo.project.name === 'mobile','Sidebars are desktop controls.');
  await page.setViewportSize({width:1440,height:900});
  await openStudio(page,[sample]);
  const left = page.locator('#panel-left'), right = page.locator('#frame-inspector');
  const width = async target => Math.round((await target.boundingBox()).width);
  const drag = async (id,delta) => {
    const box = await page.locator(id).boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width/2+delta,box.y+box.height/2,{steps:6});
    await page.mouse.up();
  };
  const leftStart = await width(left), rightStart = await width(right);
  await drag('#library-resize',64);
  await drag('#inspector-resize',-56);
  await expect.poll(() => width(left)).toBe(leftStart+64);
  await expect.poll(() => width(right)).toBe(rightStart+56);
  await page.getByRole('button',{name:'折叠预设栏'}).click();
  await expect.poll(() => width(left)).toBe(42);
  await page.getByRole('button',{name:'展开预设栏'}).click();
  await expect.poll(() => width(left)).toBe(leftStart+64);
  await page.locator('#inspector-resize').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => width(right)).toBe(rightStart+64);
  await page.reload();
  await expect.poll(() => width(left)).toBe(leftStart+64);
  await expect.poll(() => width(right)).toBe(rightStart+64);
  await openGraphicPresets(page);
  const categories = page.locator('#layout-template-groups');
  await expect.poll(() => categories.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(categories.getByRole('button',{name:'我的预设',exact:true})).toBeInViewport();
  await page.getByRole('button',{name:/山外来信.*1 页/}).click();
  const property = page.locator('#tab-layout');
  const originalHeight = (await property.boundingBox()).height;
  const addText = page.getByRole('button',{name:'添加文字',exact:true});
  const rows = page.locator('#editor-layer-rows');
  const initialLayers = await rows.locator('button').count();
  for (let index=0; index<6; index++) await addText.click();
  await expect(rows.locator('button')).toHaveCount(initialLayers+6);
  await expect.poll(async () => (await property.boundingBox()).height).toBe(originalHeight);
  await expect.poll(() => rows.evaluate(node => node.scrollHeight > node.clientHeight)).toBeTruthy();
  await page.locator('#btn-layers-toggle').click();
  await expect(rows).toBeHidden();
  await expect.poll(async () => (await property.boundingBox()).height).toBeGreaterThan(originalHeight);
  await page.locator('#btn-layers-toggle').click();
  await page.screenshot({path:'test-results/layer-workspace/desktop-resizable-workspace.png'});
  await page.locator('#library-resize').dblclick();
  await expect.poll(() => width(left)).toBe(leftStart);
  await page.locator('#inspector-resize').dblclick();
  await expect.poll(() => width(right)).toBe(rightStart);
});

test('catalog tags stay aligned and icon descriptions appear immediately',async({page},testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await page.setViewportSize(mobile ? {width:390,height:844} : {width:1440,height:900});
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(sample);
  await showPresetDock(page);
  const frameTags = page.locator('#category-filter');
  if (mobile) {
    await expect(frameTags.getByRole('button',{name:'自定义',exact:true})).not.toBeInViewport();
    const forward = page.getByRole('button',{name:'预设分类向右滚动'});
    await forward.click();
    await expect.poll(() => frameTags.evaluate(node => node.scrollLeft)).toBeGreaterThan(100);
    await frameTags.focus();
    await page.keyboard.press('ArrowLeft');
  } else await expect(frameTags.getByRole('button',{name:'自定义',exact:true})).toBeInViewport();
  await frameTags.getByRole('button',{name:'拍立得',exact:true}).click();
  await expect.poll(() => page.locator('#instant-format-filter').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({path:`test-results/workspace-visual-controls/${mobile?'mobile':'desktop'}-frame-tags.png`});
  await openGraphicPresets(page);
  const graphicTags = page.locator('#layout-template-groups');
  await expect.poll(() => graphicTags.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(mobile);
  const personal = graphicTags.getByRole('button',{name:'我的预设',exact:true});
  if (mobile) {
    await personal.focus();
    await expect(personal).toBeInViewport();
    await graphicTags.getByRole('button',{name:'单张与封面',exact:true}).click();
  } else await expect(personal).toBeInViewport();
  await page.screenshot({path:`test-results/workspace-visual-controls/${mobile?'mobile':'desktop'}-template-tags.png`});
  if (mobile) return;
  const allTemplates = page.locator('#layout-browse-all');
  await allTemplates.hover();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toBeVisible({timeout:500});
  await expect(tooltip).toContainText('打开全部模板');
  await expect(tooltip).toBeInViewport();
  await page.screenshot({path:'test-results/workspace-visual-controls/desktop-tooltip.png'});
  await page.mouse.move(700,290);
  await expect(tooltip).toBeHidden();
  await page.locator('#layout-template-search').focus();
  await page.keyboard.press('Tab');
  await expect(allTemplates).toBeFocused();
  await expect(tooltip).toBeVisible({timeout:500});
});

test('importing into the thumbnail picker leaves the photo in place until a thumbnail is chosen',async({page},testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await openStudio(page,[sample]);
  await page.getByRole('button',{name:/山外来信.*1 页/}).click();
  await tapCanvas(page,500,500,mobile);
  const picker = page.locator('#layout-photo-picker');
  await picker.locator('summary').click();
  const selecting = page.waitForEvent('filechooser');
  await picker.getByRole('button',{name:'导入照片',exact:true}).click();
  await (await selecting).setFiles(secondPhoto);
  const imported = picker.getByRole('button',{name:'second-view.svg',exact:true});
  await expect(imported.locator('img')).toBeVisible();
  await expect(picker.locator('#layout-current-photo-name')).toHaveText('demo-photo.jpg');
  await imported.click();
  await expect(picker.locator('#layout-current-photo-name')).toHaveText('second-view.svg');
  await expect(field(page,'横坐标')).toHaveValue('72');
  await page.locator(mobile ? '#btn-mobile-undo' : '#btn-undo').click();
  await expect(picker.locator('#layout-current-photo-name')).toHaveText('demo-photo.jpg');
});

test('clearing the layout opens the frame catalog and restores the exact layout on request', async ({page}, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await openStudio(page,[{name:'first-view.jpg',mimeType:'image/jpeg',buffer:await readFile(sample)},secondPhoto]);
  await page.getByRole('button',{name:'摄影作品集',exact:true}).click();
  await page.locator('#layout-templates [data-template-id]').first().click();
  const current = await page.locator('#layout-document-name').textContent();
  const original = await page.evaluate(() => JSON.parse(localStorage.getItem('pf_creative')).carousel);
  await expect(page.locator('#filmstrip-bar')).toBeHidden();
  await expect(page.locator('#btn-mobile-filmstrip')).toBeHidden();
  await expect(page.locator('#carousel-prev-page')).toBeDisabled();
  await expect(page.locator('#carousel-next-page')).toBeEnabled();
  await page.locator('#carousel-next-page').click();
  await expect(page.locator('#layout-pages button[aria-pressed="true"]')).toHaveText('第 2 页');
  await page.locator('#layout-page-photos').click();
  await expect(page.locator('#layout-photos img')).toHaveCount(2);
  await expect(page.locator('#layout-photo-title')).toHaveText('照片素材');
  await expect(page.locator('#layout-photo-prompt')).toBeHidden();
  await page.locator('#btn-frame-presets').click();
  await expect(page.locator('#layout-document-name')).toHaveText(current);
  await page.locator('#layout-clear-effects').click();
  await expect(page.locator('.workspace')).not.toHaveClass(/layout-editing/);
  await expect(page.locator('#btn-frame-presets')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#layout-page-controls')).toBeHidden();
  await expect(page.locator('.strip-item img')).toHaveCount(2);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pf_creative')).carousel.items)).toHaveLength(0);
  if (mobile) await showPresetDock(page);
  await page.locator('#layout-restore-effects').click();
  await expect(page.locator('#layout-document-name')).toHaveText(current);
  await expect(page.locator('#layout-pages button[aria-pressed="true"]')).toHaveText('第 2 页');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pf_creative')).carousel)).toEqual(original);
  await expect(page.locator('#layout-restore-effects')).toBeHidden();
});

test('template detail and exported PNG use the same page composition', async ({page}) => {
  await openStudio(page,[sample]);
  await page.locator('#layout-browse-all').click();
  const preview = page.locator('#template-browser-sample canvas[data-ready="true"]');
  await expect(preview).toBeVisible();
  const previewImage = await preview.evaluate(canvas => canvas.toDataURL('image/png'));
  await page.locator('#template-browser-apply').click();
  await page.locator('#output-format').evaluate(input => {
    input.value = 'png'; input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  const waiting = page.waitForEvent('download');
  await page.locator('#btn-export-single').click();
  const bytes = await readFile(await (await waiting).path());
  const match = await page.evaluate(async ({previewImage,encoded}) => {
    const a = await createImageBitmap(await (await fetch(previewImage)).blob());
    const b = await createImageBitmap(await (await fetch('data:image/png;base64,'+encoded)).blob());
    if (a.width !== b.width || a.height !== b.height) return false;
    const canvas = document.createElement('canvas');
    canvas.width = a.width; canvas.height = a.height;
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(a,0,0);
    const expected = ctx.getImageData(0,0,a.width,a.height).data;
    ctx.drawImage(b,0,0);
    return ctx.getImageData(0,0,b.width,b.height).data.every((value,index) => value === expected[index]);
  },{previewImage,encoded:bytes.toString('base64')});
  expect(match).toBe(true);
});

test('batch sync stays beside batch export and uses the selected layout photo', async ({page},testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await openStudio(page,[{name:'first.jpg',mimeType:'image/jpeg',buffer:await readFile(sample)},secondPhoto]);
  const sync = page.getByRole('button',{name:'批量同步',exact:true});
  await expect(page.locator('.topbar-actions #btn-sync-edits + #btn-export-batch')).toHaveCount(1);
  await expect(sync).toBeInViewport();
  await expect(page.locator('#tab-border [aria-label*="同步"]')).toHaveCount(0);
  await page.getByRole('button',{name:/山外来信.*1 页/}).click();
  await tapCanvas(page,500,500,mobile);
  await page.locator('#layout-photo-picker summary').click();
  await page.locator('#layout-photo-picker').getByRole('button',{name:'second-view.svg',exact:true}).click();
  const firstColor = () => page.evaluate(async () => (await SessionStore.restoreSession()).jobs[0]?.borderOverrides?.color ?? null);
  const before = await firstColor();
  await page.locator('[data-layout-photo-tool="border"]').click();
  await page.locator('[data-bg-preset="charcoal"]').click();
  await page.locator('#btn-frame-done').click();
  await sync.click();
  await expect(page.locator('#sync-source-summary')).toContainText('second-view.svg');
  await expect(page.locator('input[name=sync-target][value=all]')).toBeChecked();
  await page.locator('#btn-sync-confirm').click();
  await expect(page.locator('#sync-edits-overlay')).toBeHidden();
  await expect.poll(firstColor).toBe('#171717');
  await page.locator(mobile ? '#btn-mobile-undo' : '#btn-undo').click();
  await expect.poll(firstColor).toBe(before);
  await expect(page.locator('#layout-current-photo-name')).toHaveText('second-view.svg');
  await expect(page.locator('.workspace')).toHaveClass(/layout-editing/);
});

test('a framed photo returns to the selected template page after border editing', async ({page}) => {
  await openStudio(page,[{name:'first.jpg',mimeType:'image/jpeg',buffer:await readFile(sample)},secondPhoto]);
  await page.getByRole('button',{name:'摄影书与杂志',exact:true}).click();
  await page.getByRole('button',{name:/展墙折页.*2 页/}).click();
  await showLayers(page);
  const selected = page.locator('#editor-layer-rows').getByRole('button',{name:/second-view.svg/,includeHidden:true});
  await selected.click();
  const pageTwo = page.locator('#layout-pages').getByRole('button',{name:'第 2 页',includeHidden:true});
  await expect(pageTwo).toHaveAttribute('aria-pressed','true');
  await page.locator('[data-layout-photo-tool="border"]').click();
  await expect(page.locator('#border-resize-overlay')).toBeVisible();
  await page.locator('#btn-frame-done').click();
  await expect(pageTwo).toHaveAttribute('aria-pressed','true');
  await expect(selected).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#layout-current-photo-name')).toHaveText('second-view.svg');
  await expect(page.locator('#canvas-preview')).toHaveAttribute('aria-busy','false');
  await expect.poll(() => page.locator('#preview-wrapper').evaluate(el => el.scrollLeft)).toBeGreaterThan(100);
});
