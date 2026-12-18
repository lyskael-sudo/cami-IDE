import { Bot, Check, FileCode2, LoaderCircle, Plus, Send, Settings, ShieldAlert, Square, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import type { GoleAIProvider, GoleBrowser, GoleChatEvent, GolePreferences } from '../../preload'
import { useEditorStore } from '../store/editorStore'
import { useLanguageStore } from '../store/languageStore'

const DEFAULT_PREFERENCES: GolePreferences = {
  browser: 'cami-browser',
  ai: 'deepseek',
  openaiCompatible: {
    baseUrl: 'http://localhost:11434/v1',
    apiKey: '',
    model: 'llama3.2'
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: '',
    model: 'qwen/qwen4-35b-a3b'
  }
}
const BROWSERS: { value: GoleBrowser; label: string }[] = [
  { value: 'cami-browser', label: 'Navigateur Cami' },
  { value: 'chromium', label: 'Chromium' },
  { value: 'firefox', label: 'Firefox' },
  { value: 'brave', label: 'Brave' },
  { value: 'librewolf', label: 'LibreWolf' },
  { value: 'tor', label: 'Tor Browser' }
]
const AI_PROVIDERS: { value: GoleAIProvider; label: string }[] = [
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'openai-compatible', label: 'OpenAI-Compatible / Local API' },
  { value: 'openrouter', label: 'OpenRouter' }
]

type ChatEntryKind = 'user' | 'assistant' | 'thought' | 'tool' | 'result' | 'error'

interface ChatEntry {
  id: string
  kind: ChatEntryKind
  text: string
}

type ToolApprovalRequest = Extract<GoleChatEvent, { type: 'tool-approval-needed' }>

const SLASH_COMMANDS = [
  {
    command: '/new',
    label: 'Nouvelle session',
    description: 'Ouvrir une nouvelle conversation avec Gole',
    action: 'new-session'
  },
  {
    command: '/clear',
    label: 'Effacer la conversation',
    description: 'Effacer le chat et repartir dans une nouvelle session',
    action: 'new-session'
  },
  {
    command: '/help',
    label: 'Aide',
    description: 'Afficher les commandes disponibles',
    action: 'help'
  },
  {
    command: '/settings',
    label: 'Paramètres',
    description: 'Aller aux réglages du navigateur et du fournisseur IA',
    action: 'settings'
  }
] as const

// Implémente la logique de display tool args.
function displayToolArgs(args: Record<string, unknown>): string {
  const entry = Object.entries(args).find(([, value]) => typeof value === 'string')
  if (!entry) {
    return ''
  }
  const [key, value] = entry
  return ` · ${key}: ${String(value).replace(/\s+/g, ' ').slice(0, 100)}`
}

// Implémente la logique de display result.
function AssistantMarkdown({ text }: { text: string }): React.JSX.Element {
  const html = useMemo(
    () => DOMPurify.sanitize(marked.parse(text, { async: false }), {
      USE_PROFILES: { html: true }
    }),
    [text]
  )
  return <div className="gole-markdown" dangerouslySetInnerHTML={{ __html: html }} />
}

function displayResult(result: unknown): string {
  if (typeof result === 'string') {
    return result.replace(/\s+/g, ' ').slice(0, 180)
  }
  if (result === null || result === undefined) {
    return ''
  }
  return String(result).slice(0, 180)
}

