const { test, expect } = require('@playwright/test');

// Locking goes through the Layers panel button and the lock shortcut's
// toggleLockSelected, the paths a user takes. Every API write is answered in
// the browser, so the main canvas fixture on disk is never changed.

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => (
    route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: {} })
  ));
  await page.goto('/');
  await page.waitForFunction(
    () => window.currentCanvas && window.canvas && window.layersPanel && window.selectionAPI && window.resizeAPI,
    { timeout: 10000 }
  );
});

const firstImageId = (page) => page.evaluate(() =>
  window.currentCanvas.elements.find(e => e.type === 'image').id);

const select = (page, id) => page.evaluate((elementId) => {
  window.selectionAPI.selectElement(window.SVG.adopt(document.getElementById(elementId)), window.canvas);
}, id);

// "opacity/pointer-events" for each of the element's four resize handles
const handleStates = (page, id) => page.evaluate((elementId) => {
  const el = window.SVG.adopt(document.getElementById(elementId));
  return window.resizeAPI.getResizeHandles(el)
    .map(h => `${h.node.style.opacity}/${h.node.style.pointerEvents}`);
}, id);

const SHOWN = Array(4).fill('1/all');
const HIDDEN = Array(4).fill('0/none');

async function clickLayerButton(page, id, button) {
  await page.evaluate(() => window.layersPanel.open());
  await page.locator(`.layer-item[data-element-id="${id}"] .${button}`).click();
}

test.describe('locked elements show no resize handles (visionboard-2cs)', () => {
  test('selecting an image locked from the Layers panel shows no handles', async ({ page }) => {
    const id = await firstImageId(page);
    await clickLayerButton(page, id, 'layer-lock');
    expect(await page.evaluate(() => window.selectionAPI.getSelectionCount())).toBe(0);

    await select(page, id);
    expect(await handleStates(page, id)).toEqual(HIDDEN);
  });

  test('locking the selected image hides its handles and unlocking shows them again', async ({ page }) => {
    const id = await firstImageId(page);
    await select(page, id);
    expect(await handleStates(page, id)).toEqual(SHOWN);

    await page.evaluate(() => window.layersPanel.toggleLockSelected());
    expect(await handleStates(page, id)).toEqual(HIDDEN);

    await page.evaluate(() => window.layersPanel.toggleLockSelected());
    expect(await handleStates(page, id)).toEqual(SHOWN);
  });
});

// Badge position relative to the top-left corner of the element (a folder's
// card rectangle), or null when no badge shows.
const badgeOffset = (page, id) => page.evaluate((elementId) => {
  const badge = document.getElementById(`lock-indicator-${elementId}`);
  if (!badge || getComputedStyle(badge).display === 'none') return null;
  const node = document.getElementById(elementId);
  const frame = node.tagName === 'g' ? node.querySelector('rect') : node;
  const corner = frame.getBoundingClientRect();
  const box = badge.getBoundingClientRect();
  return { dx: box.left - corner.left, dy: box.top - corner.top };
}, id);

const expectOffset = (offset, dx, dy, label) => {
  expect(offset, `${label}: badge shows`).not.toBeNull();
  expect(offset.dx, `${label}: x`).toBeCloseTo(dx, 0);
  expect(offset.dy, `${label}: y`).toBeCloseTo(dy, 0);
};

const badge = (page, id) => page.locator(`[id="lock-indicator-${id}"]`);
const element = (page, id) => page.locator(`[id="${id}"]`);

test.describe('locked elements show a lock badge (visionboard-2cs)', () => {
  test('locking from the Layers panel badges the image top-left corner, and unlocking removes the badge', async ({ page }) => {
    const id = await firstImageId(page);
    await clickLayerButton(page, id, 'layer-lock');
    await expect(badge(page, id)).toBeVisible();
    await expect(element(page, id)).toHaveClass(/\blocked\b/);
    expectOffset(await badgeOffset(page, id), 4, 4, 'locked');

    await clickLayerButton(page, id, 'layer-lock');
    await expect(badge(page, id)).toHaveCount(0);
    await expect(element(page, id)).not.toHaveClass(/\blocked\b/);
  });

  test('the badge follows the image through a zoom and a move, and hides with the layer', async ({ page }) => {
    const id = await firstImageId(page);
    await clickLayerButton(page, id, 'layer-lock');

    await page.evaluate(() => {
      const vb = window.canvas.viewbox();
      window.canvas.viewbox(vb.x, vb.y, vb.width / 2, vb.height / 2);
    });
    expectOffset(await badgeOffset(page, id), 4, 4, 'after zoom');

    // Moves that bypass the lock check still carry the badge along
    await page.evaluate((elementId) => {
      const el = window.SVG.adopt(document.getElementById(elementId));
      el.move(el.x() + 60, el.y() + 40);
    }, id);
    expectOffset(await badgeOffset(page, id), 4, 4, 'after move');

    await clickLayerButton(page, id, 'layer-visibility');
    await expect(badge(page, id)).toBeHidden();

    await clickLayerButton(page, id, 'layer-visibility');
    await expect(badge(page, id)).toBeVisible();
    expectOffset(await badgeOffset(page, id), 4, 4, 'shown again');
  });

  test('a locked image loaded with the canvas is badged, and deleting it removes the badge', async ({ page }) => {
    const id = await page.evaluate(async () => {
      const image = window.currentCanvas.elements.find(e => e.type === 'image');
      image.locked = true;
      await window.canvasCore.renderCanvas();
      return image.id;
    });
    await expect(badge(page, id)).toBeVisible();
    await expect(element(page, id)).toHaveClass(/\blocked\b/);
    expectOffset(await badgeOffset(page, id), 4, 4, 'loaded');

    await page.evaluate((elementId) => {
      window.selectionAPI.selectElement(window.SVG.adopt(document.getElementById(elementId)), window.canvas);
      window.canvasCore.deleteSelectedElement();
    }, id);
    await expect(badge(page, id)).toHaveCount(0);
  });

  test('the badge sits on the visible corner of a cropped image and on a folder card', async ({ page }) => {
    const { imageId, folderId } = await page.evaluate(() => {
      const image = window.currentCanvas.elements.find(e => e.type === 'image');
      image.crop = { top: 10, right: 0, bottom: 0, left: 20 };
      const el = window.SVG.adopt(document.getElementById(image.id));
      el.data('elementData', image);
      window.imageCrop.applyCrop(el, image);
      return { imageId: image.id, folderId: window.currentCanvas.elements.find(e => e.type === 'folder').id };
    });

    await clickLayerButton(page, imageId, 'layer-lock');
    // The visible corner, mapped from board units rather than read from the clipped image
    const cropped = await page.evaluate((elementId) => {
      const el = window.SVG.adopt(document.getElementById(elementId));
      const svg = window.canvas.node;
      const point = svg.createSVGPoint();
      point.x = el.x() + el.width() * 0.2;
      point.y = el.y() + el.height() * 0.1;
      const corner = point.matrixTransform(svg.getScreenCTM());
      const box = document.getElementById(`lock-indicator-${elementId}`).getBoundingClientRect();
      return { dx: box.left - corner.x, dy: box.top - corner.y };
    }, imageId);
    expectOffset(cropped, 4, 4, 'cropped image');

    await clickLayerButton(page, folderId, 'layer-lock');
    expectOffset(await badgeOffset(page, folderId), 4, 4, 'folder card');
  });
});
