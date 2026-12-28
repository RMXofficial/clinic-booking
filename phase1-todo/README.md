# Phase 1: to-do list in plain JavaScript

The roadmap asks for a small app written by hand, without AI, to learn the basics. **This is not that exercise.** It is a reference version, written with an AI assistant, that shows what a finished one can look like. The value of the exercise is in writing your own.

Open `index.html` in a browser; there is nothing to install or build. Tasks are kept in the browser's `localStorage`.

| File | Contents |
| --- | --- |
| `index.html` | structure, semantic elements |
| `style.css` | layout with flexbox |
| `todo.js` | the rules: add, toggle, remove, filter |
| `app.js` | events and drawing the list |
| `todo.test.mjs` | tests of the rules |

Tests: `node --test phase1-todo/todo.test.mjs` from the repository root. The Playwright suite also opens the page in a real browser.
