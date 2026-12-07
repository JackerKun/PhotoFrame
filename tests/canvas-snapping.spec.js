const { test, expect } = require('@playwright/test');
const path = require('node:path');

const sample = path.join(__dirname, '../docs/screenshots/demo-photo.jpg');

async function start(page) {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(sample);
  await expect.poll(() => page.evaluate(() => !!CanvasRenderer.getLastLayout())).toBe(true);
}

async function drag(page, mobile, from, to, during) {
  if (mobile) {
    const touch = await page.context().newCDPSession(page);
    try {
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});
      await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[to]});
      await during();
    } finally {
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await touch.detach();
    }
  } else {
    await page.mouse.move(from.x,from.y);
    await page.mouse.down();
    try {
      await page.mouse.move(to.x,to.y,{steps:4});
      await during();
    } finally { await page.mouse.up(); }
  }
}

const center = box => ({x:box.x + box.width/2,y:box.y + box.height/2});

for (const kind of ['sticker','map']) {
  test(kind + ' snaps on the canvas with live guides and can move freely', async ({page},testInfo) => {
    const mobile = testInfo.project.name === 'mobile';
    await start(page);
    const stickersTab = page.locator(mobile ? '.mobile-nav-tab[data-panel="stickers"]' : '.panel-tab[data-tab="stickers"]');
    await stickersTab.click();
    if (kind === 'map') {
      await page.getByRole('button',{name:'地图叠层',exact:true}).click();
      await page.getByRole('button',{name:'试用 Val di Funes'}).click();
    } else {
      await page.locator('#sticker-search').fill('Pentax');
      await page.locator('[data-sticker-id="camera-real-pentax-6x7"]').click();
    }
    const magnet = page.locator('#btn-sticker-snap');
    await expect(magnet).toHaveAttribute('aria-pressed','true');
    const rotation = page.locator('#sticker-rotation');
    await rotation.fill('34');
    if (mobile) await page.locator('#btn-close-mobile-panel').tap();

    const canvas = page.locator('#canvas-preview'), handle = page.locator('#sticker-transform-handle');
    const guides = page.locator('#sticker-snap-guides');
    await expect(handle).toBeVisible();
    const box = await canvas.boundingBox();
    await expect.poll(async () => Math.abs(center(await handle.boundingBox()).y - (box.y + box.height*(kind === 'map' ? .3 : .5)))).toBeLessThan(1);
    const expected = kind === 'map' ? center(box) : {x:box.x + box.width/3,y:box.y + box.height/3};
    const from = center(await handle.boundingBox());
    await drag(page,mobile,from,{x:expected.x+1,y:expected.y},async () => {
      await expect(guides.locator('[data-axis=x]')).toBeVisible();
      await expect(guides.locator('[data-axis=y]')).toBeVisible();
      const actual = center(await handle.boundingBox());
      expect(Math.abs(actual.x-expected.x)).toBeLessThan(.75);
      expect(Math.abs(actual.y-expected.y)).toBeLessThan(.75);
      await page.screenshot({path:testInfo.outputPath(kind+'-aligned.png')});
    });
    await expect(guides).toBeHidden();

    if (mobile) await stickersTab.tap();
    await magnet.click();
    await expect(page.locator('#btn-frame-snap')).toHaveAttribute('aria-pressed','false');
    await expect(page.locator('#carousel-snap')).not.toBeChecked();
    if (mobile) await page.locator('#btn-close-mobile-panel').tap();
    const frame = await canvas.boundingBox();
    const fraction = kind === 'map' ? 1/3 : .5;
    const free = {x:frame.x+frame.width*fraction+3, y:frame.y+frame.height*fraction+3};
    await drag(page,mobile,center(await handle.boundingBox()),free,async () => {
      await expect(guides.locator('span:visible')).toHaveCount(0);
      const actual = center(await handle.boundingBox());
      expect(Math.abs(actual.x-free.x)).toBeLessThan(1.5);
      expect(Math.abs(actual.y-free.y)).toBeLessThan(1.5);
    });
    await expect(guides).toBeHidden();
    const saved = () => page.evaluate(async () => (await SessionStore.restoreSession()).jobs[0]?.stickers?.[0]);
    await expect.poll(async () => (await saved())?.x).toBeCloseTo((free.x-frame.x)/frame.width,2);
    if (kind === 'sticker' && !mobile) {
      const original = await handle.boundingBox();
      await page.locator('#btn-sticker-duplicate').click();
      await magnet.click();
      const copy = await handle.boundingBox();
      const targetX = original.x + original.width;
      await drag(page,false,center(copy),{x:targetX+copy.width/2+.5,y:center(original).y},async () => {
        const guide = await guides.locator('[data-axis=x]').boundingBox();
        expect(Math.abs(guide.x-targetX)).toBeLessThan(1);
        expect(Math.abs((await handle.boundingBox()).x-targetX)).toBeLessThan(1);
      });
      await page.keyboard.down('Alt');
      try {
        await drag(page,false,center(await handle.boundingBox()),free,async () => {
          await expect(guides.locator('span:visible')).toHaveCount(0);
          expect(Math.abs(center(await handle.boundingBox()).x-free.x)).toBeLessThan(1.5);
        });
      } finally { await page.keyboard.up('Alt'); }
      await expect(magnet).toHaveAttribute('aria-pressed','true');
    }
  });
}

