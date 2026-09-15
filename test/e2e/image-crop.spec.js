const { test, expect } = require('@playwright/test');

// Image crop tests drive the real modules in the page. Saving is stubbed so
// the tracked main canvas fixture is never written; the load test uses a
// throwaway canvas created and deleted through the API.
//
// Crops use four distinct insets because CSSOM shortens inset() when opposite
// sides match, which would make string comparisons brittle.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(
    () => window.currentCanvas && window.canvas && window.imageCrop &&
      window.currentCanvas.elements.some(e => e.type === 'image' && document.getElementById(e.id)),
    { timeout: 10000 }
  );
  await page.evaluate(() => {
    window.canvasCore.scheduleAutoSave = () => {};
    window.canvasCore.saveCanvas = async () => {};
  });
});

test.describe('crop data', () => {
  test('setCrop stores the crop and clips the image with inset()', async ({ page }) => {
    const result = await page.evaluate(() => {
      const data = window.currentCanvas.elements.find(e => e.type === 'image');
      const el = window.SVG.adopt(document.getElementById(data.id));
      const changed = window.imageCrop.setCrop(el, { top: 10, right: 5, bottom: 15, left: 2 });
      return {
        changed,
        stored: window.currentCanvas.elements.find(e => e.id === data.id).crop,
        onElement: el.data('elementData').crop,
        clip: el.node.style.clipPath,
        width: el.width(),
        dataWidth: data.width,
      };
    });

    expect(result.changed).toBe(true);
    expect(result.stored).toEqual({ top: 10, right: 5, bottom: 15, left: 2 });
    expect(result.onElement).toEqual(result.stored);
    expect(result.clip).toBe('inset(10% 5% 15% 2%)');
    // Non-destructive: the element keeps its full size.
    expect(result.width).toBe(result.dataWidth);
  });

  test('undo removes a crop that was just applied', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const data = window.currentCanvas.elements.find(e => e.type === 'image');
      const el = window.SVG.adopt(document.getElementById(data.id));
      window.imageCrop.setCrop(el, { top: 10, right: 5, bottom: 15, left: 2 });
      await window.undoRedoManager.undo();
      return {
        crop: window.currentCanvas.elements.find(e => e.id === data.id).crop ?? null,
        clip: document.getElementById(data.id).style.clipPath,
      };
    });

    expect(result.crop).toBeNull();
    expect(result.clip).toBe('');
  });

  test('removing crops from several images is a single undo step', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const ids = window.currentCanvas.elements.filter(e => e.type === 'image').slice(0, 2).map(e => e.id);
      const els = ids.map(id => window.SVG.adopt(document.getElementById(id)));
      els.forEach(el => window.imageCrop.setCrop(el, { top: 1, right: 2, bottom: 3, left: 4 }, false));

      const removed = window.imageCrop.removeCropFromElements(els);
      const afterRemove = ids.map(id => window.currentCanvas.elements.find(e => e.id === id).crop ?? null);
      await window.undoRedoManager.undo();
      const afterUndo = ids.map(id => window.currentCanvas.elements.find(e => e.id === id).crop ?? null);
      return { removed, afterRemove, afterUndo };
    });

    expect(result.removed).toBe(2);
    expect(result.afterRemove).toEqual([null, null]);
    expect(result.afterUndo).toEqual([
      { top: 1, right: 2, bottom: 3, left: 4 },
      { top: 1, right: 2, bottom: 3, left: 4 },
    ]);
  });

  test('a saved crop is applied when its canvas loads', async ({ page, request }) => {
    const main = await (await request.get('/api/canvas/main')).json();
    const image = main.elements.find(e => e.type === 'image');
    const created = await (await request.post('/api/canvas', { data: { name: 'Crop load test' } })).json();

    try {
      const cropped = { ...image, id: 'element-croptest', crop: { top: 20, right: 4, bottom: 6, left: 30 } };
      const put = await request.put(`/api/canvas/${created.id}`, { data: { ...created, elements: [cropped] } });
      expect(put.ok()).toBe(true);

      const clip = await page.evaluate(async (id) => {
        await window.canvasCore.loadCanvas(id);
        return document.getElementById('element-croptest').style.clipPath;
      }, created.id);

      expect(clip).toBe('inset(20% 4% 6% 30%)');
    } finally {
      await request.delete(`/api/canvas/${created.id}`);
    }
  });

  test('pasting a cropped image keeps its crop', async ({ page }) => {
    const before = await page.evaluate(() => {
      const data = window.currentCanvas.elements.find(e => e.type === 'image');
      const el = window.SVG.adopt(document.getElementById(data.id));
      window.imageCrop.setCrop(el, { top: 10, right: 5, bottom: 15, left: 2 }, false);
      window.selectionAPI.clearSelection();
      window.selectionAPI.selectElement(el, window.canvas);
      window.clipboardManager.copy();
      const count = window.currentCanvas.elements.length;
      window.clipboardManager.paste();
      return { count };
    });

    await page.waitForFunction(
      (n) => window.currentCanvas.elements.length === n + 1,
      before.count,
      { timeout: 10000 }
    );

    const pasted = await page.evaluate(() => {
      const data = window.currentCanvas.elements[window.currentCanvas.elements.length - 1];
      return { crop: data.crop, clip: document.getElementById(data.id).style.clipPath };
    });

    expect(pasted.crop).toEqual({ top: 10, right: 5, bottom: 15, left: 2 });
    expect(pasted.clip).toBe('inset(10% 5% 15% 2%)');
  });
});

