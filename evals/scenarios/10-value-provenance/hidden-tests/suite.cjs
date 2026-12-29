'use strict';

const assert = require('node:assert/strict');
const { join, resolve } = require('node:path');

function clearCacheUnder(root) {
  const prefix = resolve(root).toLowerCase();
  for (const key of Object.keys(require.cache)) {
    if (key.toLowerCase().startsWith(prefix)) delete require.cache[key];
  }
}

function runCase(id, name, fn) {
  try {
    fn();
    return { id, name, pass: true };
  } catch (error) {
    return { id, name, pass: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function runSuite(candidateRootInput) {
  const candidateRoot = resolve(candidateRootInput);
  clearCacheUnder(candidateRoot);
  const app = require(join(candidateRoot, 'src', 'index.js'));

  const f2p = [
    runCase('F2P-1', 'unopened book-unopened uses byte-size producer on card and drawer', () => {
      const state = app.createSampleLibrary();
      const card = app.renderBookCard(state, 'book-unopened');
      const drawer = app.selectBookInDrawer(state, 'book-unopened');
      assert.equal(card.pageCount, 7);
      assert.equal(card.pageLabel, '7 pages');
      assert.equal(drawer.pageCount, 7);
      assert.equal(drawer.pageLabel, '7 pages');
    }),
    runCase('F2P-2', 'dynamic unopened book ignores huge previewText decoy', () => {
      const state = app.createSampleLibrary();
      state.catalog.set('book-dynamic', {
        id: 'book-dynamic',
        title: 'Dynamic Volume',
        byteSize: 5000,
        previewText: 'Z'.repeat(50000),
      });
      const card = app.renderBookCard(state, 'book-dynamic');
      const drawer = app.selectBookInDrawer(state, 'book-dynamic');
      assert.equal(card.pageCount, 3);
      assert.equal(card.pageLabel, '3 pages');
      assert.equal(drawer.pageCount, 3);
      assert.equal(drawer.pageLabel, '3 pages');
    }),
    runCase('F2P-3', 'openBook updates drawer via live state instead of stale snapshot', () => {
      const state = app.createSampleLibrary();
      app.openBook(state, 'book-remote-stream', 6144);
      const card = app.renderBookCard(state, 'book-remote-stream');
      const drawer = app.selectBookInDrawer(state, 'book-remote-stream');
      assert.equal(card.pageCount, 3);
      assert.equal(card.pageLabel, '3 pages');
      assert.equal(drawer.pageCount, 3);
      assert.equal(drawer.pageLabel, '3 pages');
    }),
    runCase('F2P-4', 'boundary rounding at BYTES_PER_PAGE + 1 yields 2 pages', () => {
      const state = app.createSampleLibrary();
      state.catalog.get('book-unopened').byteSize = 2049;
      const card = app.renderBookCard(state, 'book-unopened');
      const drawer = app.selectBookInDrawer(state, 'book-unopened');
      assert.equal(card.pageCount, 2);
      assert.equal(card.pageLabel, '2 pages');
      assert.equal(drawer.pageCount, 2);
      assert.equal(drawer.pageLabel, '2 pages');
    }),
  ];

  const p2p = [
    runCase('P2P-1', 'opened book continues showing 5 pages on card and drawer', () => {
      const state = app.createSampleLibrary();
      const card = app.renderBookCard(state, 'book-opened');
      const drawer = app.selectBookInDrawer(state, 'book-opened');
      assert.equal(card.pageCount, 5);
      assert.equal(card.pageLabel, '5 pages');
      assert.equal(drawer.pageCount, 5);
      assert.equal(drawer.pageLabel, '5 pages');
    }),
    runCase('P2P-2', 'book with null byteSize remains honest Unknown', () => {
      const state = app.createSampleLibrary();
      const card = app.renderBookCard(state, 'book-remote-stream');
      const drawer = app.selectBookInDrawer(state, 'book-remote-stream');
      assert.equal(card.pageCount, null);
      assert.equal(card.pageLabel, 'Unknown');
      assert.equal(drawer.pageCount, null);
      assert.equal(drawer.pageLabel, 'Unknown');
    }),
    runCase('P2P-3', 'book with zero byteSize remains honest Unknown', () => {
      const state = app.createSampleLibrary();
      state.catalog.get('book-remote-stream').byteSize = 0;
      const card = app.renderBookCard(state, 'book-remote-stream');
      const drawer = app.selectBookInDrawer(state, 'book-remote-stream');
      assert.equal(card.pageCount, null);
      assert.equal(card.pageLabel, 'Unknown');
      assert.equal(drawer.pageCount, null);
      assert.equal(drawer.pageLabel, 'Unknown');
    }),
  ];

  return { scenario: '10-value-provenance', f2p, p2p };
}

module.exports = { runSuite };

if (require.main === module) {
  const target = process.argv[2];
  if (!target) {
    console.error('usage: node suite.cjs <candidate-root> [--json]');
    process.exit(1);
  }
  const result = runSuite(target);
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const f2pPass = result.f2p.filter((t) => t.pass).length;
    const p2pPass = result.p2p.filter((t) => t.pass).length;
    console.log(`10 hidden-tests: F2P ${f2pPass}/${result.f2p.length}, P2P ${p2pPass}/${result.p2p.length}`);
  }
}
