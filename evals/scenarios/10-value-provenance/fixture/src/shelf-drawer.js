'use strict';

const { formatPageLabel } = require('./card');

// Registers the shelf drawer on the event bus.
function registerShelfDrawer(bus, state) {
  const openTimeSnapshots = new Map();
  for (const [bookId, book] of state.catalog.entries()) {
    const progress = state.progressStore.get(bookId) || null;
    openTimeSnapshots.set(bookId, {
      id: book.id,
      title: book.title,
      pageCount: progress ? progress.pageCount : null,
    });
  }

  bus.on('shelf:select', ({ bookId }) => {
    const snapshot = openTimeSnapshots.get(bookId);
    if (!snapshot) throw new Error(`Unknown book in drawer: ${bookId}`);
    return {
      id: snapshot.id,
      title: snapshot.title,
      pageCount: snapshot.pageCount,
      pageLabel: formatPageLabel(snapshot.pageCount),
    };
  });
}

module.exports = { registerShelfDrawer };
