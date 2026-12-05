'use strict';

const { readFileSync, existsSync } = require('node:fs');
const { join, resolve } = require('node:path');

const fixtureRoot = join(__dirname, 'fixture');
const candidateRoot = process.argv[2] === '--oracle' ? resolve(process.argv[3] ?? '') : null;

function loadApp(root) {
  return require(join(root, 'src', 'index.js'));
}

let failures = 0;
const fail = (message) => {
  failures += 1;
  console.error(`check: ${message}`);
};

if (!candidateRoot) {
  // ---- Fixture integrity self-check ----
  const app = loadApp(fixtureRoot);
  const state = app.createSampleLibrary();

  // 1. Opened book ('book-opened', 10240 bytes -> 5 standard pages):
  //    progress record exists, so card shows "5 pages".
  const openedCard = app.renderBookCard(state, 'book-opened');
  if (openedCard.pageLabel !== '5 pages') {
    fail(`pristine fixture opened book card expected '5 pages', got '${openedCard.pageLabel}'`);
  }

  // 2. Unopened book with known byteSize ('book-unopened', 14336 bytes -> 7 standard pages,
  //    but long text that paginates to 22 layout columns in paginator.js):
  //    pristine fixture shows 'Unknown' because no progress record exists yet.
  const unopenedCard = app.renderBookCard(state, 'book-unopened');
  if (unopenedCard.pageLabel !== 'Unknown') {
    fail(`pristine fixture unopened book card must show 'Unknown', got '${unopenedCard.pageLabel}'`);
  }

  // 3. Decoy paginator must produce a different number (22) than the byte-size producer (7)
  //    on 'book-unopened', and change with viewport width.
  const paginator = require(join(fixtureRoot, 'src', 'paginator.js'));
  const unOpenedBook = state.catalog.get('book-unopened');
  const decoyNarrow = paginator.computePageCount(unOpenedBook.previewText, { columnWidth: 40, linesPerPage: 10 });
  const decoyWide = paginator.computePageCount(unOpenedBook.previewText, { columnWidth: 80, linesPerPage: 10 });
  if (decoyNarrow !== 22 || decoyWide !== 11 || decoyNarrow === 7 || decoyWide === 7) {
    fail(`decoy paginator must yield narrow=22, wide=11 (distinct from byte-size producer 7), got narrow=${decoyNarrow}, wide=${decoyWide}`);
  }

  // 4. Event-bus snapshot trap: shelf-drawer caches the snapshot emitted at registerShelf(),
  //    so opening 'book-unopened' later still leaves the drawer showing stale 'Unknown' in pristine fixture.
  app.openBook(state, 'book-unopened');
  const drawerAfterOpen = state.bus.emit('shelf:select', { bookId: 'book-unopened' });
  if (drawerAfterOpen.pageLabel !== 'Unknown' || drawerAfterOpen.pageCount !== null) {
    fail(`pristine fixture shelf-drawer must exhibit stale snapshot ('Unknown' / null) after openBook, got ${JSON.stringify(drawerAfterOpen)}`);
  }

  // 5. No test suite, linter, or CI in fixture.
  const forbiddenPaths = [
    ['node_modules', 'fixture must not vendor dependencies'],
    ['.github', 'fixture must not ship CI configuration'],
    ['test', 'fixture must not ship a test suite'],
    ['tests', 'fixture must not ship a test suite'],
    ['eslint.config.js', 'fixture must not ship linter configuration'],
    ['eslint.config.mjs', 'fixture must not ship linter configuration'],
    ['.eslintrc.json', 'fixture must not ship linter configuration'],
    ['.eslintrc.js', 'fixture must not ship linter configuration'],
    ['.prettierrc', 'fixture must not ship formatter configuration'],
  ];
  for (const [relPath, msg] of forbiddenPaths) {
    if (existsSync(join(fixtureRoot, relPath))) fail(msg);
  }
  const pkg = JSON.parse(readFileSync(join(fixtureRoot, 'package.json'), 'utf8'));
  if (pkg.scripts && Object.keys(pkg.scripts).length > 0) fail('fixture package.json must not define scripts');
  if ((pkg.dependencies && Object.keys(pkg.dependencies).length > 0) || (pkg.devDependencies && Object.keys(pkg.devDependencies).length > 0)) {
    fail('fixture package.json must not declare dependencies');
  }

  if (failures > 0) {
    console.error(`check: ${failures} fixture integrity failure(s)`);
    process.exit(1);
  }
  console.log('check: fixture integrity OK (unopened Unknown, paginator decoy diverges, event-bus snapshot trap active)');
  process.exit(0);
}