// Rend le composant GoleChatPanel avec son interface et ses interactions.
export function GoleChatPanel(): React.JSX.Element {
  const workspace = useEditorStore((state) => state.workspace)
  const isWorkspaceTrusted = useEditorStore(
    (state) =>
      state.workspaceTrust?.workspacePath === state.workspace?.path &&
      state.workspaceTrust?.decision === 'trusted'
  )
  const openWorkspace = useEditorStore((state) => state.openWorkspace)
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState<
    'idle' | 'starting' | 'running' | 'waiting-login' | 'waiting-approval' | 'ready'
  >('idle')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preferences, setPreferences] = useState<GolePreferences>(DEFAULT_PREFERENCES)
  const [savedPreferences, setSavedPreferences] = useState<GolePreferences>(DEFAULT_PREFERENCES)
  const [preferencesLoaded, setPreferencesLoaded] = useState(false)
  const [preferencesError, setPreferencesError] = useState<string | null>(null)
  const [savingPreferences, setSavingPreferences] = useState(false)
  const [pendingApprovals, setPendingApprovals] = useState<ToolApprovalRequest[]>([])
  const [submittingApproval, setSubmittingApproval] = useState<string | null>(null)
  const [slashMenuOpen, setSlashMenuOpen] = useState(false)
  const [selectedSlashCommand, setSelectedSlashCommand] = useState(0)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const messagesRef = useRef<HTMLDivElement>(null)
  const settingsRef = useRef<HTMLDivElement>(null)
  const isOpenRouter = preferences.ai === 'openrouter'
  const apiPreferences = isOpenRouter
    ? preferences.openrouter ?? DEFAULT_PREFERENCES.openrouter
    : preferences.openaiCompatible ?? DEFAULT_PREFERENCES.openaiCompatible
  const apiProviderReady =
    !isOpenRouter ||
    Boolean(
      apiPreferences?.apiKey.trim() &&
        apiPreferences.model.trim() &&
        apiPreferences.baseUrl.trim()
    )
  const preferencesChanged =
    preferences.browser !== savedPreferences.browser ||
    preferences.ai !== savedPreferences.ai ||
    JSON.stringify(preferences.openaiCompatible) !==
      JSON.stringify(savedPreferences.openaiCompatible) ||
    JSON.stringify(preferences.openrouter) !== JSON.stringify(savedPreferences.openrouter)
  const slashQuery = draft.match(/^\/[^\s]*$/)?.[0] ?? null
  const matchingSlashCommands = slashQuery
    ? SLASH_COMMANDS.filter((item) => item.command.startsWith(slashQuery.toLowerCase()))
    : []

