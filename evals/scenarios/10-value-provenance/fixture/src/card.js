'use strict';

const { getPersistedProgress } = require('./progress');

function formatPageLabel(pageCount) {
  return typeof pageCount === 'number' && pageCount > 0 ? `${pageCount} pages` : 'Unknown';
}

function renderCard(state, bookId) {
  const book = state.catalog.get(bookId);
  if (!book) throw new Error(`Unknown book: ${bookId}`);
  const progress = getPersistedProgress(state.progressStore, bookId);
  const pageCount = progress ? progress.pageCount : null;
  return {
    id: book.id,
    title: book.title,
    pageCount,
    pageLabel: formatPageLabel(pageCount),
  };
}

module.exports = { renderCard, formatPageLabel };
