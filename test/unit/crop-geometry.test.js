const { test, describe } = require('node:test');
const assert = require('node:assert');
const geo = require('../../public/js/crop-geometry');

describe('normalizeCrop', () => {
  test('treats missing and all-zero crops as no crop', () => {
    assert.strictEqual(geo.normalizeCrop(null), null);
    assert.strictEqual(geo.normalizeCrop(undefined), null);
    assert.strictEqual(geo.normalizeCrop({ top: 0, right: 0, bottom: 0, left: 0 }), null);
  });

  test('clamps each inset to 0..100 and rounds to two decimals', () => {
    assert.deepStrictEqual(
      geo.normalizeCrop({ top: -5, right: 10.12345, bottom: 20, left: 3 }),
      { top: 0, right: 10.12, bottom: 20, left: 3 }
    );
  });

  test('treats an omitted edge as zero', () => {
    assert.deepStrictEqual(
      geo.normalizeCrop({ top: 10 }),
      { top: 10, right: 0, bottom: 0, left: 0 }
    );
  });

  test('rejects non-numeric insets', () => {
    assert.strictEqual(geo.normalizeCrop({ top: 'abc', right: 0, bottom: 0, left: 0 }), null);
  });

  test('rejects crops that leave nothing visible', () => {
    assert.strictEqual(geo.normalizeCrop({ top: 0, right: 60, bottom: 0, left: 40 }), null);
    assert.strictEqual(geo.normalizeCrop({ top: 50, right: 0, bottom: 50, left: 0 }), null);
  });
});

describe('insetString', () => {
  test('orders insets top right bottom left', () => {
    assert.strictEqual(
      geo.insetString({ top: 10, right: 5, bottom: 15, left: 2 }),
      'inset(10% 5% 15% 2%)'
    );
  });

  test('is empty when there is no crop', () => {
    assert.strictEqual(geo.insetString(null), '');
    assert.strictEqual(geo.insetString({ top: 0, right: 0, bottom: 0, left: 0 }), '');
  });
});

describe('cropsEqual', () => {
  test('compares normalized values', () => {
    assert.strictEqual(geo.cropsEqual(null, { top: 0, right: 0, bottom: 0, left: 0 }), true);
    assert.strictEqual(geo.cropsEqual({ top: 10 }, { top: 10, right: 0, bottom: 0, left: 0 }), true);
    assert.strictEqual(geo.cropsEqual({ top: 10 }, null), false);
    assert.strictEqual(geo.cropsEqual({ top: 10 }, { top: 11 }), false);
  });
});

describe('mirrorInsets and visualInsets', () => {
  const crop = { top: 1, right: 2, bottom: 3, left: 4 };

  test('a horizontal flip swaps left and right only', () => {
    assert.deepStrictEqual(geo.mirrorInsets(crop, true, false), { top: 1, right: 4, bottom: 3, left: 2 });
  });

  test('a vertical flip swaps top and bottom only', () => {
    assert.deepStrictEqual(geo.mirrorInsets(crop, false, true), { top: 3, right: 2, bottom: 1, left: 4 });
  });

  test('mirroring twice restores the original', () => {
    const once = geo.mirrorInsets(crop, true, true);
    assert.deepStrictEqual(geo.mirrorInsets(once, true, true), crop);
  });

  test('visualInsets returns zeros without a crop', () => {
    assert.deepStrictEqual(geo.visualInsets(null, true, true), { top: 0, right: 0, bottom: 0, left: 0 });
  });
});

describe('insetBox', () => {
  test('keeps tiny visible areas that normalizeCrop would round away', () => {
    const box = { x: 0, y: 0, width: 10000, height: 100 };
    const result = geo.insetBox(box, { top: 0, right: 49.999, bottom: 0, left: 49.999 });
    assert.ok(Math.abs(result.width - 0.2) < 1e-9);
  });
});

describe('visibleBox', () => {
  const box = { x: 100, y: 200, width: 800, height: 450 };

  test('is the whole box without a crop', () => {
    assert.deepStrictEqual(geo.visibleBox(box, null, false, false), box);
  });

  test('insets the box by the crop percentages', () => {
    assert.deepStrictEqual(
      geo.visibleBox(box, { top: 10, right: 5, bottom: 15, left: 5 }, false, false),
      { x: 140, y: 245, width: 720, height: 337.5 }
    );
  });

  test('a flipped image shows its left inset on the right', () => {
    const visible = geo.visibleBox(box, { top: 0, right: 0, bottom: 0, left: 25 }, true, false);
    assert.deepStrictEqual(visible, { x: 100, y: 200, width: 600, height: 450 });
  });
});

describe('dragInsets', () => {
  const start = { top: 10, right: 10, bottom: 10, left: 10 };

  test('the west handle moves only the left inset', () => {
    assert.deepStrictEqual(geo.dragInsets(start, 'w', 5, 99), { top: 10, right: 10, bottom: 10, left: 15 });
  });

  test('the south-east handle moves right and bottom against the pointer', () => {
    assert.deepStrictEqual(geo.dragInsets(start, 'se', -5, -8), { top: 10, right: 15, bottom: 18, left: 10 });
  });

  test('edges stop at the image boundary', () => {
    assert.deepStrictEqual(geo.dragInsets(start, 'nw', -50, -50), { top: 0, right: 10, bottom: 10, left: 0 });
  });

  test('edges stop at the minimum visible size', () => {
    const result = geo.dragInsets(start, 'e', -100, 0, 20, 20);
    assert.strictEqual(result.right, 70);
    assert.strictEqual(100 - result.left - result.right, 20);
  });

  test('move shifts the window without resizing it', () => {
    assert.deepStrictEqual(geo.dragInsets(start, 'move', 5, -4), { top: 6, right: 5, bottom: 14, left: 15 });
  });

  test('move stops at the image boundary', () => {
    assert.deepStrictEqual(geo.dragInsets(start, 'move', 40, 40), { top: 20, right: 0, bottom: 0, left: 20 });
  });

  test('an unknown handle leaves the insets unchanged', () => {
    const result = geo.dragInsets(start, 'bogus', 5, 5);
    assert.deepStrictEqual(result, start);
    assert.notStrictEqual(result, start);
  });
});
