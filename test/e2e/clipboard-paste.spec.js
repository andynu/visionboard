const { test, expect } = require('@playwright/test');

// Pasting an image from the system clipboard. WebKitGTK, the desktop app's webview on
// Linux, fires the paste event with an empty clipboardData for images, so the handler
// falls back to imageAPI.pasteFromClipboard(). The image API and canvas insert are
// replaced in the browser, so nothing reaches server/storage.

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) =>
    route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: {} })
  );
  await page.goto('/');
  await page.waitForFunction(() => window.currentCanvas && window.canvas && window.canvasCore && window.imageAPI, { timeout: 10000 });
  await page.evaluate(() => {
    window.calls = { native: 0, uploads: [], added: [], toasts: [] };
    window.nativeResult = { filename: 'native.png', originalName: 'pasted-image.png', size: 1, path: '/api/images/native.png' };
    window.imageAPI.pasteFromClipboard = async () => {
      window.calls.native++;
      if (window.nativeResult instanceof Error) throw window.nativeResult;
      return window.nativeResult;
    };
    window.imageAPI.upload = async (file) => {
      window.calls.uploads.push(file.type);
      return { filename: 'uploaded.png', originalName: file.name, size: file.size, path: '/api/images/uploaded.png' };
    };
    window.canvasCore.addImageFromFile = (fileInfo) => { window.calls.added.push(fileInfo.filename); };
    window.showNotification = (message, options = {}) => { window.calls.toasts.push([options.type || 'info', message]); };
  });
});

// Dispatches a paste the way a browser does, on the focused element.
const paste = (page, { image = false, target = 'body' } = {}) => page.evaluate(({ image, target }) => {
  const data = new DataTransfer();
  if (image) data.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' }));
  const el = target === 'body' ? document.body : document.querySelector(target);
  el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, { image, target });

const calls = (page) => page.evaluate(() => window.calls);

test.describe('pasting a clipboard image (visionboard-c9k)', () => {
  test('a paste with no image data reads the clipboard natively and adds the image', async ({ page }) => {
    await paste(page);

    await expect.poll(async () => (await calls(page)).added).toEqual(['native.png']);
    const seen = await calls(page);
    expect(seen.native).toBe(1);
    expect(seen.uploads).toEqual([]);
    expect(seen.toasts).toEqual([]);
  });

  test('a paste that carries image data uploads it and does not read the clipboard again', async ({ page }) => {
    await paste(page, { image: true });

    await expect.poll(async () => (await calls(page)).added).toEqual(['uploaded.png']);
    const seen = await calls(page);
    expect(seen.uploads).toEqual(['image/png']);
    expect(seen.native).toBe(0);
  });

  test('a clipboard with no image says so instead of doing nothing', async ({ page }) => {
    await page.evaluate(() => { window.nativeResult = null; });

    await paste(page);

    await expect.poll(async () => (await calls(page)).toasts).toEqual([['info', 'The clipboard has no image to paste']]);
    expect((await calls(page)).added).toEqual([]);
  });

  test('a failed clipboard read shows an error toast', async ({ page }) => {
    await page.evaluate(() => { window.nativeResult = new Error('clipboard unavailable'); });

    await paste(page);

    await expect.poll(async () => (await calls(page)).toasts).toEqual([['error', 'Could not paste the image from the clipboard']]);
    expect((await calls(page)).added).toEqual([]);
  });

  test('pasting into a text field leaves the clipboard to the field', async ({ page }) => {
    await page.evaluate(() => {
      const input = document.createElement('input');
      input.id = 'paste-probe-input';
      document.body.appendChild(input);
      input.focus();
    });

    await paste(page, { target: '#paste-probe-input' });
    await page.waitForTimeout(100);

    const seen = await calls(page);
    expect(seen.native).toBe(0);
    expect(seen.added).toEqual([]);
    expect(seen.toasts).toEqual([]);
  });
});
