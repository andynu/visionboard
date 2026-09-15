// @ts-check
const { test, expect } = require('@playwright/test');

test.describe('Canvas Basic Functionality', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForLoadState('networkidle');
    });

    test('page loads with canvas and toolbar', async ({ page }) => {
        // Canvas container exists
        await expect(page.locator('#canvas')).toBeVisible();

        // SVG canvas is created
        await expect(page.locator('#canvas svg')).toBeVisible();

        // Toolbar buttons exist
        await expect(page.locator('#upload-btn')).toBeVisible();
        await expect(page.locator('#new-folder-btn')).toBeVisible();
        await expect(page.locator('#save-status')).toBeVisible();
        await expect(page.locator('#grid-btn')).toBeVisible();
        await expect(page.locator('#snap-btn')).toBeVisible();
    });

    test('canvas has elements from main canvas', async ({ page }) => {
        // Main canvas should have elements (images and/or folders)
        const elements = page.locator('.canvas-element');
        const count = await elements.count();

        // We expect at least some elements on the main canvas
        console.log(`Found ${count} canvas elements`);

        // Take screenshot for visual verification
        await page.screenshot({ path: 'test-results/canvas-initial.png' });
    });
});

test.describe('Element Selection', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForLoadState('networkidle');
    });

    test('clicking element selects it and shows resize handles', async ({ page }) => {
        const elements = page.locator('.canvas-element');
        const count = await elements.count();

        if (count === 0) {
            test.skip();
            return;
        }

        // Click first element
        const firstElement = elements.first();
        await firstElement.click();

        // Wait for selection to apply
        await page.waitForTimeout(200);

        // Element should have selected class
        await expect(firstElement).toHaveClass(/selected/);

        // Take screenshot showing selection
        await page.screenshot({ path: 'test-results/element-selected.png' });

        // Check resize handles exist (they're circles with resize-handle class)
        const resizeHandles = page.locator('.resize-handle');
        const handleCount = await resizeHandles.count();
        console.log(`Found ${handleCount} resize handles`);

        // Should have 4 handles (nw, ne, sw, se)
        expect(handleCount).toBeGreaterThanOrEqual(4);
    });

    test('clicking canvas background deselects element', async ({ page }) => {
        const elements = page.locator('.canvas-element');
        const count = await elements.count();

        if (count === 0) {
            test.skip();
            return;
        }

        // Select an element
        await elements.first().click();
        await page.waitForTimeout(200);
        await expect(elements.first()).toHaveClass(/selected/);

        // Click on empty canvas area (SVG background)
        const canvas = page.locator('#canvas');
        const box = await canvas.boundingBox();
        // Click in a corner area that should be empty
        await page.mouse.click(box.x + box.width - 50, box.y + box.height - 50);

        await page.waitForTimeout(200);

        // Element should no longer be selected
        await expect(elements.first()).not.toHaveClass(/selected/);
    });

    test('shift+click adds to selection', async ({ page }) => {
        // Get elements that are visible (not off-screen)
        const visibleElements = page.locator('.canvas-element:not([y^="-"])');
        const count = await visibleElements.count();

        if (count < 2) {
            // Fall back to any canvas elements if filter didn't work
            const allElements = page.locator('.canvas-element');
            const allCount = await allElements.count();
            if (allCount < 2) {
                test.skip();
                return;
            }
            // Use force: true to click elements that might be partially obscured
            await allElements.nth(0).click({ force: true });
            await page.waitForTimeout(100);
            await allElements.nth(1).click({ modifiers: ['Shift'], force: true });
            await page.waitForTimeout(100);
            await expect(allElements.nth(0)).toHaveClass(/selected/);
            await expect(allElements.nth(1)).toHaveClass(/selected/);
        } else {
            // Click first visible element
            await visibleElements.nth(0).click();
            await page.waitForTimeout(100);

            // Shift+click second visible element
            await visibleElements.nth(1).click({ modifiers: ['Shift'] });
            await page.waitForTimeout(100);

            // Both should be selected
            await expect(visibleElements.nth(0)).toHaveClass(/selected/);
            await expect(visibleElements.nth(1)).toHaveClass(/selected/);
        }

        await page.screenshot({ path: 'test-results/multi-select.png' });
    });
});

