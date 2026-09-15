const { test, expect } = require('@playwright/test');

// The in-app dialog that replaces window.prompt() and window.confirm(). Writes are
// answered in the browser so nothing reaches server/storage.

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) =>
    route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: {} })
  );
  await page.goto('/');
  await page.waitForFunction(() => window.currentCanvas && window.canvas && window.appDialog, { timeout: 10000 });
});

const dialog = (page) => page.locator('.app-dialog');
const answer = (page) => page.evaluate(() => window.answer);

function ask(page, mode, options) {
  return page.evaluate(({ mode, options }) => {
    window.answer = undefined;
    window.appDialog[mode](options).then((value) => { window.answer = value; });
  }, { mode, options });
}

const namePrompt = { title: 'New canvas', label: 'Name', value: 'New Canvas', confirmLabel: 'Create' };
const deleteConfirm = {
  title: 'Delete "Child Canvas"?',
  message: 'This deletes the canvas and everything on it. You can\'t undo this.',
  confirmLabel: 'Delete',
  danger: true,
};

test.describe('in-app dialog (visionboard-87j)', () => {
  test('a prompt opens with its text focused and selected, and Enter answers the trimmed text', async ({ page }) => {
    await page.locator('#new-folder-btn').focus();
    await ask(page, 'prompt', namePrompt);

    await expect(dialog(page).getByRole('dialog')).toBeVisible();
    await expect(dialog(page).getByRole('heading', { name: 'New canvas' })).toBeVisible();
    const input = dialog(page).getByRole('textbox', { name: 'Name' });
    await expect(input).toBeFocused();
    expect(await input.evaluate((el) => [el.selectionStart, el.selectionEnd])).toEqual([0, 'New Canvas'.length]);

    await page.keyboard.type('  Moodboard ');
    await page.keyboard.press('Enter');

    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => answer(page)).toBe('Moodboard');
    await expect(page.locator('#new-folder-btn')).toBeFocused();
  });

  test('Escape cancels a prompt and returns focus to the control that opened it', async ({ page }) => {
    await page.locator('#new-folder-btn').focus();
    await ask(page, 'prompt', namePrompt);
    await expect(dialog(page).getByRole('textbox', { name: 'Name' })).toBeFocused();

    await page.keyboard.press('Escape');

    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => answer(page)).toBeNull();
    await expect(page.locator('#new-folder-btn')).toBeFocused();
  });

  test('Enter and Create do nothing while the name is blank', async ({ page }) => {
    await ask(page, 'prompt', namePrompt);
    const input = dialog(page).getByRole('textbox', { name: 'Name' });

    await input.fill('   ');
    await expect(dialog(page).getByRole('button', { name: 'Create' })).toBeDisabled();
    await page.keyboard.press('Enter');

    await expect(dialog(page)).toHaveCount(1);
    expect(await answer(page)).toBeUndefined();
  });

  test('a confirm opens on its action button, which Enter confirms and Escape cancels', async ({ page }) => {
    await ask(page, 'confirm', deleteConfirm);
    const alert = dialog(page).getByRole('alertdialog', { name: 'Delete "Child Canvas"?' });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('everything on it');
    await expect(alert.getByRole('button', { name: 'Delete' })).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => answer(page)).toBe(true);

    await ask(page, 'confirm', deleteConfirm);
    await expect(dialog(page).getByRole('button', { name: 'Delete' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => answer(page)).toBe(false);
  });

  test('Enter on a focused Cancel button cancels', async ({ page }) => {
    await ask(page, 'confirm', deleteConfirm);
    await dialog(page).getByRole('button', { name: 'Cancel' }).focus();

    await page.keyboard.press('Enter');

    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => answer(page)).toBe(false);
  });

  test('Tab and Shift+Tab keep focus inside the dialog', async ({ page }) => {
    await ask(page, 'prompt', namePrompt);
    const input = dialog(page).getByRole('textbox', { name: 'Name' });
    const cancel = dialog(page).getByRole('button', { name: 'Cancel' });
    const create = dialog(page).getByRole('button', { name: 'Create' });
    await expect(input).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(create).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(input).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(create).toBeFocused();
  });

  test('keys typed into the dialog do not reach the canvas shortcuts', async ({ page }) => {
    const id = await page.evaluate(() => {
      const data = window.currentCanvas.elements.find((e) => e.type === 'image');
      window.selectionAPI.selectElement(window.SVG.adopt(document.getElementById(data.id)), window.canvas);
      return data.id;
    });
    expect(await page.evaluate(() => Boolean(window.elementsAPI.getSelectedElement()))).toBe(true);

    await ask(page, 'prompt', namePrompt);
    await expect(dialog(page).getByRole('textbox', { name: 'Name' })).toBeFocused();
    await page.keyboard.press('Delete');

    expect(await page.evaluate((elementId) => window.currentCanvas.elements.some((e) => e.id === elementId), id)).toBe(true);
    await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  });
});

