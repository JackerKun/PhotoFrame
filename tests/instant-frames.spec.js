const { test, expect } = require('@playwright/test');

const photo = {
  name: 'instant.svg',
  mimeType: 'image/svg+xml',
  buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#315837"/></svg>'),
};

test('metadata templates keep separators only between visible parts', async ({ page }) => {
  await page.goto('/');
  const rendered = await page.evaluate(() => {
    const template = '{camera} / {film}';
    const sample = (overrides, tpl = template, exif = {}) =>
      CanvasRenderer.resolveTemplate(tpl, { overrides, exif });
    return [
      sample({}),
      sample({ camera: ' Nikon F3 ', film: ' ' }),
      sample({ film: 'Portra 400' }),
      sample({ film: 'Portra 400' }, template, { camera: 'Nikon F3' }),
      sample({ date: '2026/12/04', camera: 'Nikon F3' }, '{camera} / {film} · {date}'),
      sample({}, '{shutter} / {film}', { shutter: '1/125' }),
      sample({}, '2026/12/04 / {film}'),
      sample({}, '/'),
    ];
  });
  expect(rendered).toEqual([
    '', 'Nikon F3', 'Portra 400', 'Nikon F3 / Portra 400',
    'Nikon F3 · 2026/12/04', '1/125', '2026/12/04', '/',
  ]);
});

test('Polaroid keeps existing captions, draws edited text and includes it in the exported image', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(photo);
  await expect(page.locator('#btn-export-single')).toBeEnabled();
  const mobile = testInfo.project.name === 'mobile';
  const open = (tab) => page.locator(mobile
    ? `.mobile-nav-tab[data-panel="${tab}"]`
    : `.panel-tab[data-tab="${tab}"]`).click();
  await open('info');
  const title = page.locator('#input-title');
  const subtitle = page.locator('#input-subtitle');
  await expect.poll(() => page.evaluate(() => {
    const layout = CanvasRenderer.getLastLayout();
    return layout?.canvasW > 1 && !layout.textBounds;
  })).toBe(true);
  await title.fill('午后相馆');
  await subtitle.fill('手写副标题');

  await open('presets');
  await page.locator('[data-cat="polaroid"]').click();
  await page.locator('[data-id="polaroid-classic-black"]').click();
  await open('info');
  await expect(title).toHaveValue('午后相馆');
  await expect(subtitle).toHaveValue('手写副标题');
  await title.fill('宝丽来文字');
  await page.locator('#info-automatic > summary').click();
  await page.locator('#input-subtitle-tpl').fill('{camera} / {film}');
  await page.locator('#input-film').fill('Portra 400');
  const canvas = page.locator('#canvas-preview');
  await expect.poll(() => canvas.evaluate(el => {
    const { bTop, photoH, bBottom, textBounds } = CanvasRenderer.getLastLayout() || {};
    if (!textBounds) return 0;
    const ctx = el.getContext('2d');
    if (ctx.getImageData(Math.floor(el.width / 2), Math.floor(bTop / 2), 1, 1).data[0] > 55) return 0;
    const pixels = ctx.getImageData(0, bTop + photoH, el.width, bBottom).data;
    return pixels.some((sample, index) => index % 4 === 0 && sample > 220) ? bBottom : 0;
  })).toBeGreaterThan(0);
  if (mobile) await page.locator('#btn-close-mobile-panel').click();

  await page.evaluate(() => { window.saveAs = blob => { window.exportedPhoto = blob; }; });
  await page.locator('#btn-export-single').click();
  await page.waitForFunction(() => Boolean(window.exportedPhoto));
  const lightPixels = await page.evaluate(async () => {
    const image = await createImageBitmap(window.exportedPhoto);
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const blackPaper = ctx.getImageData(Math.floor(image.width / 2), Math.floor(image.height * .02), 1, 1).data[0] < 55;
    const start = Math.floor(image.height * .8);
    const pixels = ctx.getImageData(0, start, image.width, image.height - start).data;
    image.close();
    return blackPaper ? pixels.filter((sample, index) => index % 4 === 0 && sample > 220).length : 0;
  });
  expect(lightPixels).toBeGreaterThan(30);
});

