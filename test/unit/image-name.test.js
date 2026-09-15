const { test, describe } = require('node:test');
const assert = require('node:assert');
const { nameFromUpload } = require('../../public/js/image-name');

describe('nameFromUpload', () => {
  test('drops the extension', () => {
    assert.strictEqual(nameFromUpload('Sunset Beach.png'), 'Sunset Beach');
  });

  test('drops only the last extension', () => {
    assert.strictEqual(nameFromUpload('moodboard.v2.final.jpeg'), 'moodboard.v2.final');
  });

  test('keeps a name that has no extension', () => {
    assert.strictEqual(nameFromUpload('scan'), 'scan');
  });

  test('keeps a leading dot that is not an extension separator', () => {
    assert.strictEqual(nameFromUpload('.hidden'), '.hidden');
  });

  test('drops any directory part, with either separator', () => {
    assert.strictEqual(nameFromUpload('/home/me/pics/cat.gif'), 'cat');
    assert.strictEqual(nameFromUpload('C:\\Users\\me\\dog.webp'), 'dog');
  });

  test('trims surrounding whitespace', () => {
    assert.strictEqual(nameFromUpload('  spaced out .png'), 'spaced out');
  });

  test('returns null when there is no usable name', () => {
    assert.strictEqual(nameFromUpload(undefined), null);
    assert.strictEqual(nameFromUpload(null), null);
    assert.strictEqual(nameFromUpload(''), null);
    assert.strictEqual(nameFromUpload('   '), null);
    assert.strictEqual(nameFromUpload(' .png'), null);
  });
});
