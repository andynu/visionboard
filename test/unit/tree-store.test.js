const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { createTreeStore } = require('../../server/tree-store');

describe('createTreeStore', () => {
  let dir;
  let treeFile;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'visionboard-tree-store-'));
    treeFile = path.join(dir, 'tree.json');
  });

  afterEach(async () => {
    for (const name of await fs.readdir(dir)) {
      await fs.unlink(path.join(dir, name));
    }
    await fs.rmdir(dir);
  });

  test('read creates the default tree when the file is missing', async () => {
    const store = createTreeStore(treeFile);
    const tree = await store.read();

    assert.deepStrictEqual(tree.rootCanvases, ['main']);
    assert.strictEqual(tree.canvases.main.name, 'Main Canvas');
    assert.deepStrictEqual(JSON.parse(await fs.readFile(treeFile, 'utf8')), tree);
  });

  test('concurrent updates all persist', async () => {
    const store = createTreeStore(treeFile);
    const ids = Array.from({ length: 50 }, (_, i) => `canvas-${i}`);

    await Promise.all(ids.map((id) => store.update((tree) => {
      tree.rootCanvases.push(id);
    })));

    const tree = await store.read();
    assert.deepStrictEqual(ids.filter((id) => !tree.rootCanvases.includes(id)), []);
  });

  test('a throwing update writes nothing and does not block later updates', async () => {
    const store = createTreeStore(treeFile);
    const before = await store.read();

    await assert.rejects(
      store.update((tree) => {
        tree.rootCanvases.push('discarded');
        throw new Error('boom');
      }),
      /boom/
    );
    assert.deepStrictEqual(await store.read(), before);

    await store.update((tree) => {
      tree.rootCanvases.push('after');
    });
    assert.ok((await store.read()).rootCanvases.includes('after'));
  });

  test('replace writes the given tree and leaves no temp file behind', async () => {
    const store = createTreeStore(treeFile);
    const tree = {
      rootCanvases: ['other'],
      canvases: { other: { name: 'Other', children: [], parent: null } },
    };

    assert.deepStrictEqual(await store.replace(tree), tree);
    assert.deepStrictEqual(await store.read(), tree);
    assert.deepStrictEqual(await fs.readdir(dir), ['tree.json']);
  });
});