test('saved Polaroid text becomes visible when the old preset default was disabled', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(photo);
  await expect.poll(() => page.evaluate(async () => {
    const { jobs, sessionState } = await SessionStore.restoreSession();
    return jobs.length === 1 && Boolean(sessionState?.projectPresets?.length);
  })).toBe(true);
  await page.evaluate(async () => {
    const { jobs, sessionState } = await SessionStore.restoreSession();
    const id = 'polaroid-classic-black';
    const { file, ...job } = jobs[0];
    await SessionStore.saveJob({ ...job, presetId: id, infoOverrides: { enabled: false, titleTemplate: '旧工程文字' } });
    const preset = sessionState.projectPresets.find(p => p.id === id);
    preset.infoBar = { enabled: false };
    await SessionStore.saveSessionState({ ...sessionState, activePresetId: id });
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(CanvasRenderer.getLastLayout()?.textBounds))).toBe(true);
  await expect(page.locator('#input-title-tpl')).toHaveValue('旧工程文字');
  await expect(page.locator('#info-toggle')).toBeChecked();
});

test('instant paper uses separate brand and format filters and can be searched by either name', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(photo);
  await expect(page.locator('#btn-export-single')).toBeEnabled();
  const mobile = testInfo.project.name === 'mobile';
  if (mobile) await page.locator('.mobile-nav-tab[data-panel="presets"]').tap();
  const categories = page.getByRole('group', { name: '预设分类' });
  const formats = page.getByRole('group', { name: '相纸规格' });
  const grid = page.locator('#preset-grid');
  const instax = categories.getByRole('button', { name: '拍立得', exact: true });
  const polaroid = categories.getByRole('button', { name: '宝丽来', exact: true });

  await instax.click();
  await expect(instax).toHaveAttribute('aria-pressed', 'true');
  await expect(formats.getByRole('button').filter({ hasText: /Mini|Square|Wide/ })).toHaveCount(3);
  await expect(grid.locator('[data-id^="polaroid-"]')).toHaveCount(0);
  await formats.getByRole('button', { name: 'Mini', exact: true }).click();
  await expect(grid.locator('[data-id="instax-mini"]')).toBeVisible();
  await expect(grid.locator('[data-id="instax-mini-black"]')).toBeVisible();
  await expect(grid.locator('[data-id="instax-mini-lavender"]')).toBeAttached();
  await expect(grid.locator('[data-id="instax-mini-rainbow"]')).toBeAttached();
  await formats.getByRole('button', { name: 'Wide' }).click();
  const metallic = grid.locator('[data-id="instax-wide-brushed-metallics"]');
  await expect(metallic.locator('image[href^="data:image/png"]')).toHaveCount(1);
  await expect(grid.locator('[data-id="instax-wide"] image[href^="data:image/png"]')).toHaveCount(1);
  await metallic.click();
  await expect(metallic).toHaveClass(/active/);
  await expect(grid.locator('.preset-card')).toHaveCount(3);

  await polaroid.click();
  await formats.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(grid.locator('[data-id^="instax-"]')).toHaveCount(0);
  await expect(grid.locator('.preset-card')).toHaveCount(4);
  await grid.locator('[data-id="polaroid-go-gradient-warm"]').click();
  await expect.poll(() => page.locator('#canvas-preview').evaluate(canvas => canvas.width / canvas.height)).toBeCloseTo(53.9 / 66.6, 2);

  if (mobile) {
    const canvas = await page.locator('#canvas-preview').boundingBox();
    const dock = await page.locator('#panel-left').boundingBox();
    expect(canvas.y + canvas.height).toBeLessThanOrEqual(dock.y + 1);
    await page.locator('#btn-mobile-preset-tools').tap();
  }
  await categories.getByRole('button', { name: '全部', exact: true }).click();
  await page.locator('#preset-search').fill('宝丽莱 retinex');
  await expect(grid.locator('.preset-card')).toHaveCount(1);
  await expect(grid.locator('[data-id="polaroid-classic-retinex"] svg circle').first()).toBeVisible();
  await page.locator('#preset-search').fill('instax square white marble');
  await expect(grid.locator('.preset-card')).toHaveCount(1);
  await expect(grid.locator('[data-id="instax-sq-white-marble"]')).toBeVisible();
});

