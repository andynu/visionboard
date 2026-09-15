const { test, expect } = require('@playwright/test');

// Crop mode tests drive the overlay with real pointer and keyboard input.
// Saving is stubbed so the tracked main canvas fixture is never written.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(
    () => window.currentCanvas && window.canvas && window.imageCrop && window.cropEditor &&
      window.currentCanvas.elements.some(e => e.type === 'image' && document.getElementById(e.id)),
    { timeout: 10000 }
  );
  await page.evaluate(() => {
    window.canvasCore.scheduleAutoSave = () => {};
    window.canvasCore.saveCanvas = async () => {};
  });
});

// Frame the first image so its crop handles are on screen; returns its id.
async function focusFirstImage(page) {
  return page.evaluate(() => {
    const data = window.currentCanvas.elements.find(e => e.type === 'image');
    const pad = Math.max(data.width, data.height) * 0.3;
    window.canvas.viewbox(data.x - pad, data.y - pad, data.width + pad * 2, data.height + pad * 2);
    return data.id;
  });
}

async function enterCropMode(page, id) {
  return page.evaluate((elementId) => {
    return window.cropEditor.enter(window.SVG.adopt(document.getElementById(elementId)));
  }, id);
}

async function setCrop(page, id, crop) {
  await page.evaluate(([elementId, value]) => {
    window.imageCrop.setCrop(window.SVG.adopt(document.getElementById(elementId)), value, false);
  }, [id, crop]);
}

// Drag a crop handle by a screen-pixel offset; returns that offset in percent of the image.
async function dragHandle(page, id, handle, dxPx, dyPx) {
  const box = await page.locator(`.crop-overlay [data-crop-handle="${handle}"]`).boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dxPx, cy + dyPx, { steps: 5 });
  await page.mouse.up();

  return page.evaluate(([elementId, dx, dy]) => {
    const el = window.SVG.adopt(document.getElementById(elementId));
    const unitsPerPx = 1 / window.canvas.node.getScreenCTM().a;
    return { dx: (dx * unitsPerPx / el.width()) * 100, dy: (dy * unitsPerPx / el.height()) * 100 };
  }, [id, dxPx, dyPx]);
}

async function storedCrop(page, id) {
  return page.evaluate((elementId) => {
    return window.currentCanvas.elements.find(e => e.id === elementId).crop ?? null;
  }, id);
}

async function openContextMenuOn(page, id) {
  await page.evaluate((elementId) => {
    const node = document.getElementById(elementId);
    const rect = node.getBoundingClientRect();
    node.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    }));
  }, id);
}

