const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

// An upload goes through the real file input and imageAPI.upload, but the
// upload response is answered in the browser so no file reaches storage, and
// every other write is swallowed so the main canvas fixture is untouched.
const STORED_FILENAME = '00401287-b18f-47d2-bdc3-e49f0a12cfa1.png';
const PNG = fs.readFileSync(path.join(__dirname, '../fixtures/test-image.png'));

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fallback();
    if (new URL(request.url()).pathname === '/api/upload') {
      const originalName = request.postData().match(/filename="([^"]*)"/)[1];
      return route.fulfill({
        json: {
          filename: STORED_FILENAME,
          originalName,
          size: PNG.length,
          path: `/api/images/${STORED_FILENAME}`,
        },
      });
    }
    return route.fulfill({ json: {} });
  });

  await page.goto('/');
  await page.waitForFunction(
    () => window.currentCanvas && window.canvas && window.layersPanel && window.elementTooltip,
    { timeout: 10000 }
  );
});

async function uploadAs(page, fileName) {
  const existingIds = await page.evaluate(() => window.currentCanvas.elements.map(e => e.id));
  await page.setInputFiles('#file-input', { name: fileName, mimeType: 'image/png', buffer: PNG });
  const handle = await page.waitForFunction(
    (ids) => window.currentCanvas.elements.find(e => e.type === 'image' && !ids.includes(e.id)),
    existingIds,
    { timeout: 10000 }
  );
  return handle.jsonValue();
}

test.describe('uploaded images are named after the original file (visionboard-jf8)', () => {
  test('the new element, its Layers row and its hover tooltip carry the file name without the extension', async ({ page }) => {
    const element = await uploadAs(page, 'Sunset Beach.final.png');
    expect(element.name).toBe('Sunset Beach.final');

    await page.evaluate(() => window.layersPanel.open());
    await expect(page.locator(`.layer-item[data-element-id="${element.id}"] .layer-name`))
      .toHaveText('Sunset Beach.final');

    await page.evaluate((id) => {
      const svgElement = window.SVG.adopt(document.getElementById(id));
      window.elementTooltip.show(svgElement, { clientX: 200, clientY: 200 });
    }, element.id);
    await expect(page.locator('#element-tooltip .tooltip-extra')).toHaveText('Sunset Beach.final');
  });

  test('a file name containing markup shows as plain text in the Layers row', async ({ page }) => {
    const markup = '<img src=x onerror=window.__layerNameRan=1>';
    const element = await uploadAs(page, `${markup}.png`);

    await page.evaluate(() => window.layersPanel.open());
    const label = page.locator(`.layer-item[data-element-id="${element.id}"] .layer-name`);
    await expect(label).toHaveText(markup);
    await expect(label.locator('img')).toHaveCount(0);
    expect(await page.evaluate(() => window.__layerNameRan)).toBeUndefined();
  });
});