test('round openings, paper colors and textures are rendered into full-size exports', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const file = new File(['<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect width="700" height="500" fill="#315837"/></svg>'], 'test.svg', { type: 'image/svg+xml' });
    const preset = id => PRESETS.find(p => p.id === id);
    const render = (id, borderOverrides) => CanvasRenderer.render(file, preset(id), { borderOverrides }, 790);
    const sample = (canvas, x, y) => Array.from(canvas.getContext('2d').getImageData(x, y, 1, 1).data);
    const bottomTexture = canvas => {
      const pixels = canvas.getContext('2d').getImageData(
        Math.floor(canvas.width * .3), Math.floor(canvas.height * .9), 100, 16,
      ).data;
      return new Set(pixels.filter((_, index) => index % 4 === 0)).size;
    };
    const round = await render('polaroid-classic-round');
    const gold = await render('polaroid-classic-golden-moments');
    const solid = await render('polaroid-classic-golden-moments', { color: '#11bb22', backgroundMode: 'solid' });
    const restored = await render('polaroid-classic-golden-moments', { backgroundMode: 'instant' });
    const marble = await render('instax-sq-white-marble');
    const instax = await render('instax-mini');
    const stone = await render('instax-mini-stone-gray');
    const legacyStone = await render('instax-mini-stone-gray', {
      instant: { ...preset('instax-mini-stone-gray').border.instant, pattern: 'metal' },
    });
    const png = await CanvasRenderer.canvasToBlob(round, 'png');
    return {
      dimensions: [round.width, round.height], center: sample(round, 440, 440), corner: sample(round, 55, 60),
      paperTones: [instax, stone].map(bottomTexture),
      legacyStoneMatches: legacyStone.toDataURL() === stone.toDataURL(),
      gold: [sample(gold, 0, 0), sample(gold, 800, 1040)], solid: sample(solid, 0, 0),
      restored: sample(restored, 0, 0), marbleHasPattern: marble.toDataURL() !== (await render('instax-sq-white-marble', { backgroundMode: 'solid' })).toDataURL(),
      signature: [...new Uint8Array(await png.slice(0, 8).arrayBuffer())],
    };
  });
  expect(result.dimensions).toEqual([880, 1070]);
  expect(result.center).toEqual([49, 88, 55, 255]);
  expect(result.corner[0]).toBeGreaterThan(225);
  expect(result.paperTones[0]).toBeGreaterThan(4);
  expect(result.paperTones[1]).toBeGreaterThan(result.paperTones[0]);
  expect(result.legacyStoneMatches).toBe(true);
  expect(result.gold[0]).not.toEqual(result.gold[1]);
  expect(result.restored).toEqual(result.gold[0]);
  expect(result.solid).toEqual([17, 187, 34, 255]);
  expect(result.marbleHasPattern).toBe(true);
  expect(result.signature).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
});