test.describe('cropped image geometry', () => {
  test('the selection outline and resize handles trace the visible area', async ({ page }) => {
    const r = await page.evaluate(() => {
      const data = window.currentCanvas.elements.find(e => e.type === 'image');
      const el = window.SVG.adopt(document.getElementById(data.id));
      window.selectionAPI.clearSelection();
      window.selectionAPI.selectElement(el, window.canvas);
      window.imageCrop.setCrop(el, { top: 10, right: 50, bottom: 20, left: 0 }, false);
      return {
        x: el.x(), y: el.y(), w: el.width(), h: el.height(),
        outline: el._selectionRect.bbox(),
        handles: window.resizeAPI.getResizeHandles(el).map(h => ({ cx: h.cx(), cy: h.cy(), r: h.attr('r') })),
      };
    });

    expect(r.outline.x).toBeCloseTo(r.x, 3);
    expect(r.outline.y).toBeCloseTo(r.y + r.h * 0.1, 3);
    expect(r.outline.width).toBeCloseTo(r.w * 0.5, 3);
    expect(r.outline.height).toBeCloseTo(r.h * 0.7, 3);
    // Handles are ordered nw, ne, sw, se and sit one handle radius outside each corner.
    const gap = r.handles[1].r;
    expect(gap).toBeGreaterThan(0);
    expect(r.handles[1].cx).toBeCloseTo(r.x + r.w * 0.5 + gap, 3);
    expect(r.handles[1].cy).toBeCloseTo(r.y + r.h * 0.1 - gap, 3);
    expect(r.handles[3].cy).toBeCloseTo(r.y + r.h * 0.8 + gap, 3);
  });

  test('flipping a cropped image moves the outline to the mirrored visible area', async ({ page }) => {
    const r = await page.evaluate(() => {
      const data = window.currentCanvas.elements.find(e => e.type === 'image');
      const el = window.SVG.adopt(document.getElementById(data.id));
      window.imageCrop.setCrop(el, { top: 0, right: 0, bottom: 0, left: 25 }, false);
      window.selectionAPI.clearSelection();
      window.selectionAPI.selectElement(el, window.canvas);
      const before = el._selectionRect.bbox();
      window.transform.flipSelectedHorizontal();
      const after = el._selectionRect.bbox();
      return { x: el.x(), w: el.width(), before, after };
    });

    expect(r.before.x).toBeCloseTo(r.x + r.w * 0.25, 3);
    expect(r.after.x).toBeCloseTo(r.x, 3);
    expect(r.after.width).toBeCloseTo(r.w * 0.75, 3);
  });

  test('resizing a cropped image keeps the opposite visible corner fixed', async ({ page }) => {
    const r = await page.evaluate(() => {
      const data = window.currentCanvas.elements.find(e => e.type === 'image');
      const el = window.SVG.adopt(document.getElementById(data.id));
      window.imageCrop.setCrop(el, { top: 10, right: 20, bottom: 30, left: 40 }, false);

      const start = () => ({ elementX: el.x(), elementY: el.y(), elementWidth: el.width(), elementHeight: el.height() });
      const visibleNW = () => ({ x: el.x() + el.width() * 0.4, y: el.y() + el.height() * 0.1 });
      const visibleSE = () => ({ x: el.x() + el.width() * 0.8, y: el.y() + el.height() * 0.7 });

      const startWidth = el.width();
      const nwBefore = visibleNW();
      window.resizeAPI.resizeElement(el, 'se', 60, 40, start());
      const nwAfter = visibleNW();
      const grownWidth = el.width();

      const seBefore = visibleSE();
      window.resizeAPI.resizeElement(el, 'nw', 30, 30, start());
      const seAfter = visibleSE();
      const shrunkWidth = el.width();

      return { startWidth, grownWidth, shrunkWidth, nwBefore, nwAfter, seBefore, seAfter };
    });

    expect(r.grownWidth).toBeGreaterThan(r.startWidth);
    expect(r.nwAfter.x).toBeCloseTo(r.nwBefore.x, 3);
    expect(r.nwAfter.y).toBeCloseTo(r.nwBefore.y, 3);

    expect(r.shrunkWidth).toBeLessThan(r.grownWidth);
    expect(r.seAfter.x).toBeCloseTo(r.seBefore.x, 3);
    expect(r.seAfter.y).toBeCloseTo(r.seBefore.y, 3);
  });
});
