const { test, expect } = require('@playwright/test');

// The File menu at the start of the toolbar. Writes are answered in the browser so
// nothing reaches server/storage.

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) =>
    route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: {} })
  );
  await page.goto('/');
  await page.waitForFunction(
    () => window.currentCanvas && window.canvas && window.appDialog && window.keyboardHelp,
    { timeout: 10000 }
  );
});

const fileButton = (page) => page.locator('#file-menu-btn');
const menu = (page) => page.getByRole('menu', { name: 'File' });
const items = (page) => menu(page).getByRole('menuitem');
const item = (page, name) => menu(page).getByRole('menuitem', { name });

async function openWithKeyboard(page) {
  await fileButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(items(page).first()).toBeFocused();
}

test.describe('File menu in the toolbar (visionboard-qb8)', () => {
  test('the toolbar starts with the File button and keeps the canvas controls', async ({ page }) => {
    const ids = await page.locator('.toolbar button').evaluateAll((nodes) => nodes.map((node) => node.id));

    expect(ids).toEqual([
      'file-menu-btn',
      'upload-btn', 'new-folder-btn',
      'tool-hand', 'tool-rectangle',
      'undo-btn', 'redo-btn',
      'save-status',
      'grid-btn', 'snap-btn', 'ruler-btn', 'layers-btn',
      'help-btn',
    ]);
    await expect(page.locator('.toolbar .color-palette')).toBeVisible();
    await expect(fileButton(page)).toHaveText('File');
  });

  test('the menu lists each file action with its shortcut', async ({ page }) => {
    await expect(menu(page)).toBeHidden();

    await fileButton(page).click();

    await expect(menu(page)).toBeVisible();
    const rows = await items(page).evaluateAll((nodes) => nodes.map((node) => [
      node.querySelector('.context-menu-label').textContent,
      node.querySelector('.context-menu-shortcut')?.textContent ?? '',
    ]));
    expect(rows).toEqual([
      ['New Canvas...', ''],
      ['Export as Image...', 'Ctrl+Shift+E'],
      ['Export JSON', ''],
      ['Import JSON...', ''],
    ]);
  });

  test('the menu opens below the File button', async ({ page }) => {
    await fileButton(page).click();
    await page.waitForFunction(() => document.getElementById('file-menu').getAnimations().length === 0);

    const button = await fileButton(page).boundingBox();
    const box = await page.locator('#file-menu').boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(button.y + button.height);
    expect(Math.abs(box.x - button.x)).toBeLessThanOrEqual(1);
  });

  test('a click outside the menu, or on the File button again, closes it', async ({ page }) => {
    await fileButton(page).click();
    await expect(fileButton(page)).toHaveAttribute('aria-expanded', 'true');

    await page.locator('#breadcrumb .breadcrumb-item.active').click();

    await expect(menu(page)).toBeHidden();
    await expect(fileButton(page)).toHaveAttribute('aria-expanded', 'false');

    await fileButton(page).click();
    await expect(menu(page)).toBeVisible();
    await fileButton(page).click();
    await expect(menu(page)).toBeHidden();
  });

  test('a click on a canvas element closes the menu', async ({ page }) => {
    // Zoom into the first image so the middle of the canvas is over it.
    const id = await page.evaluate(() => {
      const data = window.currentCanvas.elements.find((e) => e.type === 'image');
      window.canvas.viewbox(data.x + data.width * 0.4, data.y + data.height * 0.4, data.width * 0.2, data.height * 0.2);
      return data.id;
    });
    const canvasBox = await page.locator('#canvas').boundingBox();
    const middle = { x: canvasBox.x + canvasBox.width / 2, y: canvasBox.y + canvasBox.height / 2 };
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, middle)).toBe(id);

    await fileButton(page).click();
    await expect(menu(page)).toBeVisible();
    await page.mouse.click(middle.x, middle.y);

    await expect(menu(page)).toBeHidden();
  });

  for (const key of ['Enter', 'Space', 'ArrowDown']) {
    test(`${key} on the File button opens the menu on its first item`, async ({ page }) => {
      await fileButton(page).focus();

      await page.keyboard.press(key);

      await expect(items(page).first()).toBeFocused();
      await expect(fileButton(page)).toHaveAttribute('aria-expanded', 'true');
      // The key that opened the menu does not also choose New Canvas.
      await expect(page.locator('.app-dialog')).toHaveCount(0);
    });
  }

  test('arrow keys, Home and End move through the items, wrapping at the ends', async ({ page }) => {
    await fileButton(page).focus();
    await page.keyboard.press('ArrowUp');
    await expect(items(page).last()).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(items(page).first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items(page).nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(items(page).last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(items(page).first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(items(page).last()).toBeFocused();
  });

  test('Escape closes the menu and returns focus to the File button', async ({ page }) => {
    await openWithKeyboard(page);

    await page.keyboard.press('Escape');

    await expect(menu(page)).toBeHidden();
    await expect(fileButton(page)).toBeFocused();
    await expect(fileButton(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('Tab closes the menu and moves on from the File button', async ({ page }) => {
    await openWithKeyboard(page);

    await page.keyboard.press('Tab');

    await expect(menu(page)).toBeHidden();
    await expect(page.locator('#upload-btn')).toBeFocused();
  });

  test('keys pressed in the open menu do not reach the canvas shortcuts', async ({ page }) => {
    const state = () => page.evaluate(() => ({
      selected: window.selectionAPI.getSelectionCount(),
      elements: window.currentCanvas.elements.length,
    }));
    await page.evaluate(() => window.keyboardShortcuts.selectAll());
    const before = await state();
    expect(before.selected).toBeGreaterThan(0);

    await openWithKeyboard(page);
    await page.keyboard.press('Delete');
    await page.keyboard.press('Escape');

    await expect(menu(page)).toBeHidden();
    expect(await state()).toEqual(before);
  });

  test('New Canvas chosen from the keyboard opens the name dialog, and closing it returns focus to the File button', async ({ page }) => {
    await openWithKeyboard(page);
    await expect(item(page, 'New Canvas...')).toBeFocused();

    await page.keyboard.press('Enter');

    await expect(menu(page)).toBeHidden();
    await expect(page.locator('.app-dialog').getByRole('textbox', { name: 'Name' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.app-dialog')).toHaveCount(0);
    await expect(fileButton(page)).toBeFocused();
  });

  test('Export as Image opens the export dialog', async ({ page }) => {
    await fileButton(page).click();

    await item(page, 'Export as Image...').click();

    await expect(menu(page)).toBeHidden();
    await expect(page.locator('#export-dialog')).toHaveClass(/\bshow\b/);
  });

  test('Export JSON downloads the canvas as JSON', async ({ page }) => {
    await fileButton(page).click();
    const download = page.waitForEvent('download');

    await item(page, 'Export JSON').click();

    expect((await download).suggestedFilename()).toMatch(/^vision-board-.+\.json$/);
    await expect(menu(page)).toBeHidden();
  });

  test('Import JSON opens a file chooser for JSON files', async ({ page }) => {
    await fileButton(page).click();
    const chooser = page.waitForEvent('filechooser');

    await item(page, 'Import JSON...').click();

    const input = (await chooser).element();
    expect(await input.getAttribute('accept')).toBe('.json,application/json');
    await expect(menu(page)).toBeHidden();
  });

  test('the ? overlay lists the shortcut named in every toolbar tooltip and File menu item', async ({ page }) => {
    const tooltipKeys = await page.locator('.toolbar [title]').evaluateAll((nodes) =>
      nodes.map((node) => node.title.match(/\(([^)]+)\)$/)?.[1]).filter(Boolean));
    const menuKeys = await page.locator('#file-menu .context-menu-shortcut').allTextContents();

    await page.evaluate(() => window.keyboardHelp.show());
    const helpKeys = await page.locator('.keyboard-help-keys').allTextContents();

    expect(tooltipKeys.length).toBeGreaterThan(5);
    expect(menuKeys).toEqual(['Ctrl+Shift+E']);
    for (const keys of [...tooltipKeys, ...menuKeys]) {
      expect(helpKeys, `${keys} is in the ? overlay`).toContain(keys);
    }
  });
});
