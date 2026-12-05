# Contributing

## Architecture Notes

- CommonJS modules (`'use strict'`).
- `src/progress.js` owns persisted reading progress and standard page-count calculation.
- `src/paginator.js` owns viewport column pagination for the active reading canvas.
- `src/card.js` renders library grid cards; `src/shelf-drawer.js` renders the side drawer when a shelf item is selected over `src/bus.js`.
