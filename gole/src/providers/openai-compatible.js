'use strict';

const AIProviderAdapter = require('./base');

class OpenAICompatibleProvider extends AIProviderAdapter {
  constructor() {
    super('openai-compatible');
  }

  get url() {
    return process.env.CAMI_GOLE_OPENAI_BASE_URL || 'http://localhost:11434/v1';
  }

  get label() {
    return 'OpenAI-Compatible';
  }

  get selectors() {
    return {};
  }

  ensureImplemented() {
    const baseUrl = String(this.url || '').trim();
    if (!/^https?:\/\//i.test(baseUrl)) {
      throw new Error('OpenAI-Compatible: l’URL de base doit commencer par http:// ou https://.');
    }
  }
}

module.exports = OpenAICompatibleProvider;
