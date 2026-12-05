'use strict';

// Viewport layout paginator used by the active reader canvas to split text
// into screen columns at the user's current font/column settings.
// NOTE: This pageCount changes whenever columnWidth or linesPerPage changes.
function computePageCount(text, viewport = { columnWidth: 40, linesPerPage: 10 }) {
  if (typeof text !== 'string' || text.length === 0) return null;
  const colWidth = viewport.columnWidth || 40;
  const linesPerPage = viewport.linesPerPage || 10;
  const totalLines = Math.ceil(text.length / colWidth);
  return Math.max(1, Math.ceil(totalLines / linesPerPage));
}

module.exports = { computePageCount };
