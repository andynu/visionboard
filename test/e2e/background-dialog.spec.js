const { test, expect } = require('@playwright/test');

// Layout of the Canvas Background dialog. It is opened directly, and nothing is applied.

const PRESETS = {
  '#ffffff': 'rgb(255, 255, 255)',
  '#f5f5f5': 'rgb(245, 245, 245)',
  '#e0e0e0': 'rgb(224, 224, 224)',
  '#424242': 'rgb(66, 66, 66)',
  '#1a1a1a': 'rgb(26, 26, 26)',
};

for (const scheme of ['light', 'dark']) {
  test.describe(`Canvas Background dialog, ${scheme} (visionboard-3a6)`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/');
      await page.waitForFunction(() => window.canvasCore, { timeout: 10000 });
      await page.evaluate(() => window.canvasCore.showBackgroundColorPicker());
      await expect(page.locator('.bg-color-picker-dialog')).toBeVisible();
    });

    test('each preset shows a swatch of its color', async ({ page }) => {
      const swatches = await page.locator('.bg-preset').evaluateAll((buttons) => buttons.map((button) => {
        const swatch = button.querySelector('.bg-preset-swatch');
        const box = swatch.getBoundingClientRect();
        const style = getComputedStyle(swatch);
        return { color: button.dataset.color, width: box.width, height: box.height,
                 background: style.backgroundColor, image: style.backgroundImage };
      }));

      expect(swatches).toHaveLength(6);
      for (const swatch of swatches) {
        expect(swatch.width, swatch.color).toBeGreaterThanOrEqual(20);
        expect(swatch.height, swatch.color).toBeGreaterThanOrEqual(20);
        if (swatch.color === 'transparent') {
          expect(swatch.image).toContain('linear-gradient');
        } else {
          expect(swatch.background).toBe(PRESETS[swatch.color]);
        }
      }
    });

    test('every preset label sits on one line inside the dialog', async ({ page }) => {
      const content = await page.locator('.bg-color-modal').boundingBox();
      const presets = await page.locator('.bg-preset').evaluateAll((buttons) => buttons.map((button) => {
        const box = button.getBoundingClientRect();
        const label = button.querySelector('span:last-child');
        const lineHeight = parseFloat(getComputedStyle(label).lineHeight) || 20;
        return { name: button.title, left: box.left, right: box.right,
                 lines: Math.round(label.getBoundingClientRect().height / lineHeight) };
      }));

      for (const preset of presets) {
        expect(preset.left, preset.name).toBeGreaterThanOrEqual(content.x);
        expect(preset.right, preset.name).toBeLessThanOrEqual(content.x + content.width);
        expect(preset.lines, preset.name).toBe(1);
      }
    });
  });
}
