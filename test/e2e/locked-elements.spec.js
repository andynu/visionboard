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
