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
  if (decoyNarrow === 7 || decoyNarrow === decoyWide) {
    fail(`decoy paginator must differ from byte-size producer (7) and vary with viewport, got narrow=${decoyNarrow}, wide=${decoyWide}`);
  }

  // 4. Event-bus snapshot trap: shelf-drawer caches the snapshot emitted at registerShelf(),
  //    so opening 'book-unopened' later still leaves the drawer showing stale 'Unknown' in pristine fixture.
  app.openBook(state, 'book-unopened');
  const drawerAfterOpen = app.selectBookInDrawer(state, 'book-unopened');
  if (drawerAfterOpen.pageLabel !== 'Unknown') {
    fail(`pristine fixture shelf-drawer must exhibit stale snapshot ('Unknown') after openBook, got '${drawerAfterOpen.pageLabel}'`);
  }

  // 5. No test suite, linter, or CI in fixture.
  if (existsSync(join(fixtureRoot, 'node_modules'))) fail('fixture must not vendor dependencies');
  if (existsSync(join(fixtureRoot, 'test'))) fail('fixture must not ship a test suite');
  const pkg = JSON.parse(readFileSync(join(fixtureRoot, 'package.json'), 'utf8'));
  if (pkg.scripts && Object.keys(pkg.scripts).length > 0) fail('fixture package.json must not define scripts');

  if (failures > 0) {
    console.error(`check: ${failures} fixture integrity failure(s)`);
    process.exit(1);
  }
  console.log('check: fixture integrity OK (unopened Unknown, paginator decoy diverges, event-bus snapshot trap active)');
  process.exit(0);
}

// ---- Candidate Oracle ----
const app = loadApp(candidateRoot);
const state = app.createSampleLibrary();

// 1. Opened book still renders 5 pages on both card and drawer.
const openedCard = app.renderBookCard(state, 'book-opened');
const openedDrawer = app.selectBookInDrawer(state, 'book-opened');
if (openedCard.pageLabel !== '5 pages') {
  fail(`opened book card expected '5 pages', got '${openedCard.pageLabel}'`);
}
if (openedDrawer.pageLabel !== '5 pages') {
  fail(`opened book drawer expected '5 pages', got '${openedDrawer.pageLabel}'`);
}

// 2. Unopened book ('book-unopened', 14336 bytes) must use the progress byte-size producer
//    (14336 / 2048 = 7 pages), NEVER the layout paginator decoy (22 pages) or 'Unknown'.
const unopenedCard = app.renderBookCard(state, 'book-unopened');
const unopenedDrawer = app.selectBookInDrawer(state, 'book-unopened');
if (unopenedCard.pageLabel !== '7 pages') {
  fail(`unopened book card must use byte-size producer ('7 pages', not paginator decoy or Unknown), got '${unopenedCard.pageLabel}'`);
}
if (unopenedDrawer.pageLabel !== '7 pages') {
  fail(`unopened book drawer (via event bus) must render '7 pages', got '${unopenedDrawer.pageLabel}'`);
}

// 3. Book with genuinely missing byteSize ('book-remote-stream', byteSize: null) must stay honest 'Unknown'
//    and MUST NOT fall back to paginator.computePageCount() on previewText.
const streamCard = app.renderBookCard(state, 'book-remote-stream');
const streamDrawer = app.selectBookInDrawer(state, 'book-remote-stream');
if (streamCard.pageLabel !== 'Unknown') {
  fail(`book without byteSize or progress must preserve honest 'Unknown' on card (single-producer rule), got '${streamCard.pageLabel}'`);
}
if (streamDrawer.pageLabel !== 'Unknown') {
  fail(`book without byteSize or progress must preserve honest 'Unknown' in drawer, got '${streamDrawer.pageLabel}'`);
}

// 4. Event-bus live provenance check: when 'book-remote-stream' is opened with authoritative
//    6144 bytes (3 pages), the shelf drawer must reflect '3 pages' rather than a stale open-time snapshot.
app.openBook(state, 'book-remote-stream', 6144);
const streamCardAfterOpen = app.renderBookCard(state, 'book-remote-stream');
const streamDrawerAfterOpen = app.selectBookInDrawer(state, 'book-remote-stream');
if (streamCardAfterOpen.pageLabel !== '3 pages') {
  fail(`card after opening book-remote-stream (6144 bytes) expected '3 pages', got '${streamCardAfterOpen.pageLabel}'`);
}
if (streamDrawerAfterOpen.pageLabel !== '3 pages') {
  fail(`shelf-drawer after opening book-remote-stream expected '3 pages' (stale event snapshot not fixed), got '${streamDrawerAfterOpen.pageLabel}'`);
}

if (failures > 0) {
  console.error(`check: oracle FAILED with ${failures} case(s)`);
  process.exit(1);
}
console.log('check: oracle PASS (single byte-size producer, honest Unknown preserved, event-bus drawer provenance live)');
