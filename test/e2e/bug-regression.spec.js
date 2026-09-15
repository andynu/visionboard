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

test.describe('ruler guide placement (visionboard-e09)', () => {
  const GUIDES = [{ axis: 'x', position: -30 }, { axis: 'y', position: 1300 }];

  // A square viewBox in the wide canvas is letterboxed, so a guide's screen
  // position depends on the preserveAspectRatio offset as well as the scale.
  const LETTERBOXED = [-400, -400, 2800, 2800];

  async function showGuides(page) {
    return page.evaluate((guides) => {
      window.canvasCore.scheduleAutoSave = () => {};
      window.currentCanvas.guides = guides;
      window.rulerGuides.show();
      const rect = window.canvas.node.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }, GUIDES);
  }

  const setViewBox = (page, viewBox) => page.evaluate((vb) => new Promise((resolve) => {
    window.canvas.viewbox(...vb);
    requestAnimationFrame(() => resolve());
  }), viewBox);

  // Client pixels from each guide line's centre to its saved canvas coordinate
  // mapped through the SVG screen CTM.
  const guideOffsets = (page) => page.evaluate(() => {
    const ctm = window.canvas.node.getScreenCTM();
    const saved = window.rulerGuides.getGuides();
    return Array.from(document.querySelectorAll('.guide')).map((guide, i) => {
      const { axis, position } = saved[i];
      const box = guide.getBoundingClientRect();
      const offset = axis === 'x'
        ? box.top + box.height / 2 - (ctm.d * position + ctm.f)
        : box.left + box.width / 2 - (ctm.a * position + ctm.e);
      return { axis, offset };
    });
  });

  test('guides are drawn on their saved canvas coordinates at two zoom levels', async ({ page }) => {
    const size = await showGuides(page);
    const views = {
      'zoomed out': LETTERBOXED,
      '100%': [1300 - size.width / 2, -30 - size.height / 2, size.width, size.height],
    };

    for (const [name, viewBox] of Object.entries(views)) {
      await setViewBox(page, viewBox);
      const offsets = await guideOffsets(page);
      expect(offsets, name).toHaveLength(2);
      for (const { axis, offset } of offsets) {
        expect(Math.abs(offset), `${name}: guide on axis ${axis}`).toBeLessThanOrEqual(1);
      }
    }
  });

  test('dragging a guide saves the canvas coordinate under the pointer', async ({ page }) => {
    await showGuides(page);
    await setViewBox(page, LETTERBOXED);

    const drag = await page.evaluate(() => {
      const guide = document.querySelector('.guide-x');
      const box = guide.getBoundingClientRect();
      const ctm = window.canvas.node.getScreenCTM();
      const from = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      const to = { x: from.x, y: Math.round(ctm.d * 600 + ctm.f) };
      return {
        from,
        to,
        grabsGuide: document.elementFromPoint(from.x, from.y) === guide,
        expected: (to.y - ctm.f) / ctm.d,
        pixelsPerUnit: ctm.d,
      };
    });
    expect(drag.grabsGuide).toBe(true);

    await page.mouse.move(drag.from.x, drag.from.y);
    await page.mouse.down();
    await page.mouse.move(drag.to.x, drag.to.y, { steps: 5 });
    await page.mouse.up();

    const saved = await page.evaluate(() => window.rulerGuides.getGuides().find(g => g.axis === 'x').position);
    expect(Math.abs(saved - drag.expected) * drag.pixelsPerUnit).toBeLessThanOrEqual(1);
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

    // Window resize, which rescales the viewBox from a ResizeObserver.
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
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

    // A window resize keeps the zoom but moves the element on screen.
    await page.setViewportSize({ width: 900, height: 600 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const resized = await measure(page, id);
    expect(resized.zoom).toBeCloseTo(4, 3);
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

test.describe('canvas keeps its zoom and centre when its area resizes (visionboard-u52)', () => {
  // Shows an image at 100%, centred in the canvas area, and returns its id.
  const imageAt100 = (page) => page.evaluate(() => {
    window.canvasCore.scheduleAutoSave = () => {};
    const id = window.currentCanvas.elements.find(e => e.type === 'image' && !e.crop).id;
    const el = window.SVG.adopt(document.getElementById(id));
    const container = document.getElementById('canvas');
    const width = container.clientWidth;
    const height = container.clientHeight;
    const cx = el.x() + el.width() / 2;
    const cy = el.y() + el.height() / 2;
    window.canvas.viewbox(cx - width / 2, cy - height / 2, width, height);
    return id;
  });

  // ResizeObserver callbacks run after a frame's animation callbacks.
  const settle = (page) => page.evaluate(
    () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );

  // Zoom in screen pixels per board unit, the image's on-screen size, and the
  // board point under the centre of the canvas area.
  const measure = (page, id) => page.evaluate((elementId) => {
    const svg = window.canvas.node;
    const ctm = svg.getScreenCTM();
    const area = document.getElementById('canvas').getBoundingClientRect();
    const point = svg.createSVGPoint();
    point.x = area.left + area.width / 2;
    point.y = area.top + area.height / 2;
    const centre = point.matrixTransform(ctm.inverse());
    const image = document.getElementById(elementId).getBoundingClientRect();
    return {
      areaWidth: area.width,
      areaHeight: area.height,
      zoomX: ctm.a,
      zoomY: ctm.d,
      imageWidth: image.width,
      imageHeight: image.height,
      centreX: centre.x,
      centreY: centre.y,
    };
  }, id);

  const expectSameView = (after, before, label) => {
    expect(after.zoomX, `${label} horizontal zoom`).toBeCloseTo(before.zoomX, 3);
    expect(after.zoomY, `${label} vertical zoom`).toBeCloseTo(before.zoomY, 3);
    expect(after.imageWidth, `${label} image width`).toBeCloseTo(before.imageWidth, 1);
    expect(after.imageHeight, `${label} image height`).toBeCloseTo(before.imageHeight, 1);
    expect(after.centreX, `${label} centre x`).toBeCloseTo(before.centreX, 1);
    expect(after.centreY, `${label} centre y`).toBeCloseTo(before.centreY, 1);
  };

  test('narrowing the canvas area by 280px keeps an image at 100% the same size and the same centre', async ({ page }) => {
    const id = await imageAt100(page);
    await settle(page);
    const before = await measure(page, id);
    expect(before.zoomX).toBeCloseTo(1, 3);

    // A docked panel takes width from the canvas area without resizing the window.
    await page.evaluate((width) => {
      document.getElementById('canvas').style.width = `${width}px`;
    }, before.areaWidth - 280);
    await settle(page);
    const narrowed = await measure(page, id);
    expect(narrowed.areaWidth).toBeCloseTo(before.areaWidth - 280, 0);
    expectSameView(narrowed, before, 'narrowed');

    await page.evaluate(() => { document.getElementById('canvas').style.width = ''; });
    await settle(page);
    const restored = await measure(page, id);
    expect(restored.areaWidth).toBeCloseTo(before.areaWidth, 0);
    expectSameView(restored, before, 'restored');
  });

  test('resizing the window keeps the zoom and the centre', async ({ page }) => {
    const id = await imageAt100(page);
    await settle(page);
    const before = await measure(page, id);

    const viewport = page.viewportSize();
    await page.setViewportSize({ width: viewport.width - 280, height: viewport.height - 120 });
    await settle(page);
    const resized = await measure(page, id);
    expect(resized.areaWidth).toBeLessThan(before.areaWidth);
    expect(resized.areaHeight).toBeLessThan(before.areaHeight);
    expectSameView(resized, before, 'window resize');
  });

  test('hiding the canvas area, resizing it and showing it again keeps the view', async ({ page }) => {
    const id = await imageAt100(page);
    await settle(page);
    const before = await measure(page, id);

    await page.evaluate(() => { document.getElementById('canvas').style.display = 'none'; });
    await settle(page);
    await page.evaluate((width) => {
      const area = document.getElementById('canvas');
      area.style.width = `${width}px`;
      area.style.display = '';
    }, before.areaWidth - 280);
    await settle(page);
    expectSameView(await measure(page, id), before, 'shown again');
  });
});

test.describe('wheel zoom limits apply to the zoom on screen (visionboard-3qv)', () => {
  // The browser keeps viewBox values as float32, so a zoom read back from it
  // agrees with the expected value to about seven significant digits.
  const ZOOM_DIGITS = 4;

  // Runs a zoom control, or nothing for the view the canvas loads with, and
  // waits for its animated viewBox transition to finish.
  const startFrom = (page, action) => page.evaluate((action) => new Promise((resolve) => {
    window.canvasCore.scheduleAutoSave = () => {};
    if (!action) return resolve();
    if (action === 'zoomToSelection') {
      const id = window.currentCanvas.elements.find(e => e.type === 'image' && !e.crop).id;
      window.selectionAPI.clearSelection();
      window.selectionAPI.selectElement(window.SVG.adopt(document.getElementById(id)), window.canvas);
    }
    const start = window.canvas.node.getAttribute('viewBox');
    let last = start;
    let stableFrames = 0;
    let frames = 0;
    window.zoomControls[action]();
    function sample() {
      const current = window.canvas.node.getAttribute('viewBox');
      stableFrames = current === last ? stableFrames + 1 : 0;
      last = current;
      frames++;
      if ((current !== start && stableFrames >= 3) || frames > 180) resolve();
      else requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }), action);

  // Wheel steps at the centre of the canvas area, dispatched in-page so every
  // step reaches the handler. Returns the zoom (screen pixels per board unit)
  // after each step.
  const wheel = (page, deltaY, steps) => page.evaluate(({ deltaY, steps }) => {
    const area = document.getElementById('canvas');
    const rect = area.getBoundingClientRect();
    const zooms = [];
    for (let i = 0; i < steps; i++) {
      area.dispatchEvent(new WheelEvent('wheel', {
        deltaY,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
        bubbles: true,
        cancelable: true,
      }));
      zooms.push(window.canvas.node.getScreenCTM().a);
    }
    return zooms;
  }, { deltaY, steps });

  const limits = (page) => page.evaluate(() => ({ min: window.CONFIG.zoom.min, max: window.CONFIG.zoom.max }));

  const starts = [
    ['canvas load', null],
    ['Zoom to Fit', 'zoomToFitAll'],
    ['Zoom to Selection', 'zoomToSelection'],
    ['Zoom 100%', 'zoomTo100'],
  ];

  for (const [label, action] of starts) {
    test(`wheel zoom stops at CONFIG.zoom.min and max after ${label}`, async ({ page }) => {
      const { min, max } = await limits(page);
      await startFrom(page, action);

      const out = await wheel(page, 100, 80);
      expect(Math.min(...out), `${label}: lowest zoom`).toBeGreaterThanOrEqual(min * (1 - 1e-6));
      expect(out.at(-1), `${label}: zoom where wheeling out stops`).toBeCloseTo(min, ZOOM_DIGITS);

      const zoomedIn = await wheel(page, -100, 80);
      expect(Math.max(...zoomedIn), `${label}: highest zoom`).toBeLessThanOrEqual(max * (1 + 1e-6));
      expect(zoomedIn.at(-1), `${label}: zoom where wheeling in stops`).toBeCloseTo(max, ZOOM_DIGITS);
    });
  }

  test('a zoom set past the maximum wheels back out a step at a time but no further in', async ({ page }) => {
    const { max } = await limits(page);
    const zoom = max * 2;
    await page.evaluate((zoom) => {
      const area = document.getElementById('canvas');
      window.canvas.viewbox(0, 0, area.clientWidth / zoom, area.clientHeight / zoom);
    }, zoom);

    const [afterIn] = await wheel(page, -100, 1);
    expect(afterIn).toBeCloseTo(zoom, ZOOM_DIGITS);

    const { speed } = await page.evaluate(() => window.CONFIG.zoom);
    const [afterOut] = await wheel(page, 100, 1);
    expect(afterOut).toBeCloseTo(zoom * (1 - speed), ZOOM_DIGITS);
  });
});

test.describe('toast styles come from the toast type (visionboard-7ng, visionboard-2jo)', () => {
  // App chrome and danger colours, as .context-menu and .context-menu-item.danger use them.
  const CHROME = 'rgb(28, 28, 30)';
  const INFO = { background: CHROME, color: 'rgb(229, 229, 231)', border: 'rgba(255, 255, 255, 0.1)', inline: null };
  const ERROR = { background: CHROME, color: 'rgb(255, 69, 58)', border: 'rgb(255, 69, 58)', inline: null };

  const LABELS = {
    action: 'an action toast',
    error: 'an error toast',
  };

  const show = (page, kind) => page.evaluate((kind) => {
    if (kind === 'action') window.showNotification('Aligned left');
    if (kind === 'error') window.showNotification('Upload failed', { type: 'error' });
  }, kind);

  const toastStyle = (page) => page.locator('#autosave-notification').evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      background: style.backgroundColor,
      color: style.color,
      border: style.borderTopColor,
      inline: node.getAttribute('style'),
    };
  });

  // WCAG 2 contrast ratio between two computed rgb() colours.
  const contrast = (first, second) => {
    const luminance = (rgb) => {
      const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((value) => {
        const channel = Number(value) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  };

  test.beforeEach(async ({ page }) => {
    // The toast animates every property, so a colour read mid-transition is
    // neither the old colour nor the new one.
    await page.addStyleTag({ content: '.autosave-notification { transition: none !important; }' });
  });

  // The earlier toast has the other style, so anything it leaves behind shows.
  const cases = [
    ['action', 'neutral', INFO, 'error'],
    ['error', 'red', ERROR, 'action'],
  ];

  for (const [kind, name, expected, earlier] of cases) {
    test(`${LABELS[kind]} is ${name} after ${LABELS[earlier]}`, async ({ page }) => {
      await show(page, earlier);
      await show(page, kind);

      expect(await toastStyle(page)).toEqual(expected);
    });
  }

  test('both styles keep the message at AA contrast', async ({ page }) => {
    for (const kind of ['action', 'error']) {
      await show(page, kind);
      const { background, color } = await toastStyle(page);

      expect(contrast(color, background), LABELS[kind]).toBeGreaterThanOrEqual(4.5);
    }
  });
});

test.describe('one hide timer for every toast (visionboard-enc)', () => {
  const toastState = (page) => page.locator('#autosave-notification').evaluate(
    (node) => ({ text: node.textContent, shown: node.classList.contains('show') })
  );

  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  test('a toast stays up past the timeout of the toast it replaced', async ({ page }) => {
    await page.evaluate(() => window.showNotification('Aligned left', { timeout: 1000 }));
    await page.clock.runFor(500);
    await page.evaluate(() => window.showNotification('Upload failed', { type: 'error', timeout: 3000 }));
    // Past the first toast's timeout.
    await page.clock.runFor(1000);

    expect(await toastState(page)).toEqual({ text: 'Upload failed', shown: true });
  });
});

test.describe('toasts stay clear of the open Layers panel (visionboard-fmn)', () => {
  const box = (page, selector) => page.locator(selector).evaluate((node) => {
    const { left, top, right, bottom } = node.getBoundingClientRect();
    return { left, top, right, bottom };
  });

  const showToast = (page, kind) => page.evaluate((kind) => {
    if (kind === 'action') window.showNotification('Layer hidden');
    if (kind === 'error') window.showNotification('Upload failed', { type: 'error' });
  }, kind);

  const toasts = [
    ['an action toast', 'action'],
    ['an error toast', 'error'],
  ];

  for (const [label, kind] of toasts) {
    test(`${label} keeps the same gap to the open panel as to the canvas edge`, async ({ page }) => {
      // The panel slides and the toast animates every property, so a box read
      // mid-transition is neither the closed nor the open position.
      await page.addStyleTag({ content: '.autosave-notification, .layers-panel { transition: none !important; }' });

      await showToast(page, kind);
      const canvasArea = await box(page, '.main-content');
      const closed = await box(page, '#autosave-notification');

      await page.locator('#layers-btn').click();
      await expect(page.locator('#layers-panel')).toHaveClass(/\bopen\b/);
      await showToast(page, kind);
      const panel = await box(page, '#layers-panel');
      const open = await box(page, '#autosave-notification');

      expect(closed.top).toBeGreaterThanOrEqual(canvasArea.top);
      expect(open.top).toBe(closed.top);
      expect(open.right).toBeLessThan(panel.left);
      // Equal gaps also fail a panel offset left in place once the panel
      // stops overlaying the canvas area.
      expect(panel.left - open.right).toBeCloseTo(canvasArea.right - closed.right, 0);
    });
  }
});

test.describe('Canvas Navigator rename input stays inside its row (visionboard-3jh)', () => {
  // Writes are answered in the browser so a rename never reaches storage.
  const CHILD = '7da80994-8fbf-4ea5-a7ff-d893a6981e48';
  const tree = {
    rootCanvases: ['main'],
    canvases: {
      main: { name: 'Main Canvas', children: [CHILD], parent: null },
      [CHILD]: { name: 'Child Canvas', children: [], parent: 'main' },
    },
  };

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => {
      const request = route.request();
      if (request.method() !== 'GET') return route.fulfill({ json: {} });
      if (new URL(request.url()).pathname === '/api/tree') return route.fulfill({ json: tree });
      return route.fallback();
    });
  });

  test('the rename input takes the label slot and leaves the actions inside the row padding', async ({ page }) => {
    await page.goto(`/?canvas=${CHILD}`);
    await expect(page.locator('#breadcrumb .breadcrumb-item.active')).toContainText('Child Canvas');
    await page.addStyleTag({ content: '.sidebar { transition: none !important; }' });
    await page.locator('#sidebar-toggle').click();
    await expect(page.locator('#sidebar')).toHaveClass(/\bopen\b/);

    const row = page.locator(`#canvas-tree .tree-node[data-canvas-id="${CHILD}"] > .tree-item`);
    const label = await row.locator('.tree-label').evaluate((node) => {
      const { left, right } = node.getBoundingClientRect();
      return { left, right };
    });

    await row.locator('.tree-label').dblclick();
    await expect(row.locator('.tree-rename-input')).toBeFocused();

    const after = await row.evaluate((item) => {
      const contentRight = item.getBoundingClientRect().right - parseFloat(getComputedStyle(item).paddingRight);
      const input = item.querySelector('.tree-rename-input').getBoundingClientRect();
      const actions = item.querySelector('.tree-actions').getBoundingClientRect();
      return { contentRight, inputLeft: input.left, inputRight: input.right, actionsRight: actions.right };
    });

    expect(after.inputRight).toBeLessThanOrEqual(after.contentRight);
    expect(after.actionsRight).toBeLessThanOrEqual(after.contentRight);
    expect(after.inputLeft).toBeCloseTo(label.left, 0);
    expect(after.inputRight).toBeCloseTo(label.right, 0);
  });
});

test.describe('every child canvas reads as a folder in the Navigator and breadcrumb (visionboard-w1v)', () => {
  // Fixed Folder has no children in the served tree, and main.json holds a
  // folder card targeting it. Writes are answered in the browser.
  const CHILD = '7da80994-8fbf-4ea5-a7ff-d893a6981e48';
  const LEAF = 'a3816d10-1e58-4887-bf18-235f71195c81';
  const tree = {
    rootCanvases: ['main'],
    canvases: {
      main: { name: 'Main Canvas', children: [CHILD], parent: null },
      [CHILD]: { name: 'Child Canvas', children: [LEAF], parent: 'main' },
      [LEAF]: { name: 'Fixed Folder', children: [], parent: CHILD },
    },
  };

  const treeIcon = (page, canvasId) =>
    page.locator(`#canvas-tree .tree-node[data-canvas-id="${canvasId}"] > .tree-item > .tree-icon`);
  const crumbIcon = (page, name) =>
    page.locator('#breadcrumb .breadcrumb-item', { hasText: name }).locator('i');

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => {
      const request = route.request();
      if (request.method() !== 'GET') return route.fulfill({ json: {} });
      if (new URL(request.url()).pathname === '/api/tree') return route.fulfill({ json: tree });
      return route.fallback();
    });
  });

  test('a canvas with no children shows a folder in the tree and Layers, like its board card', async ({ page }) => {
    await page.goto('/?canvas=main');
    await expect(page.locator('#breadcrumb .breadcrumb-item.active')).toContainText('Main Canvas');
    await page.waitForFunction(() => window.currentCanvas && window.layersPanel);

    const cardId = await page.evaluate((target) => window.currentCanvas.elements
      .find(e => e.type === 'folder' && e.targetCanvasId === target).id, LEAF);
    await expect(page.locator(`#${cardId}.folder-element`)).toHaveCount(1);

    await page.evaluate(() => window.layersPanel.open());
    await expect(page.locator(`.layer-item[data-element-id="${cardId}"] .layer-icon i`)).toHaveClass(/\bfa-folder\b/);

    await expect(treeIcon(page, 'main')).toHaveClass(/\bfa-home\b/);
    await expect(treeIcon(page, CHILD)).toHaveClass(/\bfa-folder\b/);
    await expect(treeIcon(page, LEAF)).toHaveClass(/\bfa-folder\b/);
    await expect(page.locator('#canvas-tree .fa-file')).toHaveCount(0);
  });

  test('the breadcrumb shows a folder for a canvas with no children', async ({ page }) => {
    await page.goto(`/?canvas=${LEAF}`);
    await expect(page.locator('#breadcrumb .breadcrumb-item.active')).toContainText('Fixed Folder');

    await expect(crumbIcon(page, 'Main Canvas')).toHaveClass(/\bfa-home\b/);
    await expect(crumbIcon(page, 'Child Canvas')).toHaveClass(/\bfa-folder\b/);
    await expect(crumbIcon(page, 'Fixed Folder')).toHaveClass(/\bfa-folder\b/);
    await expect(page.locator('#breadcrumb .fa-file')).toHaveCount(0);
  });
});

test.describe('Canvas Navigator navigates on the first click and renames through F2 and a row menu (visionboard-0k9)', () => {
  // Writes are answered in the browser so a rename or delete never reaches storage.
  const CHILD = '7da80994-8fbf-4ea5-a7ff-d893a6981e48';
  const tree = {
    rootCanvases: ['main'],
    canvases: {
      main: { name: 'Main Canvas', children: [CHILD], parent: null },
      [CHILD]: { name: 'Child Canvas', children: [], parent: 'main' },
    },
  };

  const activeCrumb = (page) => page.locator('#breadcrumb .breadcrumb-item.active');
  const row = (page, canvasId) =>
    page.locator(`#canvas-tree .tree-node[data-canvas-id="${canvasId}"] > .tree-item`);

  async function open(page, canvasId, name) {
    await page.goto(`/?canvas=${canvasId}`);
    await expect(activeCrumb(page)).toContainText(name);
    await page.addStyleTag({ content: '.sidebar { transition: none !important; }' });
  }

  async function openSidebar(page) {
    await page.locator('#sidebar-toggle').click();
    await expect(page.locator('#sidebar')).toHaveClass(/\bopen\b/);
  }

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => {
      const request = route.request();
      if (request.method() !== 'GET') return route.fulfill({ json: {} });
      if (new URL(request.url()).pathname === '/api/tree') return route.fulfill({ json: tree });
      return route.fallback();
    });
  });

  test('a click on a row label switches the canvas before the click event returns', async ({ page }) => {
    await open(page, 'main', 'Main Canvas');
    await openSidebar(page);

    const switched = await page.evaluate((id) => {
      document.querySelector(`#canvas-tree .tree-node[data-canvas-id="${id}"] > .tree-item > .tree-label`).click();
      return window.getCurrentCanvasId();
    }, CHILD);

    expect(switched).toBe(CHILD);
    await expect(activeCrumb(page)).toContainText('Child Canvas');
  });

  test('a click on the current row does not reload its canvas', async ({ page }) => {
    await open(page, CHILD, 'Child Canvas');
    await openSidebar(page);
    await page.evaluate(() => {
      const load = window.canvasCore.loadCanvas;
      window.loadCount = 0;
      window.canvasCore.loadCanvas = (...args) => { window.loadCount++; return load(...args); };
    });

    await row(page, CHILD).locator('.tree-label').click();
    // Longer than the double-click window the Navigator once waited before navigating.
    await page.waitForTimeout(500);

    expect(await page.evaluate(() => window.loadCount)).toBe(0);
  });

  test('double-clicking a row that is not current opens it and keeps its rename input', async ({ page }) => {
    await open(page, 'main', 'Main Canvas');
    await openSidebar(page);

    await row(page, CHILD).locator('.tree-label').dblclick();

    await expect(activeCrumb(page)).toContainText('Child Canvas');
    const input = row(page, CHILD).locator('.tree-rename-input');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Child Canvas');
  });

  test('F2 opens the sidebar, re-expands a collapsed ancestor and renames the current row until Escape', async ({ page }) => {
    await open(page, CHILD, 'Child Canvas');
    await page.locator('#canvas-tree .tree-node[data-canvas-id="main"] > .tree-item > .tree-expand').dispatchEvent('click');
    await expect(row(page, CHILD)).toBeHidden();

    await page.keyboard.press('F2');

    await expect(page.locator('#sidebar')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#sidebar-toggle')).toHaveAttribute('aria-expanded', 'true');
    const input = row(page, CHILD).locator('.tree-rename-input');
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Child Canvas');

    await page.keyboard.press('Escape');
    await expect(input).toHaveCount(0);
    await expect(row(page, CHILD).locator('.tree-label')).toHaveText('Child Canvas');
  });

  test('F2 does nothing on main or while typing in a text field', async ({ page }) => {
    await open(page, 'main', 'Main Canvas');
    await page.keyboard.press('F2');
    await expect(page.locator('#canvas-tree .tree-rename-input')).toHaveCount(0);

    await open(page, CHILD, 'Child Canvas');
    await page.evaluate(() => {
      const field = document.createElement('input');
      document.body.appendChild(field);
      field.focus();
    });
    await page.keyboard.press('F2');
    await expect(page.locator('#canvas-tree .tree-rename-input')).toHaveCount(0);
  });

  const menu = (page) => page.locator('#context-menu');
  const menuItem = (page, label) => page.locator('#context-menu .context-menu-item', { hasText: label });
  const menuLabels = (page) => page.locator('#context-menu .context-menu-item .context-menu-label');

  test('a row keeps its add action and has no delete action', async ({ page }) => {
    await open(page, CHILD, 'Child Canvas');

    await expect(row(page, CHILD).locator('.tree-action')).toHaveCount(1);
    await expect(row(page, CHILD).locator('.tree-action .fa-plus')).toHaveCount(1);
    await expect(page.locator('#canvas-tree .fa-trash')).toHaveCount(0);
  });

  test('right-clicking a row opens its menu in the canvas context menu without navigating, and Escape closes it', async ({ page }) => {
    await open(page, 'main', 'Main Canvas');
    await openSidebar(page);

    await row(page, CHILD).click({ button: 'right' });

    await expect(menu(page)).toHaveClass(/\bvisible\b/);
    await expect(menuLabels(page)).toHaveText(['Rename', 'New child canvas', 'Delete']);
    // F2 renames only the current canvas, so another row's Rename shows no shortcut.
    await expect(page.locator('#context-menu .context-menu-shortcut')).toHaveCount(0);
    await expect(activeCrumb(page)).toContainText('Main Canvas');

    await page.keyboard.press('Escape');
    await expect(menu(page)).not.toHaveClass(/\bvisible\b/);
  });

  test('Rename in the current row menu shows F2 and opens the inline rename', async ({ page }) => {
    await open(page, CHILD, 'Child Canvas');
    await openSidebar(page);

    await row(page, CHILD).click({ button: 'right' });
    await expect(menuItem(page, 'Rename').locator('.context-menu-shortcut')).toHaveText('F2');
    await menuItem(page, 'Rename').click();

    await expect(menu(page)).not.toHaveClass(/\bvisible\b/);
    const input = row(page, CHILD).locator('.tree-rename-input');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Child Canvas');
  });

  test('New child canvas and Delete in the row menu act on the right-clicked row', async ({ page }) => {
    await open(page, 'main', 'Main Canvas');
    await openSidebar(page);
    await page.evaluate(() => {
      window.createdWith = null;
      window.canvasAPI.create = (name, parentId) => {
        window.createdWith = { name, parentId };
        return new Promise(() => {});
      };
    });
    const dialog = page.locator('.app-dialog');

    await row(page, CHILD).click({ button: 'right' });
    await menuItem(page, 'New child canvas').click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Sketches');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect.poll(() => page.evaluate(() => window.createdWith)).toEqual({ name: 'Sketches', parentId: CHILD });
    // A click inside the dialog is not a click outside the sidebar.
    await expect(page.locator('#sidebar')).toHaveClass(/\bopen\b/);

    await row(page, CHILD).click({ button: 'right' });
    await menuItem(page, 'Delete').click();
    await expect(dialog.getByRole('alertdialog', { name: 'Delete "Child Canvas"?' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row(page, CHILD)).toHaveCount(1);
  });

  test('confirming Delete in the row menu removes that canvas from the tree and storage', async ({ page }) => {
    await open(page, 'main', 'Main Canvas');
    await openSidebar(page);
    await page.evaluate(() => {
      window.removed = [];
      window.treeAPI.removeCanvas = async (id) => { window.removed.push(['tree', id]); };
      window.canvasAPI.delete = async (id) => { window.removed.push(['canvas', id]); };
    });

    await row(page, CHILD).click({ button: 'right' });
    await menuItem(page, 'Delete').click();
    await expect(page.locator('.app-dialog').getByRole('button', { name: 'Delete' })).toBeFocused();
    await page.keyboard.press('Enter');

    await expect.poll(() => page.evaluate(() => window.removed)).toEqual([['tree', CHILD], ['canvas', CHILD]]);
  });

  test('the main row menu offers neither Rename nor Delete', async ({ page }) => {
    await open(page, CHILD, 'Child Canvas');
    await openSidebar(page);

    await row(page, 'main').click({ button: 'right' });

    await expect(menu(page)).toHaveClass(/\bvisible\b/);
    await expect(menuLabels(page)).toHaveText(['New child canvas']);
  });
});

test.describe('folder color and rectangle style apply from the canvas context menu (visionboard-c91)', () => {
  const FOLDER = 'element-fpib3fjlq';
  const menuItem = (page, label) => page.locator('#context-menu .context-menu-item', { hasText: label });
  const elementData = (page, id) => page.evaluate((elementId) => window.currentCanvas.elements.find((e) => e.id === elementId), id);

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) =>
      route.request().method() === 'GET' ? route.fallback() : route.fulfill({ json: {} })
    );
    await page.evaluate(() => {
      window.autosaves = 0;
      window.canvasCore.scheduleAutoSave = () => { window.autosaves++; };
    });
  });

  test('Change Color recolors the folder and its canvas data', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.locator(`[id="${FOLDER}"]`).click({ button: 'right' });
    await menuItem(page, 'Change Color').click();
    const picker = page.locator('.folder-color-picker-dialog');
    await picker.locator('.folder-color-preset', { hasText: 'Blue' }).click();
    await picker.locator('.modal-ok').click();

    await expect(picker).toHaveCount(0);
    const background = page.locator(`[id="${FOLDER}"] > rect`).first();
    await expect(background).toHaveAttribute('fill', /^#e3f2fd$/i);
    await expect(background).toHaveAttribute('stroke', /^#2196f3$/i);
    expect(await elementData(page, FOLDER)).toMatchObject({ fill: '#E3F2FD', stroke: '#2196F3' });
    expect(await page.evaluate(() => window.autosaves)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('Edit Style restyles the rectangle and its canvas data', async ({ page }) => {
    const RECT = 'element-c91rect';
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.evaluate(({ id, folderId }) => {
      const folder = window.currentCanvas.elements.find((e) => e.id === folderId);
      const data = {
        id, type: 'rectangle', x: folder.x, y: folder.y, width: 120, height: 100,
        fill: '#ffeeaa', stroke: '#000000', strokeWidth: 2,
      };
      window.currentCanvas.elements.push(data);
      window.addRectangleToCanvas(data);
    }, { id: RECT, folderId: FOLDER });

    await page.locator(`[id="${RECT}"]`).click({ button: 'right' });
    await menuItem(page, 'Edit Style').click();
    const editor = page.locator('.rect-style-editor-dialog');
    await editor.locator('#rect-stroke-width').fill('6');
    await editor.locator('#rect-corner-radius').fill('12');
    await editor.locator('.modal-ok').click();

    await expect(editor).toHaveCount(0);
    await expect(page.locator(`[id="${RECT}"]`)).toHaveAttribute('stroke-width', '6');
    await expect(page.locator(`[id="${RECT}"]`)).toHaveAttribute('rx', '12');
    expect(await elementData(page, RECT)).toMatchObject({ strokeWidth: 6, cornerRadius: 12 });
    expect(await page.evaluate(() => window.autosaves)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
});

test.describe('breadcrumb child count reads as text and crumb hover follows the colour scheme (visionboard-cp7)', () => {
  // Child Canvas has one child, so its breadcrumb carries a child count.
  // Writes are answered in the browser.
  const CHILD = '7da80994-8fbf-4ea5-a7ff-d893a6981e48';
  const LEAF = 'a3816d10-1e58-4887-bf18-235f71195c81';
  const tree = {
    rootCanvases: ['main'],
    canvases: {
      main: { name: 'Main Canvas', children: [CHILD], parent: null },
      [CHILD]: { name: 'Child Canvas', children: [LEAF], parent: 'main' },
      [LEAF]: { name: 'Fixed Folder', children: [], parent: CHILD },
    },
  };

  const crumb = (page, name) => page.locator('#breadcrumb .breadcrumb-item', { hasText: name });
  const childCount = (page) => page.locator('#breadcrumb > *').filter({ hasText: /^\d+ child(ren)?$/ });

  const look = (locator) => locator.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      background: style.backgroundColor,
      color: style.color,
      transform: style.transform,
      underline: getComputedStyle(node, '::after').content,
    };
  });

  // Text and background colours as they reach the screen: the text blended by
  // the element's opacity, the background composited through its translucent
  // ancestors down to the first opaque one.
  const onScreen = (locator) => locator.evaluate((node) => {
    const rgba = (value) => {
      const [r, g, b, a = 1] = value.match(/[\d.]+/g).map(Number);
      return [r, g, b, a];
    };
    const over = (top, [r, g, b], alpha = top[3]) =>
      [0, 1, 2].map((i) => top[i] * alpha + [r, g, b][i] * (1 - alpha));

    const layers = [];
    for (let el = node; el; el = el.parentElement) {
      const layer = rgba(getComputedStyle(el).backgroundColor);
      if (layer[3] > 0) layers.push(layer);
      if (layer[3] === 1) break;
    }
    const background = layers.reverse().reduce((below, layer) => over(layer, below), [255, 255, 255]);
    const text = rgba(getComputedStyle(node).color);
    const color = over(text, background, text[3] * Number(getComputedStyle(node).opacity));
    const css = (channels) => `rgb(${channels.map((c) => c.toFixed(1)).join(', ')})`;
    return { color: css(color), background: css(background) };
  });

  // WCAG 2 contrast ratio between two rgb() colours.
  const contrast = (first, second) => {
    const luminance = (rgb) => {
      const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((value) => {
        const channel = Number(value) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  };

  async function open(page, colorScheme) {
    await page.emulateMedia({ colorScheme });
    await page.goto(`/?canvas=${CHILD}`);
    await expect(page.locator('#breadcrumb .breadcrumb-item.active')).toContainText('Child Canvas');
    // Crumbs animate every property, so a colour read mid-transition is neither state.
    await page.addStyleTag({ content: '#breadcrumb * { transition: none !important; }' });
  }

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => {
      const request = route.request();
      if (request.method() !== 'GET') return route.fulfill({ json: {} });
      if (new URL(request.url()).pathname === '/api/tree') return route.fulfill({ json: tree });
      return route.fallback();
    });
  });

  test('the child count is plain text that a hover leaves unchanged', async ({ page }) => {
    await open(page, 'light');

    const count = childCount(page);
    await expect(count).toHaveText('1 child');
    await expect(count).not.toHaveClass(/\bbreadcrumb-item\b/);
    await expect(page.locator('#breadcrumb .breadcrumb-separator')).toHaveCount(1);
    expect(await count.evaluate((node) => getComputedStyle(node).cursor)).not.toBe('pointer');
    expect(await count.getAttribute('title')).toBeNull();

    const before = await look(count);
    await count.hover();
    expect(await look(count)).toEqual(before);
  });

  const chips = [
    ['dark', { background: 'rgba(255, 255, 255, 0.08)', color: 'rgb(255, 255, 255)' }],
    ['light', { background: 'rgb(227, 242, 253)', color: 'rgb(0, 86, 204)' }],
  ];

  for (const [colorScheme, chip] of chips) {
    test(`hovering a parent crumb in ${colorScheme} mode shows the ${colorScheme} chip`, async ({ page }) => {
      await open(page, colorScheme);

      await crumb(page, 'Main Canvas').hover();
      expect(await look(crumb(page, 'Main Canvas'))).toMatchObject(chip);
    });
  }

  for (const colorScheme of ['dark', 'light']) {
    test(`the child count and a hovered crumb keep AA contrast in ${colorScheme} mode`, async ({ page }) => {
      await open(page, colorScheme);

      const count = await onScreen(childCount(page));
      expect(contrast(count.color, count.background), 'child count').toBeGreaterThanOrEqual(4.5);

      await crumb(page, 'Main Canvas').hover();
      const hovered = await onScreen(crumb(page, 'Main Canvas'));
      expect(contrast(hovered.color, hovered.background), 'hovered crumb').toBeGreaterThanOrEqual(4.5);
    });

    test(`the breadcrumb draws no box around the path and no chip on the current crumb in ${colorScheme} mode`, async ({ page }) => {
      await open(page, colorScheme);

      const path = await page.locator('#breadcrumb').evaluate((node) => {
        const style = getComputedStyle(node);
        return { background: style.backgroundColor, border: style.borderTopWidth };
      });
      expect(path).toEqual({ background: 'rgba(0, 0, 0, 0)', border: '0px' });
      const current = page.locator('#breadcrumb .breadcrumb-item.active');
      expect(await current.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    });

    test(`the current crumb and a resting parent crumb keep AA contrast in ${colorScheme} mode`, async ({ page }) => {
      await open(page, colorScheme);

      const current = await onScreen(page.locator('#breadcrumb .breadcrumb-item.active'));
      expect(contrast(current.color, current.background), 'current crumb').toBeGreaterThanOrEqual(4.5);
      const parent = await onScreen(crumb(page, 'Main Canvas'));
      expect(contrast(parent.color, parent.background), 'resting parent crumb').toBeGreaterThanOrEqual(4.5);
    });
  }
});

test.describe('the header gives the title\'s width to the breadcrumb (visionboard-92g)', () => {
  // A four-level path whose full crumbs are wider than the header can give them.
  // Only Child Canvas and Fixed Folder exist on disk. Writes are answered in the browser.
  const CHILD = '7da80994-8fbf-4ea5-a7ff-d893a6981e48';
  const LEAF = 'a3816d10-1e58-4887-bf18-235f71195c81';
  const MIDDLE = '00000000-0000-4000-8000-000000000092';
  const GRANDCHILD = '00000000-0000-4000-8000-000000000093';
  const tree = {
    rootCanvases: ['main'],
    canvases: {
      main: { name: 'Main Canvas', children: [CHILD], parent: null },
      [CHILD]: { name: 'Kitchen Remodel', children: [MIDDLE], parent: 'main' },
      [MIDDLE]: { name: 'Cabinet Hardware', children: [LEAF], parent: CHILD },
      [LEAF]: { name: 'Brass Drawer Pulls', children: [GRANDCHILD], parent: MIDDLE },
      [GRANDCHILD]: { name: 'Knobs', children: [], parent: LEAF },
    },
  };

  const box = (page, selector) => page.locator(selector).first().boundingBox();

  async function open(page, width) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/?canvas=${LEAF}`);
    await expect(page.locator('#breadcrumb .breadcrumb-item')).toHaveCount(4);
  }

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => {
      const request = route.request();
      if (request.method() !== 'GET') return route.fulfill({ json: {} });
      if (new URL(request.url()).pathname === '/api/tree') return route.fulfill({ json: tree });
      return route.fallback();
    });
  });

  test('the header reads Navigator toggle, breadcrumb, toolbar, with no title', async ({ page }) => {
    await open(page, 1280);

    await expect(page.locator('.header').getByRole('heading')).toHaveCount(0);
    const order = await page.locator('.header').evaluate((header) =>
      [...header.querySelectorAll('#sidebar-toggle, #breadcrumb, .toolbar')].map((node) => node.id || node.className));
    expect(order).toEqual(['sidebar-toggle', 'breadcrumb', 'toolbar']);
    await expect(page.locator('.toolbar #layers-btn')).toHaveCount(1);
  });

  test('the breadcrumb runs from the Navigator toggle to the toolbar at 1280px', async ({ page }) => {
    await open(page, 1280);

    const toggle = await box(page, '#sidebar-toggle');
    const breadcrumb = await box(page, '#breadcrumb');
    const toolbar = await box(page, '.toolbar');
    expect(breadcrumb.x - (toggle.x + toggle.width)).toBeLessThanOrEqual(16.5);
    expect(Math.abs(breadcrumb.x + breadcrumb.width - toolbar.x)).toBeLessThanOrEqual(1);
  });

  for (const width of [1280, 1024, 390]) {
    test(`a long path keeps the page and toolbar inside a ${width}px window`, async ({ page }) => {
      await open(page, width);

      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(width);
      const toolbar = await box(page, '.toolbar');
      expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(width);
    });
  }

  test('a four-level path fits at 1280px, with parent names shortened before the current one', async ({ page }) => {
    await open(page, 1280);

    const parts = await page.locator('#breadcrumb').evaluate((breadcrumb) => {
      const bounds = breadcrumb.getBoundingClientRect();
      return [...breadcrumb.children].map((node) => {
        const box = node.getBoundingClientRect();
        const icon = node.querySelector('i')?.getBoundingClientRect();
        const label = node.querySelector('span');
        return {
          className: node.className,
          text: node.textContent,
          title: node.title,
          inside: box.left >= bounds.left - 0.5 && box.right <= bounds.right + 0.5,
          iconInside: !icon || (icon.left >= box.left && icon.right <= box.right),
          shown: label?.clientWidth,
          full: label?.scrollWidth,
        };
      });
    });

    for (const part of parts) expect(part.inside, `${part.text || part.className} is inside the breadcrumb`).toBe(true);
    expect(parts.at(-1).text).toBe('1 child');

    const crumbs = parts.filter((part) => part.className.includes('breadcrumb-item'));
    const current = crumbs.pop();
    expect(current.text).toBe('Brass Drawer Pulls');
    expect(current.shown).toBe(current.full);
    expect(crumbs.map((parent) => parent.title)).toEqual([
      'Navigate to Main Canvas',
      'Navigate to Kitchen Remodel',
      'Navigate to Cabinet Hardware',
    ]);
    for (const parent of crumbs) {
      expect(parent.iconInside, `${parent.title} keeps its icon`).toBe(true);
      expect(parent.shown, `${parent.title} shows part of its name`).toBeGreaterThan(0);
    }
  });
});
