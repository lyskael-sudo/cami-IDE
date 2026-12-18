// src/browsers/chromium.js — Playwright bundled Chromium (default)
'use strict';

const BrowserAdapter = require('./base');

class ChromiumAdapter extends BrowserAdapter {
  // Initialise une nouvelle instance et ses dépendances.
  constructor() { super('chromium'); }
  // Expose le type Playwright associé à cette implémentation.
  get playwrightType() { return 'chromium'; }
}

module.exports = ChromiumAdapter;