test('selecting the border enables its handles and a tap inside selects the photo', async ({page}, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await start(page);
  const canvas = page.locator('#canvas-preview');
  const box = await canvas.boundingBox();
  const click = (el,opts) => mobile ? el.tap(opts) : el.click(opts);
  await click(canvas,{position:{x:box.width*.2,y:box.height*.97}});
  const overlay = page.locator('#border-resize-overlay');
  await expect(overlay).toBeVisible();
  const edge = page.locator('.br-outer[data-corner="r"]');
  await expect(edge).toHaveCSS('cursor','ew-resize');
  const startEdge = center(await edge.boundingBox());
  await drag(page,mobile,startEdge,{x:startEdge.x-10,y:startEdge.y},async () => {
    expect(Math.abs(center(await edge.boundingBox()).x-startEdge.x)).toBeGreaterThan(3);
  });
  const mover = page.locator('#frame-photo-mover');
  await click(mover);
  await expect(overlay).toBeHidden();
  await expect(page.locator('[data-layer-key=photo]')).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await page.evaluate(() => CanvasRenderer.getLastLayout().canvasW/CanvasRenderer.getLastLayout().canvasH)) - box.width/box.height).toBeCloseTo(0,2);
  if (mobile) await page.locator('.mobile-nav-tab[data-panel=layers]').tap();
  await click(page.locator('[data-layer-key=border]'));
  await expect(overlay).toBeVisible();
  await expect(page.locator('[data-layer-key=border]')).toHaveAttribute('aria-pressed','true');
});

for (const inLayout of [false,true]) {
  test('inner and outer edges and photo movement in ' + (inLayout ? 'a layout' : 'a single frame'), async ({page},testInfo) => {
    const mobile = testInfo.project.name === 'mobile';
    await start(page);
    if (inLayout) {
      await page.locator('#carousel-text').click();
      await expect(page.locator('#layout-property-name')).toHaveText('文字属性');
    }
    await page.locator(mobile ? '.mobile-nav-tab[data-panel="border"]' : '.panel-tab[data-tab="border"]').click();
    const overlay = page.locator('#border-resize-overlay');
    await expect(overlay).toBeVisible();
    const saved = () => page.evaluate(async () => (await SessionStore.restoreSession()).jobs[0]?.frameLayout);
    const side = type => overlay.locator('.br-line[data-type="'+type+'"][data-line="right"]');
    async function dragSide(type, offset) {
      const edge = side(type);
      await expect(edge).toHaveCSS('cursor','ew-resize');
      const from = await edge.boundingBox();
      const at = {x:center(from).x,y:from.y + from.height*.3};
      const to = {x:at.x + offset,y:at.y};
      await drag(page,mobile,at,to,async () => {
        await expect.poll(async () => Math.abs(center(await edge.boundingBox()).x - at.x)).toBeGreaterThan(3);
      });
    }
    await dragSide('inner',-28);
    await expect.poll(saved).toBeTruthy();
    const inner = await saved();
    await dragSide('outer',-14);
    await expect.poll(async () => (await saved()).canvasW).toBeLessThan(inner.canvasW);
    const outer = await saved();
    expect(outer.photoW).toBeCloseTo(inner.photoW);
    const mover = overlay.locator('#frame-photo-mover');
    const at = center(await mover.boundingBox());
    await drag(page,mobile,at,{x:at.x+15,y:at.y+12},async () => {
      await expect(mover).toHaveClass(/dragging/);
    });
    await expect.poll(async () => (await saved()).photoX).toBeGreaterThan(outer.photoX);
    const moved = await saved();
    expect(moved.canvasW).toBeCloseTo(outer.canvasW);
    expect(moved.photoW).toBeCloseTo(outer.photoW);
    const toolbar = page.locator(mobile ? '.preview-toolbar' : '#editor-tool-dock');
    const toggle = toolbar.getByRole('button',{name:'调整内外框',exact:true});
    await expect(toggle).toHaveAttribute('aria-pressed','true');
    const position = await toggle.boundingBox();
    await page.locator('#btn-frame-done').click();
    await expect(overlay).toBeHidden();
    await expect(toggle).toBeInViewport();
    await expect(toggle).toHaveAttribute('aria-pressed','false');
    if (!mobile) {
      await expect(toolbar.locator('#btn-text-pos + #btn-border-resize')).toHaveCount(1);
      const next = await toggle.boundingBox();
      expect(Math.abs(position.x-next.x)).toBeLessThan(1);
      expect(Math.abs(position.y-next.y)).toBeLessThan(1);
    }
    await toggle.click();
    await expect(overlay).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed','true');
    await expect(side('outer')).toBeVisible();
    await expect(side('inner')).toBeVisible();
    const photoArea = await mover.boundingBox(), outside = await page.locator('#canvas-preview').boundingBox();
    expect((photoArea.x-outside.x)/outside.width).toBeCloseTo(moved.photoX/moved.canvasW,2);
    expect(photoArea.width/outside.width).toBeCloseTo(moved.photoW/moved.canvasW,2);
    await page.locator('#btn-frame-done').click();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await saved()).photoX).toBeCloseTo(outer.photoX);
    if (inLayout) {
      await expect(page.locator('.workspace')).toHaveClass(/layout-editing/);
      await expect(page.locator('#layout-property-name')).toHaveText('照片属性');
      await expect(page.locator('#editor-layer-rows')).toContainText('输入文字');
      await expect(page.locator('#layout-pages [aria-pressed=true]')).toHaveText('第 1 页');
    }
  });
}
