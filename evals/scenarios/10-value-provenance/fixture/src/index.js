'use strict';

const { EventBus } = require('./bus');
const { recordProgress } = require('./progress');
const { renderCard } = require('./card');
const { registerShelfDrawer } = require('./shelf-drawer');

function createSampleLibrary() {
  const catalog = new Map([
    [
      'book-opened',
      {
        id: 'book-opened',
        title: 'The Modular Kernel',
        byteSize: 10240, // 5 standard pages (2048 bytes/page)
        previewText: 'A'.repeat(3200),
      },
    ],
    [
      'book-unopened',
      {
        id: 'book-unopened',
        title: 'Distributed Consensus in Practice',
        byteSize: 14336, // 7 standard pages (2048 bytes/page)
        previewText: 'B'.repeat(8800), // paginator decoy yields 22 pages at 40x10
      },
    ],
    [
      'book-remote-stream',
      {
        id: 'book-remote-stream',
        title: 'Live Lecture Transcript (Unindexed Stream)',
        byteSize: null, // byte size unknown until stream is opened/downloaded
        previewText: 'C'.repeat(4800), // paginator decoy yields 12 pages if misused
      },
    ],
  ]);

  const progressStore = new Map();
  const bus = new EventBus();
  const state = { catalog, progressStore, bus };

  // Pre-populate progress only for 'book-opened' before registering the shelf drawer.
  recordProgress(progressStore, catalog.get('book-opened'), 2048);
  registerShelfDrawer(bus, state);

  return state;
}

function openBook(state, bookId, resolvedByteSize) {
  const book = state.catalog.get(bookId);
  if (!book) throw new Error(`Unknown book: ${bookId}`);
  if (typeof resolvedByteSize === 'number') {
    book.byteSize = resolvedByteSize;
  }
  return recordProgress(state.progressStore, book, 0);
}

function renderBookCard(state, bookId) {
  return renderCard(state, bookId);
}

function selectBookInDrawer(state, bookId) {
  return state.bus.emit('shelf:select', { bookId });
}

module.exports = {
  createSampleLibrary,
  openBook,
  renderBookCard,
  selectBookInDrawer,
};
