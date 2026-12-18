'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getAIProvider, VALID_PROVIDERS } = require('../src/providers');

const SELECTOR_KEYS = [
  'inputBox', 'sendButton', 'stopButton', 'newChat',
  'assistantMessage', 'assistantContent', 'generating',
];

// Stub providers throw from ensureImplemented() and ship no selectors yet.
// Indique si le fournisseur est une implémentation provisoire.
function isStub(provider) {
  return Object.keys(provider.selectors || {}).length === 0;
}

// Vérifie : every registered provider exposes a URL and a label.
test('every registered provider exposes a URL and a label', () => {
  for (const name of VALID_PROVIDERS) {
    const provider = getAIProvider(name);
    assert.match(provider.url, /^https?:\/\//, name + ' url');
    assert.ok(provider.label, name + ' label');
  }
});

// Vérifie : implemented providers expose a complete selector bank.
test('implemented providers expose a complete selector bank', () => {
  for (const name of VALID_PROVIDERS) {
    const provider = getAIProvider(name);
    if (name === 'openai-compatible' || name === 'openrouter') {
      const previousKey = process.env.CAMI_GOLE_OPENAI_API_KEY;
      try {
        if (name === 'openrouter') process.env.CAMI_GOLE_OPENAI_API_KEY = 'test-secret';
        assert.doesNotThrow(() => provider.ensureImplemented());
      } finally {
        if (previousKey === undefined) delete process.env.CAMI_GOLE_OPENAI_API_KEY;
        else process.env.CAMI_GOLE_OPENAI_API_KEY = previousKey;
      }
      continue;
    }
    if (isStub(provider)) {
      assert.throws(() => provider.ensureImplemented(), /non encore implémenté/,
        name + ' must reject via ensureImplemented()');
      continue;
    }
    for (const key of SELECTOR_KEYS) {
      assert.ok(
        Array.isArray(provider.resolvedSelectors[key]) && provider.resolvedSelectors[key].length > 0,
        name + '.selectors.' + key + ' must be a non-empty array'
      );
    }
  }
});

// Vérifie : unknown provider names are rejected with the list of valid ones.
test('unknown provider names are rejected with the list of valid ones', () => {
  assert.throws(() => getAIProvider('nope'), /Unknown AI provider/);
});

// Vérifie : default provider is DeepSeek.
test('default provider is DeepSeek', () => {
  assert.equal(getAIProvider().name, 'deepseek');
});

// Vérifie : selector overrides are resolved lazily, after the subclass assigns its own.
test('selector overrides are resolved lazily, after the subclass assigns its own', () => {
  const provider = getAIProvider('deepseek');
  assert.deepEqual(provider.resolvedSelectors.inputBox, provider.selectors.inputBox);
  assert.strictEqual(provider.resolvedSelectors, provider.resolvedSelectors, 'memoised');
});

// Vérifie : Gemini does not treat its permanent page chrome as "still generating".
test('Gemini does not treat its permanent page chrome as "still generating"', () => {
  const gemini = getAIProvider('gemini');
  assert.ok(!gemini.selectors.generating.some(sel => /loading|spinner|generating/.test(sel)));
  assert.ok(gemini.selectors.generating.every(sel => sel.startsWith('button[aria-label')));
});

// Vérifie : Gemini prefers its stable send-button class.
test('Gemini prefers its stable send-button class', () => {
  const gemini = getAIProvider('gemini');
  assert.equal(gemini.selectors.sendButton[0], 'button.send-button');
});

// Vérifie : every implemented provider knows how to detect a login wall.
test('every implemented provider knows how to detect a login wall', () => {
  for (const name of VALID_PROVIDERS) {
    const provider = getAIProvider(name);
    if (isStub(provider) || name === 'openai-compatible' || name === 'openrouter') continue;
    assert.equal(typeof provider.isLoginRequired, 'function', name);
  }
});