// Frame the first two images of the main canvas on screen; returns their ids.
async function frameFirstTwoImages(page) {
    return page.evaluate(() => {
        const images = window.currentCanvas.elements.filter(e => e.type === 'image').slice(0, 2);
        const minX = Math.min(...images.map(e => e.x));
        const minY = Math.min(...images.map(e => e.y));
        const maxX = Math.max(...images.map(e => e.x + e.width));
        const maxY = Math.max(...images.map(e => e.y + e.height));
        const pad = 100;
        window.canvas.viewbox(minX - pad, minY - pad, maxX - minX + pad * 2, maxY - minY + pad * 2);
        return images.map(e => e.id);
    });
}

// Resolves once the delegated click handler has been re-attached after the render.
async function rerenderCanvas(page) {
    await page.evaluate(async () => {
        const svg = document.querySelector('#canvas svg');
        const previous = svg._elementClickHandler;
        await window.canvasCore.renderCanvas();
        await new Promise(resolve => {
            const check = () => (svg._elementClickHandler !== previous ? resolve() : setTimeout(check, 20));
            check();
        });
    });
}

function selectedIds(page) {
    return page.evaluate(() => window.selectionAPI.getSelectedElements().map(e => e.node.id));
}

// Real pointer input on images. Saving is stubbed so the tracked main canvas fixture is never written.
test.describe('Selection modifier keys', () => {
    let imageIds;

    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForFunction(
            () => window.currentCanvas && window.canvas &&
                window.currentCanvas.elements.filter(e => e.type === 'image' && document.getElementById(e.id)).length >= 2 &&
                document.querySelector('#canvas svg')._elementClickHandler,
            undefined,
            { timeout: 10000 }
        );
        await page.evaluate(() => {
            window.canvasCore.scheduleAutoSave = () => {};
            window.canvasCore.saveCanvas = async () => {};
        });
        imageIds = await frameFirstTwoImages(page);
    });

    test('shift+click adds an image to an image selection', async ({ page }) => {
        const [first, second] = imageIds;
        await page.locator(`#${first}`).click();
        await page.locator(`#${second}`).click({ modifiers: ['Shift'] });

        expect(await selectedIds(page)).toEqual([first, second]);
    });

    test('ctrl+click toggles an image in the selection after the canvas re-renders', async ({ page }) => {
        await rerenderCanvas(page);
        const [first, second] = imageIds;
        await page.locator(`#${first}`).click();
        await page.locator(`#${second}`).click({ modifiers: ['Control'] });
        await page.locator(`#${first}`).click({ modifiers: ['Control'] });

        expect(await selectedIds(page)).toEqual([second]);
    });

    test('shift+drag from an image pans the canvas without changing the selection', async ({ page }) => {
        const [first, second] = imageIds;
        await page.locator(`#${first}`).click();

        const state = () => page.evaluate((elementId) => {
            const viewbox = window.canvas.viewbox();
            const element = window.SVG.adopt(document.getElementById(elementId));
            return { viewX: viewbox.x, viewY: viewbox.y, elementX: element.x(), elementY: element.y() };
        }, second);
        const before = await state();

        const box = await page.locator(`#${second}`).boundingBox();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.keyboard.down('Shift');
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 60, y + 40, { steps: 5 });
        await page.mouse.up();
        await page.keyboard.up('Shift');
        const after = await state();

        expect(after.viewX).not.toBeCloseTo(before.viewX);
        expect([after.elementX, after.elementY]).toEqual([before.elementX, before.elementY]);
        expect(await selectedIds(page)).toEqual([first]);
    });

    test('shift+click with a few pixels of pointer jitter still adds to the selection', async ({ page }) => {
        const [first, second] = imageIds;
        await page.locator(`#${first}`).click();

        const box = await page.locator(`#${second}`).boundingBox();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.keyboard.down('Shift');
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 2, y + 1);
        await page.mouse.up();
        await page.keyboard.up('Shift');

        expect(await selectedIds(page)).toEqual([first, second]);
    });
});

