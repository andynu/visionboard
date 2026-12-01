const { test, expect } = require('@playwright/test');

// The autosave status indicator in the toolbar. canvasAPI.update is replaced in
// the browser, so no save reaches server/storage.

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) =>
    route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: {} })
  );
  await page.goto('/');
  await page.waitForFunction(() => window.currentCanvas && window.canvas && window.canvasCore, { timeout: 10000 });
  // Paused, so the autosave debounce fires only when a test runs the clock.
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.evaluate(() => {
    window.saves = 0;
    window.failSaves = false;
    window.canvasAPI.update = async () => {
      window.saves++;
      if (window.failSaves) throw new Error('offline');
      return {};
    };
    window.toasts = [];
    const showNotification = window.showNotification;
    window.showNotification = (message, options) => {
      window.toasts.push(message);
      showNotification(message, options);
    };
  });
});

const indicator = (page) => page.locator('#save-status');
// innerText skips the labels the indicator hides, so this is the text on screen.
const statusText = (page) => indicator(page).evaluate((node) => node.innerText.trim());
const saves = (page) => page.evaluate(() => window.saves);
const toasts = (page) => page.evaluate(() => window.toasts);
const edit = (page) => page.evaluate(() => window.canvasCore.scheduleAutoSave());
const failSaves = (page, fail) => page.evaluate((fail) => { window.failSaves = fail; }, fail);
const debounce = (page) => page.evaluate(() => window.CONFIG.autosave.debounceDelay);

// Saves resolve only when the test says so.
const holdSaves = (page) => page.evaluate(() => {
  window.pendingSaves = [];
  window.canvasAPI.update = () => new Promise((resolve, reject) => {
    window.saves++;
    window.pendingSaves.push({ resolve, reject });
  });
});
const settleSave = (page, index, outcome) => page.evaluate(([index, outcome]) => {
  const save = window.pendingSaves[index];
  if (outcome === 'fail') save.reject(new Error('offline'));
  else save.resolve({});
}, [index, outcome]);

test.describe('autosave status indicator (visionboard-1sl)', () => {
  test('the header shows the save state where the Save button was', async ({ page }) => {
    await expect(page.locator('#save-btn')).toHaveCount(0);
    await expect(page.locator('.header #save-status')).toBeVisible();
    expect(await statusText(page)).toBe('Saved');
  });

  test('an edit shows Saving... and then Saved, with no toast', async ({ page }) => {
    await edit(page);
    expect(await statusText(page)).toBe('Saving...');

    await page.clock.runFor(await debounce(page));

    await expect.poll(() => statusText(page)).toBe('Saved');
    expect(await saves(page)).toBe(1);
    expect(await toasts(page)).toEqual([]);
  });

  test('the indicator keeps its width as the state changes', async ({ page }) => {
    const width = () => indicator(page).evaluate((node) => node.getBoundingClientRect().width);
    const saved = await width();

    await edit(page);
    expect(await width()).toBe(saved);

    await failSaves(page, true);
    await page.clock.runFor(await debounce(page));
    await expect.poll(() => statusText(page)).toBe('Save failed');
    expect(await width()).toBe(saved);
  });

  test('a failed save stays in the indicator until the next successful save', async ({ page }) => {
    const errorRed = 'rgb(255, 69, 58)';
    const color = () => indicator(page).evaluate((node) => getComputedStyle(node).color);
    // Toolbar buttons animate their colour, so a read mid-transition is the old colour.
    await page.addStyleTag({ content: '.save-status { transition: none !important; }' });
    const wait = await debounce(page);
    await failSaves(page, true);

    await edit(page);
    await page.clock.runFor(wait);
    await expect.poll(() => statusText(page)).toBe('Save failed');
    expect(await color()).toBe(errorRed);

    // Another edit, and another failed save, leave the failure showing.
    await edit(page);
    expect(await statusText(page)).toBe('Save failed');
    await page.clock.runFor(wait);
    await expect.poll(() => saves(page)).toBe(2);
    expect(await statusText(page)).toBe('Save failed');

    await failSaves(page, false);
    await edit(page);
    expect(await statusText(page)).toBe('Save failed');
    await page.clock.runFor(wait);

    await expect.poll(() => statusText(page)).toBe('Saved');
    expect(await color()).not.toBe(errorRed);
    expect(await toasts(page)).toEqual([]);
  });

  test('clicking the indicator saves without waiting for the debounce', async ({ page }) => {
    await edit(page);

    await indicator(page).click();

    await expect.poll(() => saves(page)).toBe(1);
    await expect.poll(() => statusText(page)).toBe('Saved');
    // The save covered the pending edit, so the debounce does not save it again.
    await page.clock.runFor(await debounce(page));
    expect(await saves(page)).toBe(1);
  });

  test('an edit made while a save is in flight keeps Saving... up after that save lands', async ({ page }) => {
    const wait = await debounce(page);
    await holdSaves(page);

    await edit(page);
    await page.clock.runFor(wait);
    await expect.poll(() => saves(page)).toBe(1);
    await edit(page);
    await settleSave(page, 0, 'ok');
    await page.clock.runFor(wait / 2);
    expect(await statusText(page)).toBe('Saving...');

    await page.clock.runFor(wait);
    await expect.poll(() => saves(page)).toBe(2);
    await settleSave(page, 1, 'ok');

    await expect.poll(() => statusText(page)).toBe('Saved');
  });

  test('an older save that fails after a newer one landed does not show Save failed', async ({ page }) => {
    await holdSaves(page);
    await page.evaluate(() => { window.canvasCore.saveCanvas(); window.canvasCore.saveCanvas(); });
    await expect.poll(() => saves(page)).toBe(2);

    await settleSave(page, 1, 'ok');
    await expect.poll(() => statusText(page)).toBe('Saved');
    await settleSave(page, 0, 'fail');
    await page.clock.runFor(100);

    expect(await statusText(page)).toBe('Saved');
  });
});

