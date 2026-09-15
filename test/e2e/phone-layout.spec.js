const { test, expect } = require('@playwright/test');

// Phone portrait under Chromium mobile emulation. Emulation widens the layout
// viewport to fit anything that overflows the page, which carries fixed-position
// UI past the visible screen, so the checks compare against the device size and
// not window.innerWidth. Writes are answered in the browser so the tracked
// canvas fixtures are never touched.
const PHONE = { width: 390, height: 844 };

test.use({ viewport: PHONE, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => (route.request().method() === 'GET'
    ? route.continue()
    : route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })));
  await page.goto('/');
  await page.waitForFunction(
    () => window.currentCanvas && window.canvas && window.SVG && window.keyboardHelp &&
      window.currentCanvas.elements.some(e => e.type === 'image' && document.getElementById(e.id)),
    { timeout: 10000 }
  );
  await page.evaluate(() => {
    window.canvasCore.scheduleAutoSave = () => {};
    window.canvasCore.saveCanvas = async () => {};
  });
});

function onScreen(box) {
  return box.left >= 0 && box.top >= 0 && box.right <= PHONE.width && box.bottom <= PHONE.height;
}

// Bounding box once the element's open transition or animation has finished.
async function settledBox(page, selector) {
  await page.waitForFunction((sel) => {
    const node = document.querySelector(sel);
    return node && node.getAnimations().length === 0;
  }, selector);
  return page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }, selector);
}

// Zooms into the first image until it covers the whole canvas area, so the
// bottom-right corner of the screen is over that image. Returns the image id.
async function fillCanvasWithFirstImage(page) {
  const id = await page.evaluate(() => {
    const data = window.currentCanvas.elements.find(e => e.type === 'image');
    window.canvas.viewbox(data.x + data.width * 0.4, data.y + data.height * 0.4, data.width * 0.2, data.height * 0.2);
    return data.id;
  });
  const underCorner = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [PHONE.width - 4, PHONE.height - 4]);
  expect(underCorner).toBe(id);
  return id;
}

test.describe('phone portrait layout', () => {
  test('the page is no wider than the phone', async ({ page }) => {
    const size = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(size.innerWidth).toBe(PHONE.width);
    expect(size.scrollWidth).toBeLessThanOrEqual(PHONE.width);
  });

  test('every toolbar control is on screen and takes clicks', async ({ page }) => {
    // Checked in the page before any Playwright click, which would scroll a
    // clipped control into view and pass.
    const controls = await page.evaluate(() =>
      [...document.querySelectorAll('.toolbar button, .toolbar .current-color, .toolbar .color-swatch')].map((node) => {
        const r = node.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          id: node.id,
          left: r.left, top: r.top, right: r.right, bottom: r.bottom,
          disabled: node.disabled === true,
          hit: !!hit && node.contains(hit),
        };
      }));
    expect(controls.length).toBeGreaterThan(15);
    for (const control of controls) {
      expect(onScreen(control), `${control.id} is on screen`).toBe(true);
      // Disabled buttons ignore pointer events, so the hit test lands on the toolbar.
      if (!control.disabled) expect(control.hit, `${control.id} takes clicks`).toBe(true);
    }

    await page.locator('#help-btn').click();
    await expect(page.locator('#keyboard-help-overlay')).toHaveClass(/\bvisible\b/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#keyboard-help-overlay')).not.toHaveClass(/\bvisible\b/);
    // Last, because the open layers drawer covers the right end of the header.
    await page.locator('#layers-btn').click();
    await expect(page.locator('#layers-panel')).toHaveClass(/\bopen\b/);
  });

  test('the image context menu opened at the screen corner stays on screen', async ({ page }) => {
    await fillCanvasWithFirstImage(page);
    await page.mouse.click(PHONE.width - 4, PHONE.height - 4, { button: 'right' });

    const menu = page.locator('#context-menu');
    await expect(menu).toHaveClass(/\bvisible\b/);
    await expect(menu.getByText('Crop', { exact: true })).toHaveCount(1);
    expect(onScreen(await settledBox(page, '#context-menu'))).toBe(true);
  });

  test('the File menu opens on screen', async ({ page }) => {
    await page.locator('#file-menu-btn').click();

    await expect(page.locator('#file-menu')).toHaveClass(/\bvisible\b/);
    expect(onScreen(await settledBox(page, '#file-menu'))).toBe(true);
  });

  test('the element tooltip at the screen corner stays on screen', async ({ page }) => {
    await fillCanvasWithFirstImage(page);
    await page.mouse.move(PHONE.width / 2, PHONE.height / 2);
    await expect(page.locator('#element-tooltip')).toHaveClass(/\bvisible\b/);
    await page.mouse.move(PHONE.width - 4, PHONE.height - 4, { steps: 4 });

    expect(onScreen(await settledBox(page, '#element-tooltip'))).toBe(true);
  });

  test('the keyboard help overlay fits the screen', async ({ page }) => {
    await page.evaluate(() => window.keyboardHelp.show());

    expect(onScreen(await settledBox(page, '.keyboard-help-modal'))).toBe(true);
    const content = await page.evaluate(() => {
      const node = document.querySelector('.keyboard-help-content');
      return { clientWidth: node.clientWidth, scrollWidth: node.scrollWidth };
    });
    expect(content.scrollWidth).toBeLessThanOrEqual(content.clientWidth);
  });

  test('a toast shown over the open layers drawer stays on screen, below the header and beside the drawer', async ({ page }) => {
    await page.locator('#layers-btn').click();
    await expect(page.locator('#layers-panel')).toHaveClass(/\bopen\b/);
    const drawer = await settledBox(page, '#layers-panel');

    await page.evaluate(() => window.showNotification('Layer hidden', { timeout: 10000 }));
    await expect(page.locator('#autosave-notification')).toHaveClass(/\bshow\b/);
    const toast = await settledBox(page, '#autosave-notification');
    const header = await settledBox(page, '.header');

    expect(onScreen(toast)).toBe(true);
    expect(toast.top).toBeGreaterThanOrEqual(header.bottom);
    expect(toast.right).toBeLessThanOrEqual(drawer.left);
  });
});