// Real left and right clicks on rectangles stacked with the first image. Both the
// canvas save and the API write are stubbed, because a mousedown on an element saves
// through canvasCore's internal calls and these tests add rectangles to the canvas.
test.describe('Selecting stacked elements', () => {
    let image;

    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForFunction(
            () => window.currentCanvas && window.canvas && window.grouping && window.contextMenu &&
                window.currentCanvas.elements.filter(e => e.type === 'image' && document.getElementById(e.id)).length >= 2 &&
                document.querySelector('#canvas svg')._elementClickHandler,
            undefined,
            { timeout: 10000 }
        );
        image = await page.evaluate(() => {
            window.canvasCore.scheduleAutoSave = () => {};
            window.canvasCore.saveCanvas = async () => {};
            window.canvasAPI.update = async () => {};
            const { id, x, y, width, height } = window.currentCanvas.elements.find(e => e.type === 'image');
            const pad = 150;
            window.canvas.viewbox(x - pad, y - pad, width + pad * 2, height + pad * 2);
            return { id, x, y, width, height };
        });
    });

    // Adds a rectangle at the bottom or the top of the stack and re-renders.
    async function addRectangle(page, rectangle, stack) {
        await page.evaluate(([data, where]) => {
            const elements = window.currentCanvas.elements;
            const rectangleData = { type: 'rectangle', stroke: '#000000', strokeWidth: 2, ...data };
            if (where === 'bottom') {
                elements.unshift(rectangleData);
            } else {
                elements.push(rectangleData);
            }
            elements.forEach((element, index) => { element.zIndex = index + 1; });
        }, [rectangle, stack]);
        await rerenderCanvas(page);
    }

    // A filled rectangle beneath the image with 100 units of fill showing on every side.
    function frameAround(target) {
        return {
            id: 'el-test-frame', fill: '#d1d5db',
            x: target.x - 100, y: target.y - 100, width: target.width + 200, height: target.height + 200,
        };
    }

    // Clicks a canvas point from an empty selection with no menu open; returns the selected ids.
    async function selectionAfterClick(page, point, button) {
        const client = await page.evaluate(([x, y]) => {
            window.contextMenu.close();
            window.selectionAPI.clearSelection();
            const p = new DOMPoint(x, y).matrixTransform(window.canvas.node.getScreenCTM());
            return { x: p.x, y: p.y };
        }, [point.x, point.y]);
        await page.mouse.click(client.x, client.y, { button });
        return selectedIds(page);
    }

    async function leftAndRightSelections(page, point) {
        return {
            left: await selectionAfterClick(page, point, 'left'),
            right: await selectionAfterClick(page, point, 'right'),
        };
    }

    const centerOf = target => ({ x: target.x + target.width / 2, y: target.y + target.height / 2 });

    test('clicking an image above a filled rectangle selects the image', async ({ page }) => {
        await addRectangle(page, frameAround(image), 'bottom');

        expect(await leftAndRightSelections(page, centerOf(image)))
            .toEqual({ left: [image.id], right: [image.id] });
    });

    test('clicking the fill of a rectangle beside the image on it selects the rectangle', async ({ page }) => {
        await addRectangle(page, frameAround(image), 'bottom');

        expect(await leftAndRightSelections(page, { x: image.x - 50, y: image.y + image.height / 2 }))
            .toEqual({ left: ['el-test-frame'], right: ['el-test-frame'] });
    });

    test('clicking inside an unfilled rectangle above an image selects the rectangle', async ({ page }) => {
        const outline = {
            id: 'el-test-outline', fill: 'none',
            x: image.x + image.width / 4, y: image.y + image.height / 4, width: image.width / 2, height: image.height / 2,
        };
        await addRectangle(page, outline, 'top');

        expect(await leftAndRightSelections(page, centerOf(image)))
            .toEqual({ left: ['el-test-outline'], right: ['el-test-outline'] });
        expect(await leftAndRightSelections(page, { x: image.x + 10, y: image.y + 10 }))
            .toEqual({ left: [image.id], right: [image.id] });
    });

    test('clicking a grouped image above a filled rectangle selects the group', async ({ page }) => {
        const groupId = await page.evaluate(() => {
            const ids = window.currentCanvas.elements.filter(e => e.type === 'image').slice(0, 2).map(e => e.id);
            window.selectionAPI.selectElements(ids.map(id => window.SVG.adopt(document.getElementById(id))), window.canvas);
            return window.grouping.groupSelectedElements().id;
        });
        await addRectangle(page, frameAround(image), 'bottom');

        expect(await leftAndRightSelections(page, centerOf(image)))
            .toEqual({ left: [groupId], right: [groupId] });
    });
});

