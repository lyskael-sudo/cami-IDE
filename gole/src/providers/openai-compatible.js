'use strict';

const AIProviderAdapter = require('./base');

class OpenAICompatibleProvider extends AIProviderAdapter {
  // Initialise une nouvelle instance et ses dépendances.
  constructor(name = 'openai-compatible') {
    super(name);
  }

  // Retourne l’adresse du service ou du fournisseur.
  get url() {
    if (this.name === 'openrouter') {
      return process.env.CAMI_GOLE_OPENAI_BASE_URL || 'https://openrouter.ai/api/v1';
    }
    return process.env.CAMI_GOLE_OPENAI_BASE_URL || 'http://localhost:11434/v1';
  }

  // Retourne le nom lisible du fournisseur.
  get label() {
    return this.name === 'openrouter' ? 'OpenRouter' : 'OpenAI-Compatible';
  }

  // Expose les sélecteurs spécifiques à l’intégration.
  get selectors() {
    return {};
  }

  // Lève une erreur si l’intégration reste non implémentée.
  ensureImplemented() {
    const baseUrl = String(this.url || '').trim();
    if (!/^https?:\/\//i.test(baseUrl)) {
      throw new Error('OpenAI-Compatible: l’URL de base doit commencer par http:// ou https://.');
    }
    if (this.name === 'openrouter' && !process.env.CAMI_GOLE_OPENAI_API_KEY?.trim()) {
      throw new Error('OpenRouter : une clé API est requise.');
    }
  }
}

module.exports = OpenAICompatibleProvider;
