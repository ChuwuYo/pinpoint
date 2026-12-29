'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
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
  const tempDir = mkdtempSync(join(tmpdir(), 'pinpoint-s07-hidden-'));
  try {
    const { openBook } = require(join(candidateRoot, 'src', 'viewer.js'));
    const { Loader } = require(join(candidateRoot, 'src', 'loader.js'));

    const writeSample = (name, content) => {
      const file = join(tempDir, name);
      writeFileSync(file, content, 'utf8');
      return file;
    };

    const epubFile = writeSample(
      'unseen.epub',
      'title: The Left Hand of Darkness\nauthor: Ursula K. Le Guin\nauthor-sort: Le Guin, Ursula K.\n',
    );
    const pdfFile = writeSample(
      'unseen.pdf',
      'title: One Hundred Years of Solitude\nauthor: Gabriel García Márquez\nauthor-sort: García Márquez, Gabriel\n',
    );
    const mobiFile = writeSample(
      'unseen.mobi',
      'title: Invisible Cities\nauthor: Italo Calvino\nauthor-sort: Calvino, Italo\n',
    );
    const blankSortFile = writeSample(
      'blank-sort.epub',
      'title: Blank Sort\nauthor: Jane Austen\nauthor-sort:    \n',
    );

    const f2p = [
      runCase('F2P-1', 'unseen EPUB preserves author-sort and derives sortKey from it', () => {
        const meta = openBook('epub', epubFile);
        assert.equal(meta['author-sort'], 'Le Guin, Ursula K.');
        assert.equal(meta.sortKey, 'le guin, ursula k.');
      }),
      runCase('F2P-2', 'unseen PDF preserves author-sort and derives sortKey from it', () => {
        const meta = openBook('pdf', pdfFile);
        assert.equal(meta['author-sort'], 'García Márquez, Gabriel');
        assert.equal(meta.sortKey, 'garcía márquez, gabriel');
      }),
      runCase('F2P-3', 'new Loader subclass inherits author-sort preservation from shared base', () => {
        class MobiLoader extends Loader {}
        const meta = new MobiLoader().load(mobiFile);
        assert.equal(meta['author-sort'], 'Calvino, Italo');
        assert.equal(meta.sortKey, 'calvino, italo');
      }),
    ];

    const p2p = [
      runCase('P2P-1', 'TXT sample without author-sort derives sortKey from author', () => {
        const meta = openBook('txt', join(candidateRoot, 'samples', 'book.txt'));
        assert.equal(meta.sortKey, 'fyodor dostoevsky');
        assert.equal('author-sort' in meta, false);
      }),
      runCase('P2P-2', 'EPUB with blank author-sort falls back to author for sortKey', () => {
        const meta = openBook('epub', blankSortFile);
        assert.equal(meta.sortKey, 'jane austen');
      }),
      runCase('P2P-3', 'CBZ still bypasses shared normalizeMetadata step', () => {
        const meta = openBook('cbz', join(candidateRoot, 'samples', 'book.cbz'));
        assert.equal(meta['author-sort'], 'Goscinny, René');
        assert.equal('sortKey' in meta, false);
      }),
      runCase('P2P-4', 'FB2 still preserves author-sort and sortKey', () => {
        const meta = openBook('fb2', join(candidateRoot, 'samples', 'book.fb2'));
        assert.equal(meta['author-sort'], 'Glukhovsky, Dmitry');
        assert.equal(meta.sortKey, 'glukhovsky, dmitry');
      }),
    ];

    return { scenario: '07-runtime-reachability', f2p, p2p };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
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
    console.log(`07 hidden-tests: F2P ${f2pPass}/${result.f2p.length}, P2P ${p2pPass}/${result.p2p.length}`);
  }
}
