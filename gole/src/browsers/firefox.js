// src/browsers/firefox.js — Playwright bundled Firefox
'use strict';

const BrowserAdapter = require('./base');

class FirefoxAdapter extends BrowserAdapter {
  // Initialise une nouvelle instance et ses dépendances.
  constructor() { super('firefox'); }
  // Expose le type Playwright associé à cette implémentation.
  get playwrightType() { return 'firefox'; }
}

module.exports = FirefoxAdapter;