test('white stocks have distinct seal profiles and preserve the paper silhouette in PNG', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async ({ name, buffer, mimeType }) => {
    const file = new File([new Uint8Array(buffer.data)], name, { type: mimeType });
    const classic = PRESETS.find(preset => preset.id === 'polaroid-classic');
    const mini = PRESETS.find(preset => preset.id === 'instax-mini');
    const { canvas, layout } = await CanvasRenderer.renderPreview(file, mini, {}, 1800);
    const png = await CanvasRenderer.canvasToBlob(canvas, 'png');
    const image = await createImageBitmap(png);
    const decoded = document.createElement('canvas');
    decoded.width = image.width;
    decoded.height = image.height;
    const ctx = decoded.getContext('2d');
    ctx.drawImage(image, 0, 0);
    image.close();
    const pixel = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    const rowTone = (x, y) => {
      const values = ctx.getImageData(x, y, 100, 6).data.filter((_, i) => i % 4 === 0);
      return values.reduce((a, b) => a + b, 0) / values.length;
    };
    const windowBottom = layout.bTop + layout.photoH;
    const beforeSeam = rowTone(layout.bLeft * 2, windowBottom + 24);
    const afterSeam = rowTone(layout.bLeft * 2, windowBottom + 150);
    const matte = await CanvasRenderer.render(file, mini, {}, 1800, { matte: true });
    const classicPreview = await CanvasRenderer.renderPreview(file, classic, {}, 1800);
    const savedMini = { ...mini, border: { ...mini.border, color: '#E8E8E8', bottom: .32 } };
    const upgraded = InstantFrames.upgradeWhitePaper(savedMini, mini);
    return {
      miniAspect: canvas.width / canvas.height, classicAspect: classicPreview.canvas.width / classicPreview.canvas.height,
      miniBottom: layout.bBottom / canvas.height,
      corner: pixel(0, canvas.height - 1), edge: pixel(0, canvas.height - 50),
      matteCorner: Array.from(matte.getContext('2d').getImageData(0, matte.height - 1, 1, 1).data),
      beforeSeam, afterSeam, savedMiniColor: upgraded.border.color, savedMiniBottom: upgraded.border.bottom,
    };
  }, { ...photo, buffer: photo.buffer.toJSON() });
  expect(result.miniAspect).toBeCloseTo(54 / 86, 3);
  expect(result.miniBottom).toBeCloseTo(17 / 86, 3);
  expect(result.classicAspect).toBeCloseTo(88.47 / 107.52, 3);
  expect(result.corner[3]).toBe(0);
  expect(result.edge[3]).toBe(255);
  expect(result.matteCorner).toEqual([255, 255, 255, 255]);
  expect(result.afterSeam).toBeGreaterThan(243);
  expect(Math.abs(result.afterSeam - result.beforeSeam)).toBeLessThan(4);
  expect(result.savedMiniColor).toBe('#FAFAFA');
  expect(result.savedMiniBottom).toBe(.32);
});

test('opening the instant-paper catalog keeps old edits and exposes the new built-in presets', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(photo);
  await expect.poll(() => page.evaluate(async () => {
    const { jobs, sessionState } = await SessionStore.restoreSession();
    return jobs.length === 1 && Boolean(sessionState?.projectPresets?.length);
  })).toBe(true);
  await page.evaluate(async () => {
    const { sessionState } = await SessionStore.restoreSession();
    const stock = PRESETS.find(p => p.id === 'polaroid-classic');
    await SessionStore.saveSessionState({
      ...sessionState,
      projectPresets: [
        PRESETS.find(p => p.id === '135-h'),
        {
          ...stock, name: '旧工程白框', instantFormat: undefined, category: 'film',
          thumb: { photoRatio: 1, orientation: 'square' },
          border: { ...stock.border, bottom: .31, color: '#FAF8F4', radius: .010, instant: undefined },
          infoBar: { ...stock.infoBar, subtitleTemplate: '{date}' },
        },
      ],
    });
  });
  await page.reload();
  await expect(page.locator('#btn-export-single')).toBeEnabled();
  if (testInfo.project.name === 'mobile') await page.locator('.mobile-nav-tab[data-panel="presets"]').tap();
  await page.locator('[data-cat="polaroid"]').click();
  await expect(page.locator('[data-id="polaroid-classic"] .preset-name')).toHaveText('旧工程白框');
  await expect(page.locator('[data-id="polaroid-classic-golden-moments"]')).toBeAttached();
  await page.locator('[data-id="polaroid-classic"]').click();
  await expect.poll(() => page.evaluate(() => CanvasRenderer.getLastLayout().bBottom / CanvasRenderer.getLastLayout().shorter)).toBeCloseTo(.31, 2);
  await expect(page.locator('#border-color')).toHaveValue('#f6f6f6');
  await expect(page.locator('#input-subtitle-tpl')).toHaveValue('{camera} / {film} · {date}');
});