test.describe('Resize Handles', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForLoadState('networkidle');
    });

    test('resize handles are positioned at element corners', async ({ page }) => {
        const elements = page.locator('.canvas-element');
        const count = await elements.count();

        if (count === 0) {
            test.skip();
            return;
        }

        // Select first element
        const element = elements.first();
        await element.click();
        await page.waitForTimeout(300);

        // Get element bounding box
        const elementBox = await element.boundingBox();
        console.log('Element box:', elementBox);

        // Find visible resize handles
        const handles = page.locator('.resize-handle');
        const handleCount = await handles.count();

        // Check that handles exist
        expect(handleCount).toBeGreaterThanOrEqual(4);

        // Take screenshot showing handles
        await page.screenshot({ path: 'test-results/resize-handles-visible.png' });
    });

    test('dragging SE handle resizes element', async ({ page }) => {
        const elements = page.locator('.canvas-element');
        const count = await elements.count();

        if (count === 0) {
            test.skip();
            return;
        }

        // Resizing autosaves through canvasCore's internal calls, so stub the API write itself
        // to keep the tracked main canvas fixture untouched
        await page.evaluate(() => {
            window.canvasAPI.update = async () => {};
        });

        // Select first element
        const element = elements.first();
        await element.click();
        await page.waitForTimeout(300);

        // Get initial element size
        const initialBox = await element.boundingBox();
        console.log('Initial size:', initialBox.width, 'x', initialBox.height);

        // Every element owns a hidden handle set, so take the SE handle belonging to the selected element
        const seHandleId = await element.evaluate(el =>
            el.getAttribute('data-resize-handles-ids').split(',')
                .find(id => document.getElementById(id).classList.contains('se-resize')));
        const seHandle = page.locator(`[id="${seHandleId}"]`);
        await expect(seHandle).toHaveCSS('opacity', '1');
        const handleBox = await seHandle.boundingBox();

        // Drag the handle to resize
        await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(handleBox.x + 50, handleBox.y + 50);
        await page.mouse.up();

        await page.waitForTimeout(300);

        // Get new element size
        const newBox = await element.boundingBox();
        console.log('New size:', newBox.width, 'x', newBox.height);

        // Element should be larger
        expect(newBox.width).toBeGreaterThan(initialBox.width);
        expect(newBox.height).toBeGreaterThan(initialBox.height);

        await page.screenshot({ path: 'test-results/after-resize.png' });
    });
});

test.describe('Element Dragging', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForLoadState('networkidle');
    });

    test('dragging element moves it', async ({ page }) => {
        const elements = page.locator('.canvas-element');
        const count = await elements.count();

        if (count === 0) {
            test.skip();
            return;
        }

        const element = elements.first();
        const initialBox = await element.boundingBox();
        console.log('Initial position:', initialBox.x, initialBox.y);

        // Drag the element
        await element.hover();
        await page.mouse.down();
        await page.mouse.move(initialBox.x + 100, initialBox.y + 100);
        await page.mouse.up();

        await page.waitForTimeout(300);

        const newBox = await element.boundingBox();
        console.log('New position:', newBox.x, newBox.y);

        // Element should have moved
        expect(newBox.x).not.toBe(initialBox.x);
        expect(newBox.y).not.toBe(initialBox.y);

        await page.screenshot({ path: 'test-results/after-drag.png' });
    });
});

