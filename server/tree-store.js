const fs = require('fs').promises;

function defaultTree() {
  return {
    rootCanvases: ['main'],
    canvases: {
      main: {
        name: 'Main Canvas',
        children: [],
        parent: null
      }
    }
  };
}

// Every access to the tree file runs through one queue. A handler reads the
// tree, changes it and writes it back across several awaits, so two requests
// left to interleave would each write over the other's change. Writes land in
// a temp file renamed over the original, so a reader never sees a partial file.
function createTreeStore(treeFile) {
  const tempFile = `${treeFile}.${process.pid}.tmp`;
  let tail = Promise.resolve();

  function enqueue(task) {
    const run = tail.then(task);
    tail = run.catch(() => {});
    return run;
  }

  async function save(tree) {
    await fs.writeFile(tempFile, JSON.stringify(tree, null, 2));
    await fs.rename(tempFile, treeFile);
  }

  async function load() {
    try {
      return JSON.parse(await fs.readFile(treeFile, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const tree = defaultTree();
      await save(tree);
      return tree;
    }
  }

  return {
    read: () => enqueue(load),

    replace: (tree) => enqueue(async () => {
      await save(tree);
      return tree;
    }),

    // mutate changes the tree in place; if it throws, nothing is written.
    update: (mutate) => enqueue(async () => {
      const tree = await load();
      mutate(tree);
      await save(tree);
      return tree;
    })
  };
}

module.exports = { createTreeStore };
