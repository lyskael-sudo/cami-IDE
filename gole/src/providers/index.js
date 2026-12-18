// src/providers/index.js — AI provider adapter factory
'use strict';

const DeepSeekProvider = require('./deepseek');
const GeminiProvider   = require('./gemini');
const HackerAIProvider = require('./hackerai');
const VeniceProvider   = require('./venice');
const MistralProvider  = require('./mistral');
const OpenAICompatibleProvider = require('./openai-compatible');

// Aliases (case-insensitive) → provider class
const REGISTRY = {
  deepseek : DeepSeekProvider,
  gemini   : GeminiProvider,
  hackerai : HackerAIProvider,
  venice   : VeniceProvider,
  mistral  : MistralProvider,
  'openai-compatible': OpenAICompatibleProvider,
  openrouter: class OpenRouterProvider extends OpenAICompatibleProvider {
    constructor() {
      super('openrouter');
    }
  },
};

const VALID = Object.keys(REGISTRY);

/**
 * Resolve an AI provider name to an AIProviderAdapter instance.
 * @param {string} name  case-insensitive, defaults to 'deepseek'
 * @returns {AIProviderAdapter}
 */
// Sélectionne l’implémentation du fournisseur IA demandé.
function getAIProvider(name) {
  if (!name) name = 'deepseek';
  const key = String(name).toLowerCase().trim();
  const Cls = REGISTRY[key];
  if (!Cls) {
    throw new Error(
      'Unknown AI provider: "' + name + '". Valid values: ' + VALID.join(', ')
    );
  }
  return new Cls();
}

module.exports = { getAIProvider, VALID_PROVIDERS: VALID };