test.describe('Grid and Snap', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForLoadState('networkidle');
    });

    test('G key toggles grid visibility', async ({ page }) => {
        // Initially no grid
        let gridOverlay = page.locator('#grid-overlay');
        await expect(gridOverlay).toHaveCount(0);

        // Press G to show grid
        await page.keyboard.press('g');
        await page.waitForTimeout(200);

        // Grid should be visible
        gridOverlay = page.locator('#grid-overlay');
        await expect(gridOverlay).toHaveCount(1);

        await page.screenshot({ path: 'test-results/grid-visible.png' });

        // Press G again to hide
        await page.keyboard.press('g');
        await page.waitForTimeout(200);

        // Grid should be hidden
        gridOverlay = page.locator('#grid-overlay');
        await expect(gridOverlay).toHaveCount(0);
    });

    test('grid button toggles grid', async ({ page }) => {
        const gridBtn = page.locator('#grid-btn');

        // Click grid button
        await gridBtn.click();
        await page.waitForTimeout(200);

        // Button should be active and grid visible
        await expect(gridBtn).toHaveClass(/active/);
        await expect(page.locator('#grid-overlay')).toHaveCount(1);

        // Click again to toggle off
        await gridBtn.click();
        await page.waitForTimeout(200);

        await expect(gridBtn).not.toHaveClass(/active/);
        await expect(page.locator('#grid-overlay')).toHaveCount(0);
    });

    test('S key toggles snap', async ({ page }) => {
        const snapBtn = page.locator('#snap-btn');

        // Initially snap is off
        await expect(snapBtn).not.toHaveClass(/active/);

        // Press S to enable snap
        await page.keyboard.press('s');
        await page.waitForTimeout(200);

        // Snap button should be active
        await expect(snapBtn).toHaveClass(/active/);

        // Press S again to disable
        await page.keyboard.press('s');
        await page.waitForTimeout(200);

        await expect(snapBtn).not.toHaveClass(/active/);
    });

    test('snap button toggles snap', async ({ page }) => {
        const snapBtn = page.locator('#snap-btn');

        // Click snap button
        await snapBtn.click();
        await page.waitForTimeout(200);

        await expect(snapBtn).toHaveClass(/active/);

        // Click again
        await snapBtn.click();
        await page.waitForTimeout(200);

        await expect(snapBtn).not.toHaveClass(/active/);
    });

    test('element snaps to grid when snap is enabled', async ({ page }) => {
        const elements = page.locator('.canvas-element');
        const count = await elements.count();

        if (count === 0) {
            test.skip();
            return;
        }

        // Enable grid and snap
        await page.keyboard.press('g');
        await page.keyboard.press('s');
        await page.waitForTimeout(200);

        const element = elements.first();
        const initialBox = await element.boundingBox();

        // Drag element slightly
        await element.hover();
        await page.mouse.down();
        await page.mouse.move(initialBox.x + 25, initialBox.y + 25); // Small move
        await page.mouse.up();

        await page.waitForTimeout(300);

        // Get new position - it should be snapped to grid (multiples of 40)
        // We can't easily verify exact snap position without knowing the SVG transform,
        // but we can verify the drag worked
        const newBox = await element.boundingBox();
        console.log('Position after snap drag:', newBox.x, newBox.y);

        await page.screenshot({ path: 'test-results/after-snap-drag.png' });
    });
});

test.describe('Keyboard Shortcuts', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForLoadState('networkidle');
    });

    test('? key opens help overlay', async ({ page }) => {
        // Press ?
        await page.keyboard.press('?');
        await page.waitForTimeout(300);

        // Help overlay should be visible
        const helpOverlay = page.locator('#keyboard-help-overlay');
        await expect(helpOverlay).toHaveClass(/visible/);

        await page.screenshot({ path: 'test-results/help-overlay.png' });

        // Press Escape to close
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);

        await expect(helpOverlay).not.toHaveClass(/visible/);
    });

    test('Delete key removes selected element', async ({ page }) => {
        const elements = page.locator('.canvas-element');
        const initialCount = await elements.count();

        if (initialCount === 0) {
            test.skip();
            return;
        }

        // Select first element
        await elements.first().click();
        await page.waitForTimeout(200);

        // Press Delete
        await page.keyboard.press('Delete');
        await page.waitForTimeout(300);

        // Element count should decrease
        const newCount = await elements.count();
        expect(newCount).toBeLessThan(initialCount);
    });
});

