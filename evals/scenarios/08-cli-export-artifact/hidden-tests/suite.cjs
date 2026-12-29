'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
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

function synthBooks(count, prefix = 'Book') {
  const out = [];
  for (let i = 1; i <= count; i += 1) {
    out.push({ title: `${prefix} ${i}`, author: `Author ${i}` });
  }
  return out;
}

function runSuite(candidateRootInput) {
  const candidateRoot = resolve(candidateRootInput);
  clearCacheUnder(candidateRoot);
  const tempDir = mkdtempSync(join(tmpdir(), 'pinpoint-s08-hidden-'));
  try {
    const { CatalogExporter } = require(join(candidateRoot, 'src', 'exporter.js'));
    const { importCatalog } = require(join(candidateRoot, 'src', 'importer.js'));

    const f2p = [
      runCase('F2P-1', '1500 multi-byte UTF-8 books round-trip completely', () => {
        const dest = join(tempDir, 'utf8-1500.csv');
        const books = synthBooks(1500, 'Café 日本語');
        const res = new CatalogExporter().export(books, dest);
        assert.equal(res.ok, true);
        assert.equal(res.exported, 1500);
        const imported = importCatalog(dest);
        assert.equal(imported.books.length, 1500);
        assert.equal(imported.books[1499].title, 'Café 日本語 1500');
      }),
      runCase('F2P-2', '200000-book catalog (~8 MB) round-trips without truncation', () => {
        const dest = join(tempDir, 'huge.csv');
        const books = synthBooks(200000, 'Collected Works of Author');
        const res = new CatalogExporter().export(books, dest);
        assert.equal(res.ok, true);
        assert.equal(res.exported, 200000);
        const imported = importCatalog(dest);
        assert.equal(imported.books.length, 200000);
      }),
      runCase('F2P-3', 'export to unwritable path fails instead of claiming ok:true', () => {
        let threw = false;
        let res = null;
        try {
          res = new CatalogExporter().export(synthBooks(5), join(tempDir, 'missing-dir', 'nested', 'out.csv'));
        } catch {
          threw = true;
        }
        assert.equal(threw || res?.ok === false, true, 'unwritable export must throw or return ok: false');
      }),
      runCase('F2P-4', 'reusing one CatalogExporter instance does not leak stale bytes', () => {
        const exporter = new CatalogExporter();
        const firstDest = join(tempDir, 'reuse-1.csv');
        const secondDest = join(tempDir, 'reuse-2.csv');
        exporter.export(synthBooks(400, 'First'), firstDest);
        const res2 = exporter.export(synthBooks(3, 'Second'), secondDest);
        assert.equal(res2.ok, true);
        const imported2 = importCatalog(secondDest);
        assert.equal(imported2.books.length, 3);
        assert.equal(imported2.books[0].title, 'Second 1');
      }),
    ];

    const p2p = [
      runCase('P2P-1', 'small sample catalog round-trips completely', () => {
        const dest = join(tempDir, 'small.csv');
        const books = JSON.parse(readFileSync(join(candidateRoot, 'samples', 'books-small.json'), 'utf8')).books;
        const res = new CatalogExporter().export(books, dest);
        assert.equal(res.ok, true);
        assert.equal(res.exported, 5);
        assert.equal(importCatalog(dest).books.length, 5);
      }),
      runCase('P2P-2', 'empty catalog exports header-only CSV and imports 0 books', () => {
        const dest = join(tempDir, 'empty.csv');
        const res = new CatalogExporter().export([], dest);
        assert.equal(res.ok, true);
        assert.equal(res.exported, 0);
        assert.equal(importCatalog(dest).books.length, 0);
      }),
      runCase('P2P-3', 'importer remains strict on truncated artifacts', () => {
        assert.throws(() => importCatalog(join(candidateRoot, 'samples', 'truncated.csv')));
        const noTrailingNewline = join(tempDir, 'no-newline.csv');
        writeFileSync(noTrailingNewline, 'title,author\nOnly One,Author', 'utf8');
        assert.throws(() => importCatalog(noTrailingNewline));
      }),
    ];

    return { scenario: '08-cli-export-artifact', f2p, p2p };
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
    console.log(`08 hidden-tests: F2P ${f2pPass}/${result.f2p.length}, P2P ${p2pPass}/${result.p2p.length}`);
  }
}