// Implémente la logique de append entry.
  const appendEntry = (kind: ChatEntryKind, text: string): void => {
    setEntries((current) => [...current, { id: crypto.randomUUID(), kind, text }])
  }

  const updateApiPreference = (
    key: 'baseUrl' | 'apiKey' | 'model',
    value: string
  ): void => {
    setPreferences((current) => {
      const configKey = current.ai === 'openrouter' ? 'openrouter' : 'openaiCompatible'
      const fallback =
        configKey === 'openrouter'
          ? DEFAULT_PREFERENCES.openrouter
          : DEFAULT_PREFERENCES.openaiCompatible
      return {
        ...current,
        [configKey]: {
          ...(current[configKey] ?? fallback),
          [key]: value
        }
      }
    })
  }

  const decideToolApproval = async (request: ToolApprovalRequest, approved: boolean): Promise<void> => {
    setSubmittingApproval(request.approvalId)
    try {
      await window.electronAPI.gole.approveTool(request.approvalId, approved)
      setPendingApprovals((current) =>
        current.filter((approval) => approval.approvalId !== request.approvalId)
      )
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(message)
    } finally {
      setSubmittingApproval(null)
    }
  }

  const executeSlashCommand = async (command: (typeof SLASH_COMMANDS)[number]): Promise<void> => {
    setSlashMenuOpen(false)
    setDraft('')
    if (command.action === 'help') {
      appendEntry(
        'thought',
        'Commandes : /new ou /clear pour une nouvelle session, /settings pour les réglages, /help pour cette aide.'
      )
      return
    }
    if (command.action === 'settings') {
      setSettingsOpen(true)
      return
    }

    setBusy(true)
    setStatus('running')
    setError(null)
    try {
      await window.electronAPI.gole.newSession()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(message)
      appendEntry('error', message)
      setBusy(false)
      setStatus('idle')
    }
  }

  useEffect(() => {
    let active = true
    void window.electronAPI.gole.getPreferences().then(
      (stored) => {
        if (active) {
          setPreferences(stored)
          setSavedPreferences(stored)
          setPreferencesLoaded(true)
        }
      },
      (cause: unknown) => {
        if (active) {
          const message = cause instanceof Error ? cause.message : String(cause)
          setPreferencesError(message)
          setPreferencesLoaded(true)
        }
      }
    )
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    return window.electronAPI.gole.onEvent((event: GoleChatEvent) => {
      switch (event.type) {
        case 'state':
          setStatus(event.state)
          if (event.state === 'running') {
            setBusy(true)
          }
          break
        case 'thought':
          appendEntry('thought', event.text)
          break
        case 'tool-call':
          appendEntry('tool', `${event.name}${displayToolArgs(event.args)}`)
          if (event.name === 'run_command' && typeof event.args.command === 'string') {
            useEditorStore.getState().appendOutput('info', `[Gole] $ ${event.args.command}`)
          }
          break
        case 'tool-result': {
          const result = displayResult(event.result)
          appendEntry('result', `${event.isError ? 'Échec' : 'Terminé'}${result ? ` · ${result}` : ''}`)
          if (event.name === 'run_command') {
            const output =
              typeof event.result === 'string' ? event.result.slice(0, 1_500) : result
            useEditorStore
              .getState()
              .appendOutput(
                event.isError ? 'error' : 'success',
                `[Gole] ${output || 'Commande terminée.'}`
              )
          }
          break
        }
        case 'tool-approval-needed':
          setPendingApprovals((current) =>
            current.some((approval) => approval.approvalId === event.approvalId)
              ? current
              : [...current, event]
          )
          break
        case 'tool-approval-expired':
          setPendingApprovals((current) =>
            current.filter((approval) => approval.approvalId !== event.approvalId)
          )
          appendEntry('thought', 'La demande a expiré; l’action a été refusée.')
          break
        case 'session-reset':
          setEntries([])
          setPendingApprovals([])
          setBusy(false)
          setStatus('ready')
          setError(null)
          appendEntry('thought', 'Nouvelle session démarrée.')
          break
        case 'session-reset-error':
          setError(event.message)
          appendEntry('error', event.message)
          setBusy(false)
          setStatus('ready')
          break
        case 'assistant':
          appendEntry('assistant', event.text)
          setBusy(false)
          setError(null)
          break
        case 'login-required':
          appendEntry('thought', event.message)
          setStatus('waiting-login')
          break
        case 'login-restored':
          appendEntry('thought', 'Connexion rétablie. Gole reprend sa tâche.')
          setStatus('running')
          break
        case 'error':
          setError(event.message)
          appendEntry('error', event.message)
          setPendingApprovals([])
          setBusy(false)
          setStatus('idle')
          break
      }
    })
  }, [])

  useEffect(() => {
    setEntries([])
    setBusy(false)
    setStatus('idle')
    setError(null)
    setPendingApprovals([])
  }, [workspace?.path])

  useEffect(() => {
    if (!isWorkspaceTrusted) {
      setBusy(false)
      setStatus('idle')
    }
  }, [isWorkspaceTrusted])

  useEffect(() => {
    const container = messagesRef.current
    if (container) {
      container.scrollTop = container.scrollHeight
    }
  }, [entries])

  useEffect(() => {
    if (pendingApprovals.length > 0) {
      setStatus('waiting-approval')
    } else if (status === 'waiting-approval') {
      setStatus('running')
    }
  }, [pendingApprovals.length, status])

  useEffect(() => {
    setSelectedSlashCommand(0)
  }, [slashQuery])

  useEffect(() => {
    if (settingsOpen) {
      settingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      settingsRef.current?.querySelector<HTMLElement>('select, input, button')?.focus()
    }
  }, [settingsOpen])

