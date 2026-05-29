const { test, expect } = require('@playwright/test');

// Regression tests for bugs fixed in the May 2026 bug sweep. Each test drives
// the real production code paths via page.evaluate() and asserts on in-page
// DOM/state. Persistence (scheduleAutoSave) is stubbed in every test so the
// main canvas fixture on disk is never mutated.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  // Wait until the canvas and its element APIs are ready.
  await page.waitForFunction(
    () => window.currentCanvas && window.canvas && window.zOrder && window.SVG,
    { timeout: 10000 }
  );
});

test.describe('z-order (visionboard-m13)', () => {
  test('sendToBack keeps zIndex consistent with DOM order and does not mutate the caller array', async ({ page }) => {
    const result = await page.evaluate(() => {
      window.canvasCore.scheduleAutoSave = () => {}; // never persist

      // Use the first two image elements as a stable, ordered selection.
      const ids = window.currentCanvas.elements
        .filter(e => e.type === 'image')
        .slice(0, 2)
        .map(e => e.id);
      const els = ids.map(id => window.SVG.adopt(document.getElementById(id)));

      window.zOrder.sendToBack(els);

      const zById = {};
      window.currentCanvas.elements.forEach(e => { zById[e.id] = e.zIndex; });

      const parent = document.getElementById(ids[0]).parentNode;
      const domOrder = Array.from(parent.children).map(c => c.id);

      const otherZ = window.currentCanvas.elements
        .filter(e => !ids.includes(e.id))
        .map(e => e.zIndex);

      return {
        ids,
        callerStillOrdered: els[0].node.id === ids[0] && els[1].node.id === ids[1],
        z0: zById[ids[0]],
        z1: zById[ids[1]],
        domIdx0: domOrder.indexOf(ids[0]),
        domIdx1: domOrder.indexOf(ids[1]),
        maxGroupZ: Math.max(zById[ids[0]], zById[ids[1]]),
        minOtherZ: Math.min(...otherZ),
      };
    });

    // First-selected element ends up backmost: lower zIndex AND earlier in DOM.
    expect(result.z0).toBeLessThan(result.z1);
    expect(result.domIdx0).toBeLessThan(result.domIdx1);
    // The whole group is sent below every other element.
    expect(result.maxGroupZ).toBeLessThan(result.minOtherZ);
    // .reverse() used to mutate the caller's selection array; it must not.
    expect(result.callerStillOrdered).toBe(true);
  });
});

test.describe('ruler guides (visionboard-bf6)', () => {
  test('dragging from the top ruler creates a horizontal guide', async ({ page }) => {
    const result = await page.evaluate(() => {
      window.canvasCore.scheduleAutoSave = () => {};
      window.rulerGuides.show();

      const ruler = document.getElementById('ruler-horizontal');
      if (!ruler) return { error: 'no horizontal ruler' };

      const rect = ruler.getBoundingClientRect();
      ruler.dispatchEvent(new MouseEvent('mousedown', {
        clientX: rect.left + 80,
        clientY: rect.top + 5,
        bubbles: true,
      }));

      const guides = Array.from(document.querySelectorAll('.guide'));
      const created = guides[guides.length - 1];
      const cls = created ? created.className : null;

      // End the drag away from the rulers so it isn't snapped-to-remove and
      // no dangling document listeners remain.
      document.dispatchEvent(new MouseEvent('mouseup', {
        clientX: rect.left + 300,
        clientY: rect.top + 300,
        bubbles: true,
      }));

      return { count: guides.length, cls };
    });

    expect(result.error).toBeUndefined();
    expect(result.count).toBeGreaterThan(0);
    // A top-ruler drag must produce a horizontal guide (guide-x), not a
    // vertical one (guide-y).
    expect(result.cls).toContain('guide-x');
    expect(result.cls).not.toContain('guide-y');
  });
});

test.describe('clipboard paste (visionboard-185)', () => {
  test('pasting an image selects it once the async add resolves', async ({ page }) => {
    const before = await page.evaluate(() => {
      window.canvasCore.scheduleAutoSave = () => {};
      const img = window.currentCanvas.elements.find(e => e.type === 'image');
      const el = window.SVG.adopt(document.getElementById(img.id));
      window.selectionAPI.clearSelection();
      window.selectionAPI.selectElement(el, window.canvas);
      window.clipboardManager.copy();
      const count = window.currentCanvas.elements.length;
      window.clipboardManager.paste();
      return { count, originalId: img.id };
    });

    // The fix replaced a fixed 100ms timeout with Promise.all on the async
    // image adds, so selection must land on the pasted element.
    await page.waitForFunction(
      (n) => window.currentCanvas.elements.length === n + 1,
      before.count,
      { timeout: 10000 }
    );

    const after = await page.evaluate(() => {
      const selected = window.selectionAPI.getSelectedElements();
      return {
        selectionCount: selected.length,
        selectedId: selected.length ? selected[0].node.id : null,
      };
    });

    expect(after.selectionCount).toBe(1);
    // The selected element is the freshly pasted copy, not the original.
    expect(after.selectedId).not.toBe(before.originalId);
  });
});
