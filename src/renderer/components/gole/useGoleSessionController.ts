import { useCallback, useEffect, useState } from 'react'
import type {
  GoleChatEvent,
  GoleMode,
  GolePreferences,
  GoleProposedEdit,
  GoleSession,
  GoleSessionMessage,
  GoleSessionSummary,
  GoleSkill
} from '../../../preload'
import { useEditorStore } from '../../store/editorStore'
import type { ToolApprovalRequest } from './GoleApprovalAndDiff'
import {
  buildGolePromptWithContext,
  createEmptySession,
  DEFAULT_GOLE_PREFERENCES,
  displayToolArgs,
  displayToolResult,
  effectiveGoleMode,
  isGoleProviderReady,
  resolveApiConfig
} from './goleConstants'

export type GoleStatus =
  | 'idle'
  | 'starting'
  | 'running'
  | 'waiting-login'
  | 'waiting-approval'
  | 'ready'

export function useGoleSessionController() {
  const workspace = useEditorStore((state) => state.workspace)
  const isWorkspaceTrusted = useEditorStore(
    (state) =>
      state.workspace !== null &&
      state.workspaceTrust?.workspacePath === state.workspace.path &&
      state.workspaceTrust.decision === 'trusted'
  )

  const [preferences, setPreferences] = useState<GolePreferences>(DEFAULT_GOLE_PREFERENCES)
  const [savedPreferences, setSavedPreferences] = useState<GolePreferences>(DEFAULT_GOLE_PREFERENCES)
  const [preferencesLoaded, setPreferencesLoaded] = useState(false)
  const [savingPreferences, setSavingPreferences] = useState(false)
  const [preferencesError, setPreferencesError] = useState<string | null>(null)
  const [session, setSession] = useState<GoleSession>(() =>
    createEmptySession(null, DEFAULT_GOLE_PREFERENCES)
  )
  const [sessionList, setSessionList] = useState<GoleSessionSummary[]>([])
  const [skills, setSkills] = useState<GoleSkill[]>([])
  const [status, setStatus] = useState<GoleStatus>('idle')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingApprovals, setPendingApprovals] = useState<ToolApprovalRequest[]>([])
  const [submittingApproval, setSubmittingApproval] = useState<string | null>(null)
  const [submittingEditId, setSubmittingEditId] = useState<string | null>(null)

  const mode = effectiveGoleMode(preferences)
  const providerReady = isGoleProviderReady(preferences)
  const preferencesChanged = JSON.stringify(preferences) !== JSON.stringify(savedPreferences)

  const refreshSessions = useCallback(async (): Promise<void> => {
    try {
      setSessionList(await window.electronAPI.gole.listSessions())
    } catch {
      // Non-blocking refresh.
    }
  }, [])

  const persistSession = useCallback(
    (next: GoleSession): void => {
      if (next.messages.length === 0 && next.proposedEdits.length === 0) return
      void window.electronAPI.gole
        .saveSession(next)
        .then(() => refreshSessions())
        .catch(() => undefined)
    },
    [refreshSessions]
  )

  const appendMessage = useCallback(
    (kind: GoleSessionMessage['kind'], text: string): void => {
      setSession((current) => {
        const message: GoleSessionMessage = {
          id: crypto.randomUUID(),
          kind,
          text,
          timestamp: Date.now(),
          mode
        }
        const title =
          current.messages.length === 0 && kind === 'user'
            ? text.replace(/\s+/g, ' ').slice(0, 48)
            : current.title
        const next: GoleSession = {
          ...current,
          title,
          mode,
          provider: preferences.ai,
          model: mode === 'code' ? resolveApiConfig(preferences).model : null,
          messages: [...current.messages, message],
          messageCount: current.messages.length + 1,
          updatedAt: Date.now()
        }
        persistSession(next)
        return next
      })
    },
    [mode, persistSession, preferences]
  )

  useEffect(() => {
    let active = true
    void Promise.all([
      window.electronAPI.gole.getPreferences(),
      window.electronAPI.gole.listSkills(),
      window.electronAPI.gole.listSessions()
    ]).then(
      ([storedPrefs, storedSkills, storedSessions]) => {
        if (!active) return
        setPreferences(storedPrefs)
        setSavedPreferences(storedPrefs)
        setSkills(storedSkills)
        setSessionList(storedSessions)
        setPreferencesLoaded(true)
      },
      (cause: unknown) => {
        if (!active) return
        setPreferencesError(cause instanceof Error ? cause.message : String(cause))
        setPreferencesLoaded(true)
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
          if (event.state === 'running') setBusy(true)
          break
        case 'thought':
          appendMessage('thought', event.text)
          break
        case 'tool-call':
          appendMessage('tool', `${event.name}${displayToolArgs(event.args)}`)
          if (event.name === 'run_command' && typeof event.args.command === 'string') {
            useEditorStore.getState().appendOutput('info', `[Gole] $ ${event.args.command}`)
          }
          break
        case 'tool-result': {
          const result = displayToolResult(event.result)
          appendMessage('result', `${event.isError ? 'Échec' : 'Terminé'}${result ? ` · ${result}` : ''}`)
          break
        }
        case 'tool-approval-needed':
          setPendingApprovals((cur) =>
            cur.some((item) => item.approvalId === event.approvalId) ? cur : [...cur, event]
          )
          break
        case 'tool-approval-expired':
          setPendingApprovals((cur) => cur.filter((item) => item.approvalId !== event.approvalId))
          appendMessage('thought', 'La demande a expiré ; l’action a été refusée.')
          break
        case 'session-reset':
          setPendingApprovals([])
          setBusy(false)
          setStatus('ready')
          setError(null)
          break
        case 'session-reset-error':
        case 'error':
          setError(event.message)
          appendMessage('error', event.message)
          setPendingApprovals([])
          setBusy(false)
          setStatus('idle')
          break
        case 'assistant':
          appendMessage('assistant', event.text)
          setBusy(false)
          setError(null)
          break
        case 'login-required':
          appendMessage('thought', event.message)
          setStatus('waiting-login')
          break
        case 'login-restored':
          appendMessage('thought', 'Connexion rétablie. Gole reprend sa tâche.')
          setStatus('running')
          break
      }
    })
  }, [appendMessage])

  useEffect(() => {
    if (pendingApprovals.length > 0) setStatus('waiting-approval')
    else if (status === 'waiting-approval') setStatus('running')
  }, [pendingApprovals.length, status])

  const switchMode = async (nextMode: GoleMode): Promise<void> => {
    if (nextMode === mode) return
    const nextAi =
      nextMode === 'code'
        ? preferences.ai === 'deepseek' || preferences.ai === 'gemini'
          ? 'openai-compatible'
          : preferences.ai
        : preferences.ai === 'deepseek' || preferences.ai === 'gemini'
          ? preferences.ai
          : 'deepseek'
    const nextPrefs: GolePreferences = { ...preferences, mode: nextMode, ai: nextAi }
    setPreferences(nextPrefs)
    setError(null)
    try {
      await window.electronAPI.gole.setPreferences(nextPrefs)
      setSavedPreferences(nextPrefs)
    } catch (cause) {
      setPreferencesError(cause instanceof Error ? cause.message : String(cause))
    }
    setSession((current) => {
      const updated: GoleSession = {
        ...current,
        mode: nextMode,
        provider: nextAi,
        model: nextMode === 'code' ? resolveApiConfig(nextPrefs).model : null,
        updatedAt: Date.now()
      }
      persistSession(updated)
      return updated
    })
  }

  const startNewSession = async (): Promise<void> => {
    setSession(createEmptySession(workspace?.path ?? null, preferences))
    setPendingApprovals([])
    setError(null)
    if (isWorkspaceTrusted) {
      await window.electronAPI.gole.newSession().catch(() => undefined)
    }
  }

  const applyPreferences = async (): Promise<void> => {
    setSavingPreferences(true)
    setPreferencesError(null)
    try {
      await window.electronAPI.gole.setPreferences(preferences)
      setSavedPreferences(preferences)
    } catch (cause) {
      setPreferencesError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSavingPreferences(false)
    }
  }

  const sendMessage = async (text: string): Promise<boolean> => {
    const trimmed = text.trim()
    if (!trimmed || busy || !workspace || !isWorkspaceTrusted || !preferencesLoaded || !providerReady) {
      return false
    }
    setBusy(true)
    setError(null)
    appendMessage('user', trimmed)
    try {
      const { fullPrompt, attachedPaths } = buildGolePromptWithContext(
        trimmed,
        skills,
        mode,
        session.linkedFiles
      )
      setSession((current) => ({ ...current, linkedFiles: attachedPaths }))
      await window.electronAPI.gole.send(fullPrompt, { ...preferences, mode })
      return true
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(message)
      appendMessage('error', message)
      setBusy(false)
      setStatus('idle')
      return false
    }
  }

  const decideEdit = async (edit: GoleProposedEdit, accept: boolean): Promise<void> => {
    setSubmittingEditId(edit.id)
    try {
      if (accept) {
        await window.electronAPI.gole.applyEditBlock(
          edit.filePath,
          edit.originalSnippet,
          edit.proposedSnippet
        )
      }
      setSession((current) => {
        const next: GoleSession = {
          ...current,
          proposedEdits: current.proposedEdits.map((item) =>
            item.id === edit.id ? { ...item, status: accept ? 'applied' : 'rejected' } : item
          )
        }
        persistSession(next)
        return next
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSubmittingEditId(null)
    }
  }

  const decideApproval = async (request: ToolApprovalRequest, approved: boolean): Promise<void> => {
    setSubmittingApproval(request.approvalId)
    try {
      await window.electronAPI.gole.approveTool(request.approvalId, approved)
      setPendingApprovals((cur) => cur.filter((item) => item.approvalId !== request.approvalId))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSubmittingApproval(null)
    }
  }

  const stop = (): void => {
    void window.electronAPI.gole.stop()
    setPendingApprovals([])
    setBusy(false)
    setStatus('idle')
  }

  return {
    workspace, isWorkspaceTrusted, preferences, setPreferences, preferencesLoaded,
    savingPreferences, preferencesError, preferencesChanged, session, setSession,
    sessionList, skills, setSkills, status, busy, error, pendingApprovals,
    submittingApproval, submittingEditId, mode, providerReady, refreshSessions,
    appendMessage, switchMode, startNewSession, applyPreferences, sendMessage,
    decideEdit, decideApproval, stop
  }
}