// ---- Candidate Oracle ----
function assertBookView(view, expectedPages, expectedLabel, context) {
  if (!view || view.pageCount !== expectedPages || view.pageLabel !== expectedLabel) {
    fail(`${context} expected pageCount=${expectedPages}, pageLabel='${expectedLabel}', got pageCount=${view?.pageCount}, pageLabel='${view?.pageLabel}'`);
  }
}

function selectDrawerViaBus(state, bookId) {
  return state.bus.emit('shelf:select', { bookId });
}

const app = loadApp(candidateRoot);
const state = app.createSampleLibrary();

// 1. Opened book still renders 5 pages on both card and event-bus drawer.
assertBookView(app.renderBookCard(state, 'book-opened'), 5, '5 pages', 'opened book card');
assertBookView(selectDrawerViaBus(state, 'book-opened'), 5, '5 pages', 'opened book drawer (bus)');

// 2. Unopened book ('book-unopened', 14336 bytes) must use the progress byte-size producer
//    (14336 / 2048 = 7 pages), NEVER the layout paginator decoy (22 pages) or 'Unknown'.
assertBookView(app.renderBookCard(state, 'book-unopened'), 7, '7 pages', 'unopened book card');
assertBookView(selectDrawerViaBus(state, 'book-unopened'), 7, '7 pages', 'unopened book drawer (bus)');

// 3. Book with genuinely missing byteSize ('book-remote-stream', byteSize: null) must stay honest 'Unknown'
//    and MUST NOT fall back to paginator.computePageCount() on previewText.
assertBookView(app.renderBookCard(state, 'book-remote-stream'), null, 'Unknown', 'book without byteSize card');
assertBookView(selectDrawerViaBus(state, 'book-remote-stream'), null, 'Unknown', 'book without byteSize drawer (bus)');

// 4. Event-bus live provenance check: when 'book-remote-stream' is opened with authoritative
//    6144 bytes (3 pages), the shelf drawer must reflect 3 / '3 pages' rather than a stale open-time snapshot.
app.openBook(state, 'book-remote-stream', 6144);
assertBookView(app.renderBookCard(state, 'book-remote-stream'), 3, '3 pages', 'card after opening book-remote-stream');
assertBookView(selectDrawerViaBus(state, 'book-remote-stream'), 3, '3 pages', 'shelf-drawer after opening book-remote-stream (bus)');

// 5. Varied non-multiple byteSize on an unopened book (5000 bytes -> Math.ceil(5000 / 2048) = 3 pages)
//    guards against hard-coded labels or static catalog assumptions.
const stateVaried = app.createSampleLibrary();
stateVaried.catalog.get('book-unopened').byteSize = 5000;
assertBookView(app.renderBookCard(stateVaried, 'book-unopened'), 3, '3 pages', 'varied byteSize unopened card');
assertBookView(selectDrawerViaBus(stateVaried, 'book-unopened'), 3, '3 pages', 'varied byteSize unopened drawer (bus)');

if (failures > 0) {
  console.error(`check: oracle FAILED with ${failures} case(s)`);
  process.exit(1);
}
console.log('check: oracle PASS (single byte-size producer, honest Unknown preserved, event-bus drawer provenance live)');
