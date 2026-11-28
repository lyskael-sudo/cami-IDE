'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const DeepSeekBrowser = require('../src/browser');

test('OpenAI-compatible browser mode calls chat completions without a browser session', async () => {
  const previous = {
    baseUrl: process.env.CAMI_GOLE_OPENAI_BASE_URL,
    apiKey: process.env.CAMI_GOLE_OPENAI_API_KEY,
    model: process.env.CAMI_GOLE_OPENAI_MODEL
  };
  process.env.CAMI_GOLE_OPENAI_BASE_URL = 'http://127.0.0.1:11434/v1';
  process.env.CAMI_GOLE_OPENAI_API_KEY = 'test-secret';
  process.env.CAMI_GOLE_OPENAI_MODEL = 'llama-test';

  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'Réponse locale' } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const browser = new DeepSeekBrowser('cami-browser', 'openai-compatible');
    await browser.launch();
    await browser.sendMessage('Bonjour');
    assert.equal(await browser.waitForResponse(), 'Réponse locale');
    assert.equal(request.url, 'http://127.0.0.1:11434/v1/chat/completions');
    assert.equal(request.options.headers.Authorization, 'Bearer test-secret');
    const body = JSON.parse(request.options.body);
    assert.equal(body.model, 'llama-test');
    assert.deepEqual(body.messages, [{ role: 'user', content: 'Bonjour' }]);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous.baseUrl === undefined) delete process.env.CAMI_GOLE_OPENAI_BASE_URL;
    else process.env.CAMI_GOLE_OPENAI_BASE_URL = previous.baseUrl;
    if (previous.apiKey === undefined) delete process.env.CAMI_GOLE_OPENAI_API_KEY;
    else process.env.CAMI_GOLE_OPENAI_API_KEY = previous.apiKey;
    if (previous.model === undefined) delete process.env.CAMI_GOLE_OPENAI_MODEL;
    else process.env.CAMI_GOLE_OPENAI_MODEL = previous.model;
  }
});