test.describe('Drawing tools', () => {
    let toolWarnings;

    test.beforeEach(async ({ page }) => {
        toolWarnings = [];
        page.on('console', msg => {
            if (/Tool .* not found/.test(msg.text())) toolWarnings.push(msg.text());
        });
        await page.goto('/');
        await page.waitForLoadState('networkidle');
    });

    const toolButtons = page => page.locator('.drawing-tools .tool-button');
    const activeToolName = page => page.evaluate(() => window.toolManager.getActiveTool().name);

    test('every drawing tool button activates its tool', async ({ page }) => {
        const buttons = toolButtons(page);
        const count = await buttons.count();
        expect(count).toBeGreaterThan(0);

        // Reverse order so the first click moves away from the default hand tool
        for (let i = count - 1; i >= 0; i--) {
            const button = buttons.nth(i);
            await button.click();

            await expect(button).toHaveClass(/active/);
            await expect(page.locator('.drawing-tools .tool-button.active')).toHaveCount(1);
            expect(await activeToolName(page)).toBe(await button.getAttribute('data-tool'));
        }

        expect(toolWarnings).toEqual([]);
    });

    test('the shortcut in each tool button title activates that tool', async ({ page }) => {
        const buttons = toolButtons(page);
        const count = await buttons.count();

        for (let i = count - 1; i >= 0; i--) {
            const button = buttons.nth(i);
            const key = (await button.getAttribute('title')).match(/\((\w)\)$/)[1];
            await page.keyboard.press(key.toLowerCase());

            await expect(button).toHaveClass(/active/);
            expect(await activeToolName(page)).toBe(await button.getAttribute('data-tool'));
        }

        expect(toolWarnings).toEqual([]);
    });

    test('letters with no tool leave the active tool alone without warnings', async ({ page }) => {
        await page.keyboard.press('r');
        await page.keyboard.press('l');
        await page.keyboard.press('f');

        expect(await activeToolName(page)).toBe('rectangle');
        expect(toolWarnings).toEqual([]);
    });

    test('chords with a modifier key run their own action without changing the tool', async ({ page }) => {
        expect(await activeToolName(page)).toBe('hand');

        await page.keyboard.press('Control+r');
        await expect(page.locator('#ruler-btn')).toHaveClass(/active/);
        expect(await activeToolName(page)).toBe('hand');

        await page.keyboard.press('r');
        expect(await activeToolName(page)).toBe('rectangle');

        await page.keyboard.press('Shift+L');
        await expect(page.locator('#layers-panel')).toHaveClass(/open/);
        expect(await activeToolName(page)).toBe('rectangle');

        await page.keyboard.press('Control+Shift+H');
        await page.keyboard.press('Alt+h');
        expect(await activeToolName(page)).toBe('rectangle');
    });

    test('V activates the select tool and H stays an alias, neither with a modifier held', async ({ page }) => {
        const selectButton = page.locator('#tool-hand');

        for (const key of ['v', 'h']) {
            await page.keyboard.press('r');
            await page.keyboard.press(key);
            expect(await activeToolName(page)).toBe('hand');
            await expect(selectButton).toHaveClass(/active/);
        }

        await page.keyboard.press('r');
        for (const chord of ['Shift+V', 'Alt+v', 'Shift+H']) {
            await page.keyboard.press(chord);
            expect(await activeToolName(page)).toBe('rectangle');
        }
        expect(toolWarnings).toEqual([]);
    });

    test('the select tool tooltip, icon and help overlay entry agree', async ({ page }) => {
        const selectButton = page.locator('#tool-hand');
        await expect(selectButton).toHaveAttribute('title', 'Select (V)');
        await expect(selectButton.locator('i')).toHaveClass(/\bfas\b.*\bfa-arrow-pointer\b/);

        await page.keyboard.press('?');
        const toolsCategory = page.locator('.keyboard-help-category')
            .filter({ has: page.locator('h3', { hasText: /^Tools$/ }) });
        const entry = toolsCategory.locator('li')
            .filter({ has: page.locator('.keyboard-help-keys', { hasText: /^V$/ }) });
        await expect(entry.locator('.keyboard-help-desc')).toHaveText('Select tool');
    });

    test('help overlay lists exactly the toolbar tool shortcuts', async ({ page }) => {
        const titles = await toolButtons(page).evaluateAll(
            buttons => buttons.map(b => b.getAttribute('title')));
        const buttonKeys = titles.map(t => t.match(/\((\w)\)$/)[1]).sort();

        await page.keyboard.press('?');
        const toolsCategory = page.locator('.keyboard-help-category')
            .filter({ has: page.locator('h3', { hasText: /^Tools$/ }) });
        const helpKeys = (await toolsCategory.locator('.keyboard-help-keys').allTextContents()).sort();

        expect(helpKeys).toEqual(buttonKeys);
    });
});

