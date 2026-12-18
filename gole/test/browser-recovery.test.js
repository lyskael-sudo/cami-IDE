'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../src/config');
const DeepSeekBrowser = require('../src/browser');

// Vérifie : login wait clears a stale abort flag instead of failing immediately.
test('login wait clears a stale abort flag instead of failing immediately', async () => {
  const browser = Object.create(DeepSeekBrowser.prototype);
  let loginRequired = true;
  let waits = 0;
  browser.abort = true; // a previous Esc / stop left this set
  // Réagit à login required.
  browser.onLoginRequired = () => {};
  browser.page = {
    // Exécute du JavaScript dans le contexte de la page.
    evaluate: async () => loginRequired,
    // Attend une durée donnée sans bloquer l’application.
    waitForTimeout: async () => {
      if (++waits > 1) loginRequired = false;
    },
  };
  const previousHeadless = config.HEADLESS;
  config.HEADLESS = false;

  try {
    assert.equal(await browser._ensureLoggedIn(), true);
  } finally {
    config.HEADLESS = previousHeadless;
  }
});

// Vérifie : login recovery does not resend the prompt when the reply already arrived.
test('login recovery does not resend the prompt when the reply already arrived', async () => {
  const browser = Object.create(DeepSeekBrowser.prototype);
  browser._loginRecoveryCount = 0;
  browser._lastSentMessage = 'Analyse the folder';
  // Détecte une suspension explicite du compte fournisseur.
  browser._accountSuspensionNotice = async () => null;
  // Détecte si le fournisseur demande une connexion.
  browser._isLoginRequired = async () => true;
  // Attend une session valide ou déclenche la récupération de connexion.
  browser._ensureLoggedIn = async () => true;
  // Extrait le texte du dernier message du fournisseur.
  browser._extractLastMessage = async () => 'Here is the complete answer, already finished.';
  // Détecte si le fournisseur est encore en cours de génération.
  browser._isGenerating = async () => false;
  const sent = [];
  // Envoie un message au fournisseur dans la session active.
  browser.sendMessage = async (message) => { sent.push(message); };

  assert.equal(await browser._recoverFromLogin(), true);
  assert.deepEqual(sent, []);
});

// Vérifie : login recovery still resends when the reply never started.
test('login recovery still resends when the reply never started', async () => {
  const browser = Object.create(DeepSeekBrowser.prototype);
  browser._loginRecoveryCount = 0;
  browser._lastSentMessage = 'Analyse the folder';
  // Détecte une suspension explicite du compte fournisseur.
  browser._accountSuspensionNotice = async () => null;
  // Détecte si le fournisseur demande une connexion.
  browser._isLoginRequired = async () => true;
  // Attend une session valide ou déclenche la récupération de connexion.
  browser._ensureLoggedIn = async () => true;
  // Extrait le texte du dernier message du fournisseur.
  browser._extractLastMessage = async () => '';
  // Détecte si le fournisseur est encore en cours de génération.
  browser._isGenerating = async () => false;
  const sent = [];
  // Envoie un message au fournisseur dans la session active.
  browser.sendMessage = async (message) => { sent.push(message); };

  assert.equal(await browser._recoverFromLogin(), true);
  assert.deepEqual(sent, ['Analyse the folder']);
});
