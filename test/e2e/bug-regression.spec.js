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

test.describe('view changes move HTML overlays (visionboard-ssy)', () => {
  const viewBox = (page) => page.evaluate(() => window.canvas.node.getAttribute('viewBox'));

  async function waitForViewBoxChange(page, from) {
    await page.waitForFunction((vb) => window.canvas.node.getAttribute('viewBox') !== vb, from);
  }

  async function canvasCenter(page) {
    const box = await page.locator('#canvas').boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  test('a note indicator stays on its element top-right corner through every view change', async ({ page }) => {
    const id = await page.evaluate(() => {
      window.canvasCore.scheduleAutoSave = () => {};
      const img = window.currentCanvas.elements.find(e => e.type === 'image');
      const el = window.SVG.adopt(document.getElementById(img.id));
      const data = el.data('elementData');
      data.note = 'tracks its element';
      el.data('elementData', data);
      window.elementNotes.updateIndicator(el);

      // Indicator position relative to the element's top-right corner.
      window.__noteOffset = (elementId) => {
        const el = document.getElementById(elementId).getBoundingClientRect();
        const ind = document.getElementById(`note-indicator-${elementId}`).getBoundingClientRect();
        return { dx: ind.right - el.right, dy: ind.top - el.top };
      };
      return img.id;
    });

    const base = await page.evaluate((id) => window.__noteOffset(id), id);
    const drift = async () => page.evaluate(({ id, base }) => {
      const o = window.__noteOffset(id);
      return Math.max(Math.abs(o.dx - base.dx), Math.abs(o.dy - base.dy));
    }, { id, base });

    // Wheel zoom
    const center = await canvasCenter(page);
    let vb = await viewBox(page);
    await page.mouse.move(center.x, center.y);
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
    await waitForViewBoxChange(page, vb);
    expect(await drift()).toBeLessThan(1);

    // Hand-tool drag on empty canvas
    const empty = await page.evaluate(() => {
      const rect = document.getElementById('canvas').getBoundingClientRect();
      for (let fy = 0.95; fy > 0.05; fy -= 0.05) {
        for (let fx = 0.95; fx > 0.05; fx -= 0.05) {
          const x = rect.left + rect.width * fx;
          const y = rect.top + rect.height * fy;
          if (document.elementFromPoint(x, y) === window.canvas.node) return { x, y };
        }
      }
      return null;
    });
    expect(empty).not.toBeNull();
    vb = await viewBox(page);
    await page.mouse.move(empty.x, empty.y);
    await page.mouse.down();
    await page.mouse.move(empty.x - 120, empty.y - 80, { steps: 5 });
    await page.mouse.up();
    await waitForViewBoxChange(page, vb);
    expect(await drift()).toBeLessThan(1);

    // The zoom controls animate the viewBox; sample every frame of the transition.
    const animated = async (action) => page.evaluate(({ id, base, action }) => new Promise((resolve) => {
      if (action === 'zoomToSelection') {
        window.selectionAPI.clearSelection();
        window.selectionAPI.selectElement(window.SVG.adopt(document.getElementById(id)), window.canvas);
      }
      const start = window.canvas.node.getAttribute('viewBox');
      let last = start;
      let stableFrames = 0;
      let frames = 0;
      let maxDrift = 0;
      window.zoomControls[action]();
      function sample() {
        const current = window.canvas.node.getAttribute('viewBox');
        const o = window.__noteOffset(id);
        maxDrift = Math.max(maxDrift, Math.abs(o.dx - base.dx), Math.abs(o.dy - base.dy));
        stableFrames = current === last ? stableFrames + 1 : 0;
        last = current;
        frames++;
        if ((current !== start && stableFrames >= 3) || frames > 180) {
          resolve({ changed: current !== start, maxDrift });
        } else {
          requestAnimationFrame(sample);
        }
      }
      requestAnimationFrame(sample);
    }), { id, base, action });

    for (const action of ['zoomToFitAll', 'zoomToSelection', 'zoomTo100']) {
      const result = await animated(action);
      expect(result.changed, `${action} changes the viewBox`).toBe(true);
      expect(result.maxDrift, `${action} drift`).toBeLessThan(1);
    }

    // Window resize rescales the board without touching the viewBox attribute.
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.evaluate(() => new Promise(requestAnimationFrame));
    expect(await drift()).toBeLessThan(1);
  });

  test('rulers and guides redraw when the view changes', async ({ page }) => {
    await page.evaluate(() => {
      window.canvasCore.scheduleAutoSave = () => {};
      window.currentCanvas.guides = [{ axis: 'x', position: 200 }, { axis: 'y', position: 600 }];
      window.rulerGuides.show();
    });

    // Compares the rulers and guides with what showing the rulers draws from
    // scratch, so the test holds whatever mapping the guides use.
    const snapshot = () => page.evaluate(() => {
      const hash = (s) => {
        let h = 2166136261;
        for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
        return h >>> 0;
      };
      return {
        horizontal: hash(document.getElementById('ruler-horizontal').toDataURL()),
        vertical: hash(document.getElementById('ruler-vertical').toDataURL()),
        guides: Array.from(document.querySelectorAll('.guide')).map(g => `${g.style.top}|${g.style.left}`),
      };
    });

    const before = await snapshot();
    expect(before.guides).toHaveLength(2);

    const center = await canvasCenter(page);
    const vb = await viewBox(page);
    await page.mouse.move(center.x, center.y);
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
    await waitForViewBoxChange(page, vb);
    const afterZoom = await snapshot();

    await page.evaluate(() => { window.rulerGuides.hide(); window.rulerGuides.show(); });
    const redrawn = await snapshot();

    expect(redrawn.horizontal).not.toBe(before.horizontal);
    expect(redrawn.guides).not.toEqual(before.guides);
    expect(afterZoom).toEqual(redrawn);
  });
});

test.describe('canvas background dialog (visionboard-brn)', () => {
  test('Set Background Color... opens a visible dialog that applies a preset', async ({ page }) => {
    const empty = await page.evaluate(() => {
      // setCanvasBackgroundColor saves through the module-local scheduleAutoSave,
      // so the save is stubbed at the API rather than on window.canvasCore.
      window.canvasAPI.update = async () => {};
      const rect = document.getElementById('canvas').getBoundingClientRect();
      for (let fy = 0.95; fy > 0.05; fy -= 0.05) {
        for (let fx = 0.95; fx > 0.05; fx -= 0.05) {
          const x = rect.left + rect.width * fx;
          const y = rect.top + rect.height * fy;
          if (document.elementFromPoint(x, y) === window.canvas.node) return { x, y };
        }
      }
      return null;
    });
    expect(empty).not.toBeNull();
    expect(await page.evaluate(() => window.currentCanvas.backgroundColor)).not.toBe('#424242');

    await page.mouse.click(empty.x, empty.y, { button: 'right' });
    await page.locator('#context-menu').getByText('Set Background Color...', { exact: true }).click();

    const dialog = page.locator('.bg-color-picker-dialog');
    await expect(dialog).toHaveCount(1);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Canvas Background' })).toBeVisible();

    await dialog.locator('.bg-preset[data-color="#424242"]').click();
    await dialog.getByRole('button', { name: 'Apply' }).click();

    expect(await page.evaluate(() => window.currentCanvas.backgroundColor)).toBe('#424242');
    await expect(dialog).toHaveCount(0);
  });
});

test.describe('Canvas Navigator reveals the current canvas (visionboard-ou6)', () => {
  // The served tree nests Fixed Folder under Child Canvas, and main.json holds a
  // folder card targeting Fixed Folder. Writes are answered in the browser so
  // nothing reaches storage.
  const CHILD = '7da80994-8fbf-4ea5-a7ff-d893a6981e48';
  const GRANDCHILD = 'a3816d10-1e58-4887-bf18-235f71195c81';
  const nestedTree = {
    rootCanvases: ['main'],
    canvases: {
      main: { name: 'Main Canvas', children: [CHILD], parent: null },
      [CHILD]: { name: 'Child Canvas', children: [GRANDCHILD], parent: 'main' },
      [GRANDCHILD]: { name: 'Fixed Folder', children: [], parent: CHILD },
    },
  };

  const activeRow = (page) => page.locator('#canvas-tree .tree-item.active');
  const chevron = (page, canvasId) =>
    page.locator(`#canvas-tree .tree-node[data-canvas-id="${canvasId}"] > .tree-item > .tree-expand`);

  async function open(page, canvasId, name) {
    await page.goto(`/?canvas=${canvasId}`);
    await expect(page.locator('#breadcrumb .breadcrumb-item.active')).toContainText(name);
  }

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => {
      const request = route.request();
      if (request.method() !== 'GET') return route.fulfill({ json: {} });
      if (new URL(request.url()).pathname === '/api/tree') return route.fulfill({ json: nestedTree });
      return route.fallback();
    });
  });

  test('opening a folder card expands the ancestors of the canvas it opens', async ({ page }) => {
    await open(page, 'main', 'Main Canvas');
    await expect(page.locator('#canvas-tree .tree-item', { hasText: 'Fixed Folder' })).toBeHidden();

    await page.waitForFunction((target) => Array.from(document.querySelectorAll('.folder-element'))
      .some(node => window.SVG.adopt(node).data('elementData').targetCanvasId === target), GRANDCHILD);
    await page.evaluate((target) => {
      const card = Array.from(document.querySelectorAll('.folder-element'))
        .find(node => window.SVG.adopt(node).data('elementData').targetCanvasId === target);
      card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    }, GRANDCHILD);
    await expect(page.locator('#breadcrumb .breadcrumb-item.active')).toContainText('Fixed Folder');

    await expect(activeRow(page)).toHaveCount(1);
    await expect(activeRow(page)).toContainText('Fixed Folder');
    await expect(activeRow(page)).toBeVisible();
  });

  test('loading a nested canvas from the URL expands its ancestors', async ({ page }) => {
    await open(page, GRANDCHILD, 'Fixed Folder');

    await expect(activeRow(page)).toHaveCount(1);
    await expect(activeRow(page)).toContainText('Fixed Folder');
    await expect(activeRow(page)).toBeVisible();
  });

  test('the breadcrumb and Back re-expand an ancestor the user collapsed', async ({ page }) => {
    await open(page, GRANDCHILD, 'Fixed Folder');

    // A chevron collapse of the current canvas's ancestor holds until the next switch.
    await chevron(page, 'main').dispatchEvent('click');
    await expect(activeRow(page)).toBeHidden();

    await page.locator('#breadcrumb .breadcrumb-item', { hasText: 'Child Canvas' }).click();
    await expect(activeRow(page)).toContainText('Child Canvas');
    await expect(activeRow(page)).toBeVisible();

    await chevron(page, CHILD).dispatchEvent('click');
    await expect(page.locator('#canvas-tree .tree-item', { hasText: 'Fixed Folder' })).toBeHidden();

    await page.goBack();
    await expect(page.locator('#breadcrumb .breadcrumb-item.active')).toContainText('Fixed Folder');
    await expect(activeRow(page)).toContainText('Fixed Folder');
    await expect(activeRow(page)).toBeVisible();
  });
});