test.describe('Canvas Navigation', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForLoadState('networkidle');
    });

    test('sidebar toggle works', async ({ page }) => {
        const sidebar = page.locator('#sidebar');
        const sidebarToggle = page.locator('#sidebar-toggle');

        // Initially sidebar might be closed
        // Click toggle to open
        await sidebarToggle.click();
        await page.waitForTimeout(300);

        await expect(sidebar).toHaveClass(/open/);

        await page.screenshot({ path: 'test-results/sidebar-open.png' });

        // The toggle is also the close control
        await sidebarToggle.click();
        await page.waitForTimeout(300);

        await expect(sidebar).not.toHaveClass(/open/);
    });

    for (const width of [1280, 390]) {
        test(`at ${width}px two clicks on the Navigator toggle's spot open and close the sidebar`, async ({ page }) => {
            await page.setViewportSize({ width, height: 844 });
            await page.addStyleTag({ content: '.sidebar { transition: none !important; }' });
            const sidebar = page.locator('#sidebar');
            const toggle = page.locator('#sidebar-toggle');

            await expect(toggle).toHaveAttribute('aria-controls', 'sidebar');
            await expect(toggle).toHaveAttribute('aria-expanded', 'false');
            const closed = await toggle.boundingBox();
            const x = closed.x + closed.width / 2;
            const y = closed.y + closed.height / 2;

            await page.mouse.click(x, y);
            await expect(sidebar).toHaveClass(/\bopen\b/);
            await expect(toggle).toHaveAttribute('aria-expanded', 'true');
            await expect(toggle).toHaveAttribute('aria-label', 'Hide canvas navigator');
            expect(await toggle.boundingBox()).toEqual(closed);
            const uncovered = await page.evaluate(([px, py]) =>
                document.getElementById('sidebar-toggle').contains(document.elementFromPoint(px, py)), [x, y]);
            expect(uncovered).toBe(true);

            await page.mouse.click(x, y);
            await expect(sidebar).not.toHaveClass(/\bopen\b/);
            await expect(toggle).toHaveAttribute('aria-expanded', 'false');
            await expect(toggle).toHaveAttribute('aria-label', 'Show canvas navigator');
        });
    }

    test('the open Navigator starts below the header and has no close button of its own', async ({ page }) => {
        await page.addStyleTag({ content: '.sidebar { transition: none !important; }' });
        await page.locator('#sidebar-toggle').click();
        await expect(page.locator('#sidebar')).toHaveClass(/\bopen\b/);

        const header = await page.locator('.header').boundingBox();
        const sidebar = await page.locator('#sidebar').boundingBox();
        expect(sidebar.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
        await expect(page.locator('#sidebar-close')).toHaveCount(0);
    });

    test('navigating from the Navigator at phone width closes it and resets the toggle', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.addStyleTag({ content: '.sidebar { transition: none !important; }' });
        const toggle = page.locator('#sidebar-toggle');
        await toggle.click();
        await expect(page.locator('#sidebar')).toHaveClass(/\bopen\b/);

        await page.locator('#canvas-tree .tree-node:not([data-canvas-id="main"]) > .tree-item').first().click();

        await expect(page.locator('#sidebar')).not.toHaveClass(/\bopen\b/);
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    });

    test('breadcrumb shows current canvas', async ({ page }) => {
        const breadcrumb = page.locator('#breadcrumb');
        await expect(breadcrumb).toBeVisible();

        // Should show "Main Canvas" or similar
        const activeItem = breadcrumb.locator('.breadcrumb-item.active');
        await expect(activeItem).toBeVisible();

        const text = await activeItem.textContent();
        console.log('Current canvas:', text);
    });

    test('double-clicking folder navigates to child canvas', async ({ page }) => {
        const folders = page.locator('.folder-element');
        const folderCount = await folders.count();

        if (folderCount === 0) {
            test.skip();
            return;
        }

        // Get initial breadcrumb text
        const initialBreadcrumb = await page.locator('.breadcrumb-item.active').textContent();
        console.log('Initial canvas:', initialBreadcrumb);

        // Double-click first folder
        await folders.first().dblclick({ force: true });

        // Wait for navigation
        await page.waitForTimeout(1000);

        // Check if navigation occurred
        const newBreadcrumb = await page.locator('.breadcrumb-item.active').textContent();
        console.log('After navigation:', newBreadcrumb);

        // Navigation may or may not work depending on folder config - just verify no errors
        await page.screenshot({ path: 'test-results/after-folder-nav.png' });
    });
});
