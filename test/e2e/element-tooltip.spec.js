const { test, expect } = require('@playwright/test');

// Drags are driven with the real mouse, since the element's own mousedown
// handler is part of what decides whether the tooltip learns about the press.
// Every API write is answered in the browser, so the main canvas fixture on
// disk is never changed.

const TOOLTIP_DELAY = 500;
// Long enough for a tooltip scheduled before the wait to have shown
const PAST_DELAY = TOOLTIP_DELAY + 300;

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => (
    route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: {} })
  ));
  await page.goto('/');
  await page.waitForFunction(
    () => window.currentCanvas && window.canvas && window.elementTooltip && window.elementsAPI &&
      window.currentCanvas.elements.filter(e => e.type === 'image' && document.getElementById(e.id)).length >= 2,
    { timeout: 10000 }
  );
});

// Two images side by side above everything else, the second painted over the
// first, with the screen centre of each and whether that centre hits it.
const arrangeTwoImages = (page) => page.evaluate(() => {
  const nodes = window.currentCanvas.elements
    .filter(e => e.type === 'image')
    .map(e => document.getElementById(e.id))
    .filter(Boolean)
    .slice(0, 2);
  const vb = window.canvas.viewbox();
  const side = Math.min(vb.width, vb.height) * 0.25;
  nodes.forEach((node, i) => {
    node.removeAttribute('clip-path');
    node.removeAttribute('transform');
    window.SVG.adopt(node).size(side, side).move(vb.x + vb.width * (0.2 + 0.35 * i), vb.y + vb.height * 0.35);
    node.parentNode.appendChild(node);
  });
  const centre = (node) => {
    const r = node.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    return { id: node.id, x, y, hit: document.elementFromPoint(x, y) === node };
  };
  const [lower, upper] = nodes.map(centre);
  return { lower, upper };
});

const tooltip = (page) => page.locator('#element-tooltip');
const tooltipShown = async (page) => /\bvisible\b/.test(await tooltip(page).getAttribute('class'));
const isDragging = (page) => page.evaluate(() => window.elementsAPI.getIsDragging());
const idAt = (page, point) => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, point);

test.describe('element tooltip stays hidden while dragging (visionboard-0sd)', () => {
  test('a tooltip already showing hides when the drag starts', async ({ page }) => {
    const { lower } = await arrangeTwoImages(page);
    expect(lower.hit, 'image centre is on top').toBe(true);

    await page.mouse.move(lower.x, lower.y);
    await expect(tooltip(page)).toHaveClass(/\bvisible\b/);

    await page.mouse.down();
    await page.mouse.move(lower.x + 40, lower.y + 30, { steps: 5 });
    expect(await isDragging(page)).toBe(true);
    await expect(tooltip(page)).not.toHaveClass(/\bvisible\b/);

    await page.mouse.up();
  });

  test('pressing before the hover delay ends keeps the tooltip from showing mid-drag', async ({ page }) => {
    const { lower } = await arrangeTwoImages(page);
    expect(lower.hit, 'image centre is on top').toBe(true);

    await page.mouse.move(lower.x, lower.y);
    await page.mouse.down();
    await page.mouse.move(lower.x + 40, lower.y + 30, { steps: 5 });
    await page.waitForTimeout(PAST_DELAY);

    expect(await isDragging(page)).toBe(true);
    expect(await tooltipShown(page)).toBe(false);

    await page.mouse.up();
  });

  test('dragging onto another element does not show that element\'s tooltip', async ({ page }) => {
    const { lower, upper } = await arrangeTwoImages(page);
    expect(lower.hit && upper.hit, 'both image centres are on top').toBe(true);

    await page.mouse.move(lower.x, lower.y);
    await page.mouse.down();
    await page.mouse.move(upper.x, upper.y, { steps: 10 });
    expect(await idAt(page, upper), 'pointer is over the other image').toBe(upper.id);
    await page.waitForTimeout(PAST_DELAY);

    expect(await isDragging(page)).toBe(true);
    expect(await tooltipShown(page)).toBe(false);

    await page.mouse.up();
  });
});