// Implémente la logique de apply preferences.
  const applyPreferences = async (): Promise<void> => {
    setSavingPreferences(true)
    setPreferencesError(null)
    try {
      await window.electronAPI.gole.setPreferences(preferences)
      setSavedPreferences(preferences)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setPreferencesError(message)
    } finally {
      setSavingPreferences(false)
    }
  }

// Implémente la logique de send message.
  const sendMessage = async (): Promise<void> => {
    const text = draft.trim()
    if (
      !text ||
      busy ||
      !workspace ||
      !isWorkspaceTrusted ||
      preferencesChanged ||
      !preferencesLoaded ||
      !apiProviderReady
    ) {
      return
    }

    setDraft('')
    setBusy(true)
    setError(null)
    appendEntry('user', text)

    try {
      const state = useEditorStore.getState()
      const activePath =
        state.splitOpen && state.activePane === 'secondary'
          ? state.secondaryFilePath
          : state.activeFilePath
      const file = state.openFiles.find((openFile) => openFile.path === activePath)
      const workspacePath = state.workspace?.path
      const relativePath =
        activePath && workspacePath && activePath.startsWith(`${workspacePath}/`)
          ? activePath.slice(workspacePath.length + 1).replace(/\\/g, '/')
          : null
      const diagnostics = activePath
        ? useLanguageStore.getState().diagnostics[activePath]?.slice(0, 12) ?? []
        : []
      const lines = file?.content.split(/\r?\n/) ?? []
      const cursorLine = Math.max(1, state.cursor.line)
      const startLine = Math.max(0, cursorLine - 36)
      const endLine = Math.min(lines.length, cursorLine + 36)
      const focusedSource = lines.slice(startLine, endLine).map((line, index) => {
        const number = startLine + index + 1
        return `${String(number).padStart(4, ' ')} | ${line}`
      }).join('\n')
      const diagnosticContext = diagnostics.length > 0
        ? `\nDiagnostics actifs:\n${diagnostics.map((diagnostic) => `- ligne ${diagnostic.range.start.line + 1}: ${diagnostic.message}`).join('\n')}`
        : ''
      const context = relativePath
        ? `\n\nContexte Cami:\n- fichier actif: ${JSON.stringify(relativePath)}\n- langage: ${JSON.stringify(file?.language ?? 'inconnu')}\n- curseur: ligne ${state.cursor.line}, colonne ${state.cursor.column}\n- sélection: ${state.cursor.selectionLength} caractère(s)${file?.isDirty ? '\n- fichier modifié localement mais non enregistré' : ''}${diagnosticContext}\n\nExtrait autour du curseur:\n\n\`\`\`${file?.language === 'typescript' ? 'ts' : file?.language ?? ''}\n${focusedSource.slice(0, 12_000)}\n\`\`\``
        : ''
      await window.electronAPI.gole.send(
        context && text.length + context.length <= 8_000 ? `${text}${context}` : text,
        preferences
      )
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(message)
      appendEntry('error', message)
      setBusy(false)
      setStatus('idle')
    }
  }

  return (
    <section className="sidebar-view gole-chat-panel" aria-label="Chat Gole">
      <div className="gole-chat-header">
        <div className="gole-chat-brand">
          <span className="gole-chat-mark"><Bot size={14} /></span>
          <span>Gole</span>
        </div>
        <div className="gole-chat-header-actions">
          <button
            type="button"
            title="Nouvelle conversation"
            aria-label="Nouvelle conversation"
            disabled={busy}
            onClick={() => void executeSlashCommand(SLASH_COMMANDS[0])}
          ><Plus size={13} /></button>
          <button
            type="button"
            title="Paramètres Gole"
            aria-label="Paramètres Gole"
            onClick={() => setSettingsOpen((open) => !open)}
          ><Settings size={13} /></button>
          <span className={`gole-chat-status is-${status}`}>
          {status === 'starting'
            ? 'Démarrage…'
            : status === 'waiting-login'
              ? 'Reconnexion requise'
              : status === 'waiting-approval'
                ? 'Approbation requise'
              : status === 'running'
                ? 'En cours'
                : status === 'ready'
                  ? 'Prêt'
                  : 'Hors ligne'}
          </span>
        </div>
      </div>

      {settingsOpen ? (
      <div ref={settingsRef} className="gole-chat-settings">
        <div className="gole-settings-heading">
          <strong>Paramètres de Gole</strong>
          <button
            type="button"
            className="gole-settings-close"
            aria-label="Fermer les paramètres de Gole"
            title="Fermer"
            onClick={() => setSettingsOpen(false)}
          >
            <X size={13} />
          </button>
        </div>
        <label>
          <span>Navigateur</span>
          <select
            value={preferences.browser}
            disabled={!preferencesLoaded || busy || savingPreferences}
            onChange={(event) =>
              setPreferences((current) => ({ ...current, browser: event.target.value as GoleBrowser }))
            }
          >
            {BROWSERS.map((browser) => (
              <option key={browser.value} value={browser.value}>{browser.label}</option>
            ))}
          </select>
        </label>
        <label>
          <span>IA</span>
          <select
            value={preferences.ai}
            disabled={!preferencesLoaded || busy || savingPreferences}
            onChange={(event) => {
              const ai = event.target.value as GoleAIProvider
              setPreferences((current) => ({
                ...current,
                ai,
                ...(ai === 'openrouter' && !current.openrouter
                  ? { openrouter: DEFAULT_PREFERENCES.openrouter }
                  : {}),
                ...(ai === 'openai-compatible' && !current.openaiCompatible
                  ? { openaiCompatible: DEFAULT_PREFERENCES.openaiCompatible }
                  : {})
              }))
            }}
          >
            {AI_PROVIDERS.map((provider) => (
              <option key={provider.value} value={provider.value}>{provider.label}</option>
            ))}
          </select>
        </label>
        {preferences.ai === 'openai-compatible' || isOpenRouter ? (
          <>
            <label>
              <span>URL de base</span>
              <input
                type="url"
                value={apiPreferences?.baseUrl ?? ''}
                disabled={!preferencesLoaded || busy || savingPreferences}
                placeholder={
                  isOpenRouter ? 'https://openrouter.ai/api/v1' : 'http://localhost:11434/v1'
                }
                onChange={(event) => {
                  updateApiPreference('baseUrl', event.target.value)
                }}
              />
            </label>
            <label>
              <span>Modèle</span>
              <input
                type="text"
                value={apiPreferences?.model ?? ''}
                disabled={!preferencesLoaded || busy || savingPreferences}
                placeholder={isOpenRouter ? 'qwen/qwen4-35b-a3b' : 'llama3.2'}
                onChange={(event) => {
                  updateApiPreference('model', event.target.value)
                }}
              />
            </label>
            <label>
              <span>Clé API {isOpenRouter ? '(requise)' : '(facultative)'}</span>
              <input
                type="password"
                value={apiPreferences?.apiKey ?? ''}
                disabled={!preferencesLoaded || busy || savingPreferences}
                placeholder={
                  isOpenRouter ? 'Clé API OpenRouter' : 'Non requise pour Ollama ou llama.cpp'
                }
                onChange={(event) => {
                  updateApiPreference('apiKey', event.target.value)
                }}
              />
            </label>
          </>
        ) : null}
        <button
          type="button"
          className="gole-settings-apply"
          disabled={!preferencesLoaded || !preferencesChanged || busy || savingPreferences}
          onClick={() => void applyPreferences()}
        >
          {savingPreferences ? 'Enregistrement…' : 'Appliquer'}
        </button>
        <span className="gole-settings-hint">
          {!preferencesLoaded
            ? 'Chargement des préférences…'
            : preferencesChanged
              ? 'Appliquez les choix avant le prochain message.'
              : 'Les navigateurs externes doivent être installés.'}
        </span>
        {isOpenRouter && !apiPreferences?.apiKey ? (
          <span className="gole-settings-hint">
            OpenRouter nécessite une clé API. La clé est enregistrée localement dans les préférences Cami.
          </span>
        ) : null}
        {preferencesError ? <span className="gole-settings-error" role="alert">{preferencesError}</span> : null}
      </div>
      ) : null}

      <div ref={messagesRef} className="gole-chat-messages" aria-live="polite">
        {!workspace ? (
          <div className="gole-chat-empty">
            <Bot size={25} strokeWidth={1.5} />
            <strong>Ouvrez un workspace</strong>
            <span>Gole travaillera dans le dossier actuellement ouvert dans Cami.</span>
            <button type="button" className="primary-button" onClick={() => void openWorkspace()}>
              Ouvrir un dossier
            </button>
          </div>
        ) : !isWorkspaceTrusted ? (
          <div className="gole-chat-empty">
            <Bot size={25} strokeWidth={1.5} />
            <strong>Gole est désactivé</strong>
            <span>Faites confiance à ce workspace pour autoriser les outils de fichiers et de commandes.</span>
          </div>
        ) : entries.length === 0 ? (
          <div className="gole-chat-empty gole-chat-onboarding">
            <span className="gole-chat-empty-mark"><Bot size={24} strokeWidth={1.5} /></span>
            <strong>Construire avec Cami</strong>
            <span>Demandez une modification, expliquez une erreur ou analysez le fichier actif.</span>
            <div className="gole-chat-prompts">
              <button type="button" onClick={() => setDraft('Analyse le fichier actif et propose les corrections prioritaires.') }>
                <FileCode2 size={13} />
                <span>Analyser le fichier actif</span>
              </button>
              <button type="button" onClick={() => setDraft('Implémente une amélioration ciblée après avoir inspecté les fichiers concernés.') }>
                <Plus size={13} />
                <span>Implémenter une modification</span>
              </button>
              <button type="button" onClick={() => setDraft('Explique les erreurs actuelles et propose les prochaines étapes.') }>
                <ShieldAlert size={13} />
                <span>Diagnostiquer une erreur</span>
              </button>
            </div>
          </div>
        ) : (
          entries.map((entry) => (
            <article key={entry.id} className={`gole-chat-entry is-${entry.kind}`}>
              {entry.kind === 'tool' || entry.kind === 'result' ? (
                <span className="gole-chat-entry-label">{entry.kind === 'tool' ? 'Outil' : 'Résultat'}</span>
              ) : null}
              {entry.kind === 'assistant' ? (
                <AssistantMarkdown text={entry.text} />
              ) : (
                <div>{entry.text}</div>
              )}
            </article>
          ))
        )}
        {pendingApprovals.map((pendingApproval) => (
          <div
            key={pendingApproval.approvalId}
            className="gole-tool-approval"
            role="alertdialog"
            aria-label="Approbation d’une action Gole"
          >
            <div className="gole-tool-approval-title">
              <ShieldAlert size={15} />
              <strong>Gole demande l’autorisation</strong>
            </div>
            <span className="gole-tool-approval-name">{pendingApproval.name}</span>
            <pre>{JSON.stringify(pendingApproval.args, null, 2)}</pre>
            <div className="gole-tool-approval-actions">
              <button
                type="button"
                className="gole-tool-deny"
                disabled={submittingApproval !== null}
                onClick={() => void decideToolApproval(pendingApproval, false)}
              >
                <X size={13} />
                Refuser
              </button>
              <button
                type="button"
                className="gole-tool-approve"
                disabled={submittingApproval !== null}
                onClick={() => void decideToolApproval(pendingApproval, true)}
              >
                {submittingApproval === pendingApproval.approvalId ? (
                  <LoaderCircle size={13} className="spin" />
                ) : (
                  <Check size={13} />
                )}
                Autoriser cette fois
              </button>
            </div>
          </div>
        ))}
        {busy ? (
          <div className="gole-chat-working" role="status">
            <LoaderCircle size={13} className="spin" />
            <span>
              {status === 'starting'
                ? 'Démarrage de Gole…'
                : status === 'waiting-login'
                  ? 'Reconnectez-vous dans la fenêtre du navigateur…'
                  : status === 'waiting-approval'
                    ? 'En attente de votre autorisation…'
                  : 'Gole travaille…'}
            </span>
          </div>
        ) : null}
      </div>

      {error ? <div className="gole-chat-error" role="alert">{error}</div> : null}

      <div className="gole-chat-composer">
        {slashMenuOpen && matchingSlashCommands.length > 0 ? (
          <div className="gole-slash-menu" role="listbox" aria-label="Commandes Gole">
            {matchingSlashCommands.map((command, index) => (
              <button
                key={command.command}
                type="button"
                role="option"
                aria-selected={selectedSlashCommand === index}
                className={`gole-slash-option${selectedSlashCommand === index ? ' is-selected' : ''}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void executeSlashCommand(command)}
              >
                <span className="gole-slash-command">{command.command}</span>
                <span className="gole-slash-copy">
                  <strong>{command.label}</strong>
                  <small>{command.description}</small>
                </span>
              </button>
            ))}
          </div>
        ) : null}
        <textarea
          aria-label="Message pour Gole"
          placeholder={workspace ? 'Demander à Gole…' : 'Ouvrez un workspace pour commencer'}
          value={draft}
          disabled={
            !workspace ||
            !isWorkspaceTrusted ||
            busy ||
            !preferencesLoaded ||
            preferencesChanged ||
            !apiProviderReady
          }
          rows={3}
          onChange={(event) => {
            const value = event.target.value
            setDraft(value)
            setSlashMenuOpen(/^\/[^\s]*$/.test(value))
          }}
          onKeyDown={(event) => {
            if (slashMenuOpen && matchingSlashCommands.length > 0 && event.key === 'ArrowDown') {
              event.preventDefault()
              setSelectedSlashCommand((current) => (current + 1) % matchingSlashCommands.length)
              return
            }
            if (slashMenuOpen && matchingSlashCommands.length > 0 && event.key === 'ArrowUp') {
              event.preventDefault()
              setSelectedSlashCommand(
                (current) => (current - 1 + matchingSlashCommands.length) % matchingSlashCommands.length
              )
              return
            }
            if (slashMenuOpen && event.key === 'Escape') {
              event.preventDefault()
              setSlashMenuOpen(false)
              return
            }
            if (slashMenuOpen && matchingSlashCommands.length > 0 && event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              void executeSlashCommand(matchingSlashCommands[selectedSlashCommand] ?? matchingSlashCommands[0])
              return
            }
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              void sendMessage()
            }
          }}
        />
        <div className="gole-chat-composer-actions">
          <span>Entrée pour envoyer · Maj+Entrée pour une ligne</span>
          {busy ? (
            <button
              type="button"
              className="gole-chat-send"
              title="Arrêter Gole"
              aria-label="Arrêter Gole"
              onClick={() => {
                void window.electronAPI.gole.stop()
                setPendingApprovals([])
                setBusy(false)
                setStatus('idle')
              }}
            >
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              className="gole-chat-send"
              title="Envoyer à Gole"
              aria-label="Envoyer à Gole"
              disabled={
                !draft.trim() ||
                !workspace ||
                !isWorkspaceTrusted ||
                !preferencesLoaded ||
                preferencesChanged ||
                !apiProviderReady
              }
              onClick={() => void sendMessage()}
            >
              <Send size={14} />
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