test.describe('resize handles keep their screen size at any zoom (visionboard-i0h)', () => {
  const imageId = (page) => page.evaluate(() => {
    window.canvasCore.scheduleAutoSave = () => {};
    return window.currentCanvas.elements.find(e => e.type === 'image' && !e.crop).id;
  });

  const select = (page, id) => page.evaluate((elementId) => {
    window.selectionAPI.clearSelection();
    window.selectionAPI.selectElement(window.SVG.adopt(document.getElementById(elementId)), window.canvas);
  }, id);

  // Zoom is screen pixels per board unit, centred on the element.
  const zoomTo = async (page, id, zoom) => {
    await page.evaluate(({ elementId, zoom }) => {
      const el = window.SVG.adopt(document.getElementById(elementId));
      const container = document.getElementById('canvas');
      const width = container.clientWidth / zoom;
      const height = container.clientHeight / zoom;
      const cx = el.x() + el.width() / 2;
      const cy = el.y() + el.height() / 2;
      window.canvas.viewbox(cx - width / 2, cy - height / 2, width, height);
    }, { elementId: id, zoom });
    await page.evaluate(() => new Promise(requestAnimationFrame));
  };

  // SE handle geometry in CSS pixels: its diameter, and how far its centre sits
  // beyond the element's bottom-right corner.
  const measure = (page, id) => page.evaluate((elementId) => {
    const el = window.SVG.adopt(document.getElementById(elementId));
    const handle = window.resizeAPI.getResizeHandles(el)
      .find(h => h.node.classList.contains('se-resize')).node;
    const svg = window.canvas.node;
    const corner = svg.createSVGPoint();
    corner.x = el.x() + el.width();
    corner.y = el.y() + el.height();
    const screenCorner = corner.matrixTransform(svg.getScreenCTM());
    const box = handle.getBoundingClientRect();
    return {
      zoom: svg.getScreenCTM().a,
      diameter: box.width,
      offsetX: box.left + box.width / 2 - screenCorner.x,
      offsetY: box.top + box.height / 2 - screenCorner.y,
      vectorEffect: getComputedStyle(handle).vectorEffect,
      radius: window.CONFIG.resizeHandle.radius,
    };
  }, id);

  const expectScreenSized = (m, label) => {
    expect(m.diameter, `${label} diameter at zoom ${m.zoom}`).toBeCloseTo(m.radius * 2, 0);
    expect(m.offsetX, `${label} x offset at zoom ${m.zoom}`).toBeCloseTo(m.radius, 0);
    expect(m.offsetY, `${label} y offset at zoom ${m.zoom}`).toBeCloseTo(m.radius, 0);
    expect(m.vectorEffect, `${label} stroke`).toBe('non-scaling-stroke');
  };

  test('handles of the selected element follow the view as it zooms and the window resizes', async ({ page }) => {
    const id = await imageId(page);
    await select(page, id);

    for (const zoom of [0.25, 1, 4]) {
      await zoomTo(page, id, zoom);
      expectScreenSized(await measure(page, id), 'selected');
    }

    // The board rescales with the window without a viewBox change.
    await page.setViewportSize({ width: 900, height: 600 });
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const resized = await measure(page, id);
    expect(resized.zoom).not.toBeCloseTo(4, 1);
    expectScreenSized(resized, 'after window resize');
  });

  test('an element selected after zooming shows handles sized for the current view', async ({ page }) => {
    const id = await imageId(page);
    await page.evaluate(() => window.selectionAPI.clearSelection());
    await zoomTo(page, id, 4);
    await select(page, id);
    expectScreenSized(await measure(page, id), 'newly selected');
  });
});
