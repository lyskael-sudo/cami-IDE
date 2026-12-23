import { CheckCircle2, LoaderCircle, Trash2, X, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { DEFAULT_GOLE_CODE_AGENT, DEFAULT_GOLE_OPENAI } from '../../../goleTypes'
import type {
  GoleAIProvider,
  GoleApiTestResult,
  GoleApprovalLevel,
  GoleBrowser,
  GolePreferences,
  GoleStorageInfo
} from '../../../preload'
import {
  BROWSER_PROVIDERS,
  BROWSERS,
  CODE_PROVIDERS,
  DEFAULT_GOLE_PREFERENCES,
  effectiveGoleMode,
  resolveApiConfig
} from './goleConstants'

interface GoleSettingsViewProps {
  preferences: GolePreferences
  preferencesLoaded: boolean
  preferencesChanged: boolean
  savingPreferences: boolean
  busy: boolean
  error: string | null
  onChange: (updater: (current: GolePreferences) => GolePreferences) => void
  onApply: () => void
  onClose: () => void
  onExportCurrent: () => void
  onSessionsChanged: () => void
}

export function GoleSettingsView({
  preferences,
  preferencesLoaded,
  preferencesChanged,
  savingPreferences,
  busy,
  error,
  onChange,
  onApply,
  onClose,
  onExportCurrent,
  onSessionsChanged
}: GoleSettingsViewProps): React.JSX.Element {
  const mode = effectiveGoleMode(preferences)
  const api = resolveApiConfig(preferences)
  const codeAgent = preferences.codeAgent ?? DEFAULT_GOLE_CODE_AGENT
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<GoleApiTestResult | null>(null)
  const [storageInfo, setStorageInfo] = useState<GoleStorageInfo | null>(null)
  const [pruneNotice, setPruneNotice] = useState<string | null>(null)

  useEffect(() => {
    void window.electronAPI.gole.storageInfo().then(setStorageInfo).catch(() => undefined)
  }, [])

  const updateApiField = (field: 'baseUrl' | 'apiKey' | 'model', value: string): void => {
    setTestResult(null)
    onChange((current) => {
      const key =
        current.ai === 'openrouter'
          ? 'openrouter'
          : current.ai === 'openai'
            ? 'openai'
            : 'openaiCompatible'
      const fallback =
        key === 'openrouter'
          ? DEFAULT_GOLE_PREFERENCES.openrouter!
          : key === 'openai'
            ? DEFAULT_GOLE_OPENAI
            : DEFAULT_GOLE_PREFERENCES.openaiCompatible!
      return {
        ...current,
        [key]: { ...(current[key] ?? fallback), [field]: value }
      }
    })
  }

  const runConnectionTest = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    try {
      const result = await window.electronAPI.gole.testApiConnection(
        api.baseUrl,
        api.apiKey,
        api.model
      )
      setTestResult(result)
    } catch (cause) {
      setTestResult({
        ok: false,
        status: null,
        latencyMs: 0,
        message: cause instanceof Error ? cause.message : String(cause)
      })
    } finally {
      setTesting(false)
    }
  }

  const pruneOldSessions = async (): Promise<void> => {
    const deleted = await window.electronAPI.gole.pruneSessions(30)
    setPruneNotice(
      deleted > 0
        ? `${deleted} session${deleted > 1 ? 's' : ''} de plus de 30 jours supprimée${deleted > 1 ? 's' : ''}.`
        : 'Aucune session ancienne à supprimer.'
    )
    setStorageInfo(await window.electronAPI.gole.storageInfo())
    onSessionsChanged()
  }

  return (
    <div className="gole-chat-settings" role="region" aria-label="Paramètres de Gole">
      <div className="gole-settings-heading">
        <strong>Paramètres de Gole</strong>
        <button
          type="button"
          className="gole-settings-close"
          aria-label="Fermer les paramètres de Gole"
          onClick={onClose}
        >
          <X size={13} />
        </button>
      </div>

      {/* Section 1 : Fournisseurs API */}
      <div className="gole-settings-section">
        <h4>Fournisseurs API (Agent Code)</h4>
        <label>
          <span>Fournisseur</span>
          <select
            value={mode === 'code' ? preferences.ai : 'openai-compatible'}
            disabled={!preferencesLoaded || busy || savingPreferences}
            onChange={(event) => {
              const ai = event.target.value as GoleAIProvider
              onChange((current) => ({ ...current, mode: 'code', ai }))
              setTestResult(null)
            }}
          >
            {CODE_PROVIDERS.map((provider) => (
              <option key={provider.value} value={provider.value}>
                {provider.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>URL de base</span>
          <input
            type="url"
            value={api.baseUrl}
            disabled={!preferencesLoaded || busy || savingPreferences}
            placeholder="http://localhost:11434/v1"
            onChange={(event) => updateApiField('baseUrl', event.target.value)}
          />
        </label>
        <label>
          <span>Modèle</span>
          <input
            type="text"
            value={api.model}
            disabled={!preferencesLoaded || busy || savingPreferences}
            placeholder="llama3.2"
            onChange={(event) => updateApiField('model', event.target.value)}
          />
        </label>
        <label>
          <span>
            Clé API{' '}
            {preferences.ai === 'openai-compatible' ? '(facultative)' : '(requise en mode Code)'}
          </span>
          <input
            type="password"
            value={api.apiKey}
            disabled={!preferencesLoaded || busy || savingPreferences}
            placeholder="sk-…"
            onChange={(event) => updateApiField('apiKey', event.target.value)}
          />
        </label>
        <button
          type="button"
          className="gole-settings-secondary"
          disabled={testing || !api.baseUrl.trim()}
          onClick={() => void runConnectionTest()}
        >
          {testing ? <LoaderCircle size={12} className="spin" /> : null}
          <span>{testing ? 'Test en cours…' : 'Tester la connexion'}</span>
        </button>
        {testResult ? (
          <div className={`gole-api-test ${testResult.ok ? 'is-ok' : 'is-fail'}`} role="status">
            {testResult.ok ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
            <span>{testResult.message}</span>
          </div>
        ) : null}
      </div>

      {/* Section 2 : Agent Code */}
      <div className="gole-settings-section">
        <h4>Agent Code</h4>
        <label>
          <span>Approbation des outils</span>
          <select
            value={codeAgent.approvalLevel}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                codeAgent: {
                  ...(current.codeAgent ?? DEFAULT_GOLE_CODE_AGENT),
                  approvalLevel: event.target.value as GoleApprovalLevel
                }
              }))
            }
          >
            <option value="always">Toujours demander</option>
            <option value="commands-and-deletes">Commandes et suppressions</option>
          </select>
        </label>
        <div className="gole-settings-grid">
          <label>
            <span>Itérations max</span>
            <input
              type="number"
              min={1}
              max={60}
              value={codeAgent.maxIterations}
              onChange={(event) =>
                onChange((current) => ({
                  ...current,
                  codeAgent: {
                    ...(current.codeAgent ?? DEFAULT_GOLE_CODE_AGENT),
                    maxIterations: Math.max(1, Math.min(60, Number(event.target.value) || 20))
                  }
                }))
              }
            />
          </label>
          <label>
            <span>Température</span>
            <input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={codeAgent.temperature}
              onChange={(event) =>
                onChange((current) => ({
                  ...current,
                  codeAgent: {
                    ...(current.codeAgent ?? DEFAULT_GOLE_CODE_AGENT),
                    temperature: Math.max(0, Math.min(2, Number(event.target.value) || 0))
                  }
                }))
              }
            />
          </label>
          <label>
            <span>Tokens max</span>
            <input
              type="number"
              min={256}
              max={32768}
              step={256}
              value={codeAgent.maxTokens}
              onChange={(event) =>
                onChange((current) => ({
                  ...current,
                  codeAgent: {
                    ...(current.codeAgent ?? DEFAULT_GOLE_CODE_AGENT),
                    maxTokens: Math.max(256, Math.min(32768, Number(event.target.value) || 4096))
                  }
                }))
              }
            />
          </label>
        </div>
      </div>

      {/* Section 3 : Agent Navigateur (zéro validation de clé API) */}
      <div className="gole-settings-section">
        <h4>Agent Navigateur (sans clé API)</h4>
        <label>
          <span>Navigateur</span>
          <select
            value={preferences.browser}
            disabled={!preferencesLoaded || busy || savingPreferences}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                browser: event.target.value as GoleBrowser
              }))
            }
          >
            {BROWSERS.map((browser) => (
              <option key={browser.value} value={browser.value}>
                {browser.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Assistant web</span>
          <select
            value={mode === 'browser' ? preferences.ai : 'deepseek'}
            disabled={!preferencesLoaded || busy || savingPreferences}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                mode: 'browser',
                ai: event.target.value as GoleAIProvider
              }))
            }
          >
            {BROWSER_PROVIDERS.map((provider) => (
              <option key={provider.value} value={provider.value}>
                {provider.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Section 4 : Sessions */}
      <div className="gole-settings-section">
        <h4>Sessions locales</h4>
        <span className="gole-settings-hint gole-storage-path">
          {storageInfo
            ? `${storageInfo.sessionsDir} (${storageInfo.sessionCount} session${storageInfo.sessionCount > 1 ? 's' : ''}, ${Math.ceil(storageInfo.totalBytes / 1024)} Ko)`
            : 'Stockage local dans userData/gole/sessions'}
        </span>
        <div className="gole-settings-grid">
          <button type="button" className="gole-settings-secondary" onClick={onExportCurrent}>
            Exporter la session
          </button>
          <button
            type="button"
            className="gole-settings-secondary"
            onClick={() => void pruneOldSessions()}
          >
            <Trash2 size={12} />
            <span>Nettoyer (&gt; 30 j)</span>
          </button>
        </div>
        {pruneNotice ? <span className="gole-settings-hint">{pruneNotice}</span> : null}
      </div>

      <button
        type="button"
        className="gole-settings-apply"
        disabled={!preferencesLoaded || !preferencesChanged || busy || savingPreferences}
        onClick={onApply}
      >
        {savingPreferences ? 'Enregistrement…' : 'Appliquer'}
      </button>
      {error ? (
        <span className="gole-settings-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  )
}
