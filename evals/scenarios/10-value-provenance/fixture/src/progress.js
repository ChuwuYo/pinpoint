'use strict';

// Standard library page count is a layout-independent synthetic page unit:
// 1 page per 2048 UTF-8 bytes of book content, so page numbers remain stable
// across devices, font sizes, and window resizes.
const BYTES_PER_PAGE = 2048;

function estimatePagesFromBytes(byteSize) {
  if (typeof byteSize !== 'number' || !Number.isFinite(byteSize) || byteSize <= 0) {
    return null;
  }
  return Math.max(1, Math.ceil(byteSize / BYTES_PER_PAGE));
}

function recordProgress(progressStore, book, currentByteOffset = 0) {
  const byteSize = typeof book.byteSize === 'number' ? book.byteSize : null;
  const pageCount = estimatePagesFromBytes(byteSize);
  const record = {
    bookId: book.id,
    currentByteOffset,
    pageCount,
    updatedAt: Date.now(),
  };
  progressStore.set(book.id, record);
  return record;
}

function getPersistedProgress(progressStore, bookId) {
  return progressStore.get(bookId) || null;
}

module.exports = {
  BYTES_PER_PAGE,
  estimatePagesFromBytes,
  recordProgress,
  getPersistedProgress,
};