test.describe('switching canvases with an autosave pending (visionboard-4l1)', () => {
  const target = { id: 'switch-target', name: 'Switch target', elements: [] };

  // Each PUT is recorded as a snapshot, since the canvas object keeps changing after the call.
  const recordPuts = (page) => page.evaluate((target) => {
    window.puts = [];
    window.canvasAPI.update = async (id, data) => {
      window.puts.push({ id, data: JSON.parse(JSON.stringify(data)) });
      return {};
    };
    const get = window.canvasAPI.get;
    window.canvasAPI.get = (id) => (id === target.id ? Promise.resolve(structuredClone(target)) : get(id));
  }, target);
  const puts = (page) => page.evaluate(() => window.puts);

  test('the outgoing canvas is saved with its pending edit before the next canvas loads', async ({ page }) => {
    await recordPuts(page);
    const outgoing = await page.evaluate(() => {
      window.currentCanvas.pendingEditMarker = 'edited';
      window.canvasCore.scheduleAutoSave();
      return window.currentCanvas.id;
    });

    await page.evaluate((id) => window.canvasCore.loadCanvas(id), target.id);

    expect(await page.evaluate(() => window.currentCanvas.id)).toBe(target.id);
    const saved = await puts(page);
    expect(saved.map((put) => put.id)).toEqual([outgoing]);
    expect(saved[0].data.pendingEditMarker).toBe('edited');

    // The flushed debounce must not fire later and write the incoming canvas back.
    await page.clock.runFor(await debounce(page));
    expect((await puts(page)).length).toBe(1);
    await expect.poll(() => statusText(page)).toBe('Saved');
  });

  test('switching with nothing pending writes nothing', async ({ page }) => {
    await recordPuts(page);

    await page.evaluate((id) => window.canvasCore.loadCanvas(id), target.id);
    await page.clock.runFor(await debounce(page));

    expect(await puts(page)).toEqual([]);
  });
});

test.describe('Ctrl+S saves now (visionboard-1sl)', () => {
  // A window listener runs after every document listener, so it sees whether one prevented the default.
  const recordSaveKey = (page) => page.evaluate(() => {
    window.saveKeyPrevented = [];
    window.addEventListener('keydown', (event) => {
      if (event.key.toLowerCase() === 's') window.saveKeyPrevented.push(event.defaultPrevented);
    });
  });
  const prevented = (page) => page.evaluate(() => window.saveKeyPrevented);

  for (const key of ['Control+s', 'Meta+s']) {
    test(`${key} saves without waiting for the debounce and keeps the key from the browser`, async ({ page }) => {
      await recordSaveKey(page);
      await edit(page);

      await page.keyboard.press(key);

      await expect.poll(() => saves(page)).toBe(1);
      await expect.poll(() => statusText(page)).toBe('Saved');
      expect(await prevented(page)).toEqual([true]);
      await page.clock.runFor(await debounce(page));
      expect(await saves(page)).toBe(1);
    });
  }

  test('Ctrl+S saves while focus is in a text field', async ({ page }) => {
    await recordSaveKey(page);
    await page.evaluate(() => {
      const input = document.createElement('input');
      document.body.appendChild(input);
      input.focus();
    });

    await page.keyboard.press('Control+s');

    await expect.poll(() => saves(page)).toBe(1);
    expect(await prevented(page)).toEqual([true]);
  });

  test('plain S still toggles snap, and Ctrl+S does not', async ({ page }) => {
    const snap = () => page.evaluate(() => window.gridSnap.isSnapEnabled());
    const before = await snap();

    await page.keyboard.press('Control+s');
    await expect.poll(() => saves(page)).toBe(1);
    expect(await snap()).toBe(before);

    await page.keyboard.press('s');
    expect(await snap()).toBe(!before);
    expect(await saves(page)).toBe(1);
  });

  test('the ? overlay and the indicator tooltip name the shortcut', async ({ page }) => {
    await page.evaluate(() => window.keyboardHelp.show());
    const items = await page.locator('.keyboard-help-overlay li').evaluateAll((nodes) => nodes.map((node) => [
      node.querySelector('.keyboard-help-keys').textContent,
      node.querySelector('.keyboard-help-desc').textContent,
    ]));

    expect(items).toContainEqual(['Ctrl+S', 'Save now']);
    await expect(indicator(page)).toHaveAttribute('title', 'Save now (Ctrl+S)');
  });
});
