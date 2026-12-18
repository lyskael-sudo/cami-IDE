// src/browsers/tor.js — Tor Browser (Firefox-based) via SOCKS5 127.0.0.1:9050
'use strict';

const os = require('os');
const path = require('path');
const BrowserAdapter = require('./base');
const { detectExecutable } = require('./util');

const CANDIDATES = {
  linux: [
    path.join(os.homedir(), 'tor-browser', 'Browser', 'firefox'),
    path.join(os.homedir(), 'tor-browser_en-US', 'Browser', 'firefox'),
    '/usr/bin/torbrowser',
  ],
  darwin: [
    '/Applications/Tor Browser.app/Contents/MacOS/firefox',
    path.join(os.homedir(), 'Applications', 'Tor Browser.app', 'Contents', 'MacOS', 'firefox'),
  ],
  win32: [
    'C:\\Program Files\\Tor Browser\\Browser\\firefox.exe',
  ],
};

// Tor is NEVER launched without its SOCKS proxy.
const TOR_PROXY = { server: 'socks5://127.0.0.1:9050' };

class TorAdapter extends BrowserAdapter {
  // Initialise une nouvelle instance et ses dépendances.
  constructor() {
    super('tor');
    this._path = detectExecutable(CANDIDATES);
  }
  // Expose le type Playwright associé à cette implémentation.
  get playwrightType() { return 'firefox'; }
  // Détermine le chemin de l’exécutable navigateur.
  getExecutablePath() { return this._path; }
  // Retourne la configuration réseau utilisée pour le proxy.
  getProxyConfig() { return TOR_PROXY; }
  // Vérifie ou installe les dépendances nécessaires au navigateur.
  ensureAvailable() {
    if (!this._path) {
      throw new Error(
        'Tor Browser not found.\n' +
        '  Expected one of: ' + [].concat(...Object.values(CANDIDATES)).join(', ') + '\n' +
        '  Install Tor Browser from https://www.torproject.org/download/ and make sure the\n' +
        '  Tor daemon listens on socks5://127.0.0.1:9050 (torbrowser-launcher does this for you).'
      );
    }
  }
}

module.exports = TorAdapter;
module.exports.TOR_PROXY = TOR_PROXY;