test.describe('File menu New Canvas names through the in-app dialog (visionboard-87j)', () => {
  test('Enter creates the canvas with the typed name and focus returns to the File button', async ({ page }) => {
    await page.evaluate(() => {
      window.createdWith = null;
      window.canvasAPI.create = (name, parentId) => {
        window.createdWith = { name, parentId };
        return new Promise(() => {});
      };
    });

    await page.locator('#file-menu-btn').click();
    await page.getByRole('menuitem', { name: 'New Canvas...' }).click();
    await expect(dialog(page).getByRole('heading', { name: 'New canvas' })).toBeVisible();
    const input = dialog(page).getByRole('textbox', { name: 'Name' });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('New Canvas');
    await page.keyboard.type('Moodboard');
    await page.keyboard.press('Enter');

    await expect.poll(() => page.evaluate(() => window.createdWith)).toEqual({ name: 'Moodboard', parentId: null });
    await expect(page.locator('#file-menu-btn')).toBeFocused();
  });
});

test.describe('folders name through the in-app dialog (visionboard-87j)', () => {
  test('toolbar New folder creates the folder canvas with the typed name and focus returns to the button', async ({ page }) => {
    await page.evaluate(() => {
      window.createdWith = null;
      window.canvasAPI.create = (name, parentId) => {
        window.createdWith = { name, parentId };
        return new Promise(() => {});
      };
    });

    await page.locator('#new-folder-btn').click();
    await expect(dialog(page).getByRole('heading', { name: 'New folder' })).toBeVisible();
    const input = dialog(page).getByRole('textbox', { name: 'Name' });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('New Folder');
    await page.keyboard.type('Moodboards');
    await page.keyboard.press('Enter');

    await expect.poll(() => page.evaluate(() => window.createdWith)).toEqual({ name: 'Moodboards', parentId: 'main' });
    await expect(page.locator('#new-folder-btn')).toBeFocused();
  });

  test('Rename in a folder menu opens the dialog on the folder name, and Escape leaves the folder alone', async ({ page }) => {
    const FOLDER = 'element-fpib3fjlq';
    await page.evaluate(() => {
      window.renamedWith = null;
      window.renameCanvas = async (id, name) => { window.renamedWith = { id, name }; };
    });
    const nativeDialogs = [];
    page.on('dialog', async (native) => {
      nativeDialogs.push(native.type());
      await native.dismiss();
    });

    await page.locator(`[id="${FOLDER}"]`).click({ button: 'right' });
    await page.locator('#context-menu .context-menu-item', { hasText: 'Rename' }).click();

    await expect(dialog(page).getByRole('heading', { name: 'Rename folder' })).toBeVisible();
    const input = dialog(page).getByRole('textbox', { name: 'Name' });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Test Folder');
    expect(await input.evaluate((el) => [el.selectionStart, el.selectionEnd])).toEqual([0, 'Test Folder'.length]);

    await page.keyboard.press('Escape');

    await expect(dialog(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.renamedWith)).toBeNull();
    await expect(page.locator(`[id="${FOLDER}"] text`)).toHaveText('Test Folder');
    expect(nativeDialogs).toEqual([]);
  });

  test('confirming Rename in a folder menu renames its label, its canvas data and the canvas it opens', async ({ page }) => {
    const FOLDER = 'element-fpib3fjlq';
    const TARGET = '26ceeb08-91e9-45ed-a7d1-8b7022459ec1';
    await page.evaluate(() => {
      window.renamedWith = null;
      window.renameCanvas = async (id, name) => { window.renamedWith = { id, name }; };
      // Capture the save in the page so it never reaches server storage.
      window.savedCanvas = null;
      window.canvasAPI.update = async (id, data) => { window.savedCanvas = JSON.parse(JSON.stringify({ id, data })); };
    });
    const nativeDialogs = [];
    page.on('dialog', async (native) => {
      nativeDialogs.push(native.type());
      await native.dismiss();
    });

    await page.locator(`[id="${FOLDER}"]`).click({ button: 'right' });
    await page.locator('#context-menu .context-menu-item', { hasText: 'Rename' }).click();
    await expect(dialog(page).getByRole('textbox', { name: 'Name' })).toBeFocused();
    await page.keyboard.type('Moodboards');
    await page.keyboard.press('Enter');

    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator(`[id="${FOLDER}"] text`)).toHaveText('Moodboards');
    await expect.poll(() => page.evaluate(() => window.renamedWith)).toEqual({ id: TARGET, name: 'Moodboards' });
    expect(await page.evaluate((id) => window.currentCanvas.elements.find((e) => e.id === id).name, FOLDER)).toBe('Moodboards');
    await expect.poll(() => page.evaluate((id) => {
      const saved = window.savedCanvas;
      return saved && { id: saved.id, name: saved.data.elements.find((e) => e.id === id).name };
    }, FOLDER)).toEqual({ id: 'main', name: 'Moodboards' });
    expect(nativeDialogs).toEqual([]);
  });
});