test.describe('crop mode', () => {
  test('the Crop menu item shows the whole image with handles and a toolbar', async ({ page }) => {
    const id = await focusFirstImage(page);
    await setCrop(page, id, { top: 10, right: 5, bottom: 15, left: 2 });

    await openContextMenuOn(page, id);
    await page.locator('#context-menu').getByText('Crop', { exact: true }).click();

    await expect(page.locator('.crop-overlay')).toHaveCount(1);
    await expect(page.locator('.crop-overlay [data-crop-handle]')).toHaveCount(9);
    await expect(page.locator('.crop-toolbar')).toBeVisible();
    // The clip is lifted so the cropped-away area can be seen and dragged back.
    const clip = await page.evaluate((elementId) => document.getElementById(elementId).style.clipPath, id);
    expect(clip).toBe('');
  });

  test('crop handles are drawn above the dimmed area so their outer halves can be grabbed', async ({ page }) => {
    const id = await focusFirstImage(page);
    await setCrop(page, id, { top: 10, right: 5, bottom: 15, left: 2 });
    await enterCropMode(page, id);

    const covered = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('.crop-overlay [data-crop-handle]'))
        .filter(node => node.getAttribute('data-crop-handle') !== 'move')
        .flatMap(node => {
          const r = node.getBoundingClientRect();
          const handle = node.getAttribute('data-crop-handle');
          return [[r.left + 1, r.top + 1], [r.right - 1, r.bottom - 1]].map(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return { handle, hit: hit ? hit.getAttribute('data-crop-handle') : null };
          });
        })
        .filter(({ handle, hit }) => hit !== handle);
    });

    expect(covered).toEqual([]);
  });

  test('dragging a handle and pressing Apply crops the image as one undo step', async ({ page }) => {
    const id = await focusFirstImage(page);
    await enterCropMode(page, id);

    const moved = await dragHandle(page, id, 'w', 60, 0);
    await page.locator('.crop-toolbar').getByRole('button', { name: 'Apply' }).click();

    const crop = await storedCrop(page, id);
    expect(crop.left).toBeGreaterThan(moved.dx - 1);
    expect(crop.left).toBeLessThan(moved.dx + 1);
    expect(crop.top).toBe(0);
    await expect(page.locator('.crop-overlay')).toHaveCount(0);
    await expect(page.locator('.crop-toolbar')).toHaveCount(0);

    const clip = await page.evaluate((elementId) => document.getElementById(elementId).style.clipPath, id);
    expect(clip).toContain('inset(');

    const undone = await page.evaluate(async (elementId) => {
      const canUndo = window.undoRedoManager.canUndo();
      await window.undoRedoManager.undo();
      return { canUndo, crop: window.currentCanvas.elements.find(e => e.id === elementId).crop ?? null };
    }, id);
    expect(undone.canUndo).toBe(true);
    expect(undone.crop).toBeNull();
  });

  test('Escape cancels without changing the crop or recording undo', async ({ page }) => {
    const id = await focusFirstImage(page);
    await setCrop(page, id, { top: 10, right: 5, bottom: 15, left: 2 });
    await enterCropMode(page, id);

    await dragHandle(page, id, 'se', -40, -40);
    await page.keyboard.press('Escape');

    expect(await storedCrop(page, id)).toEqual({ top: 10, right: 5, bottom: 15, left: 2 });
    const state = await page.evaluate((elementId) => ({
      clip: document.getElementById(elementId).style.clipPath,
      canUndo: window.undoRedoManager.canUndo(),
      active: window.cropEditor.isActive(),
    }), id);
    expect(state.clip).toBe('inset(10% 5% 15% 2%)');
    expect(state.canUndo).toBe(false);
    expect(state.active).toBe(false);
    await expect(page.locator('.crop-overlay')).toHaveCount(0);
  });

  test('Enter applies the crop', async ({ page }) => {
    const id = await focusFirstImage(page);
    await enterCropMode(page, id);

    const moved = await dragHandle(page, id, 'n', 0, 40);
    await page.keyboard.press('Enter');

    const crop = await storedCrop(page, id);
    expect(crop.top).toBeGreaterThan(moved.dy - 1);
    expect(crop.top).toBeLessThan(moved.dy + 1);
    await expect(page.locator('.crop-overlay')).toHaveCount(0);
  });

  test('pressing outside the overlay applies the crop', async ({ page }) => {
    const id = await focusFirstImage(page);
    await enterCropMode(page, id);
    await dragHandle(page, id, 'e', -50, 0);

    const canvasBox = await page.locator('#canvas').boundingBox();
    await page.mouse.click(canvasBox.x + canvasBox.width - 5, canvasBox.y + canvasBox.height - 5);

    const crop = await storedCrop(page, id);
    expect(crop.right).toBeGreaterThan(0);
    await expect(page.locator('.crop-overlay')).toHaveCount(0);
  });

  test('Delete in crop mode does not delete the image', async ({ page }) => {
    const id = await focusFirstImage(page);
    await enterCropMode(page, id);

    await page.keyboard.press('Delete');
    await page.keyboard.press('Backspace');

    const exists = await page.evaluate((elementId) => ({
      inDom: !!document.getElementById(elementId),
      inData: window.currentCanvas.elements.some(e => e.id === elementId),
    }), id);
    expect(exists).toEqual({ inDom: true, inData: true });
    await page.keyboard.press('Escape');
  });

  test('C enters crop mode for a single selected image', async ({ page }) => {
    const id = await focusFirstImage(page);
    await page.evaluate((elementId) => {
      window.selectionAPI.clearSelection();
      window.selectionAPI.selectElement(window.SVG.adopt(document.getElementById(elementId)), window.canvas);
    }, id);

    await page.keyboard.press('c');

    await expect(page.locator('.crop-overlay')).toHaveCount(1);
  });

  test('a locked image does not enter crop mode', async ({ page }) => {
    const id = await focusFirstImage(page);
    const entered = await page.evaluate((elementId) => {
      const el = window.SVG.adopt(document.getElementById(elementId));
      const data = el.data('elementData');
      data.locked = true;
      el.data('elementData', data);
      return window.cropEditor.enter(el);
    }, id);

    expect(entered).toBe(false);
    await expect(page.locator('.crop-overlay')).toHaveCount(0);
  });

  test('on a flipped image the on-screen left edge crops the stored right inset', async ({ page }) => {
    const id = await focusFirstImage(page);
    await page.evaluate((elementId) => {
      window.selectionAPI.clearSelection();
      window.selectionAPI.selectElement(window.SVG.adopt(document.getElementById(elementId)), window.canvas);
      window.transform.flipSelectedHorizontal();
    }, id);
    await enterCropMode(page, id);

    const moved = await dragHandle(page, id, 'w', 60, 0);
    await page.keyboard.press('Enter');

    const crop = await storedCrop(page, id);
    expect(crop.left).toBe(0);
    expect(crop.right).toBeGreaterThan(moved.dx - 1);
    expect(crop.right).toBeLessThan(moved.dx + 1);

    // The outline still sits on the on-screen visible area.
    const r = await page.evaluate((elementId) => {
      const el = window.SVG.adopt(document.getElementById(elementId));
      return { x: el.x(), w: el.width(), outline: el._selectionRect.bbox() };
    }, id);
    expect(r.outline.x).toBeCloseTo(r.x + (r.w * crop.right) / 100, 3);
  });

  test('Remove Crop in the context menu shows the whole image again', async ({ page }) => {
    const id = await focusFirstImage(page);
    await setCrop(page, id, { top: 10, right: 5, bottom: 15, left: 2 });

    await openContextMenuOn(page, id);
    await page.locator('#context-menu').getByText('Remove Crop', { exact: true }).click();

    expect(await storedCrop(page, id)).toBeNull();
    const clip = await page.evaluate((elementId) => document.getElementById(elementId).style.clipPath, id);
    expect(clip).toBe('');
  });
});
