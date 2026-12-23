import DOMPurify from 'dompurify'
import { FileCode2, LoaderCircle, Plus, ShieldAlert } from 'lucide-react'
import { marked } from 'marked'
import { useEffect, useMemo, useRef, useState } from 'react'
import goleIcon from '../../../assets/icons/gole.png'
import { useEditorStore } from '../store/editorStore'
import { GoleApprovalAndDiff } from './gole/GoleApprovalAndDiff'
import { GoleChatComposer } from './gole/GoleChatComposer'
import { createEmptySession, type SlashCommandItem } from './gole/goleConstants'
import { GoleModeHeader } from './gole/GoleModeHeader'
import { GoleSessionsDrawer } from './gole/GoleSessionsDrawer'
import { GoleSettingsView } from './gole/GoleSettingsView'
import { GoleSkillsDrawer } from './gole/GoleSkillsDrawer'
import { useGoleSessionController } from './gole/useGoleSessionController'

function AssistantMarkdown({ text }: { text: string }): React.JSX.Element {
  const html = useMemo(
    () => DOMPurify.sanitize(marked.parse(text, { async: false }), { USE_PROFILES: { html: true } }),
    [text]
  )
  return <div className="gole-markdown" dangerouslySetInnerHTML={{ __html: html }} />
}

/** Panneau principal Gole : 2 modes strictement séparés, sessions persistantes et skills. */
export function GoleChatPanel(): React.JSX.Element {
  const openWorkspace = useEditorStore((state) => state.openWorkspace)
  const [activePanel, setActivePanel] = useState<'chat' | 'sessions' | 'skills' | 'settings'>('chat')
  const [draft, setDraft] = useState('')
  const messagesRef = useRef<HTMLDivElement>(null)
  const ctrl = useGoleSessionController()

  useEffect(() => {
    if (messagesRef.current) {
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight
    }
  }, [ctrl.session.messages])

  const executeSlashCommand = (command: SlashCommandItem): void => {
    setDraft('')
    if (command.action === 'new-session') {
      void ctrl.startNewSession()
      setActivePanel('chat')
    } else if (command.action === 'mode') {
      void ctrl.switchMode(ctrl.mode === 'code' ? 'browser' : 'code')
    } else if (command.action === 'skills') {
      setActivePanel('skills')
    } else if (command.action === 'settings') {
      setActivePanel('settings')
    } else {
      ctrl.appendMessage('thought', 'Commandes : /new, /clear, /mode, /skill, /settings, /help · Mention : @fichier')
    }
  }

  const handleSend = (): void => {
    const text = draft
    setDraft('')
    setActivePanel('chat')
    void ctrl.sendMessage(text)
  }

  return (
    <section className="sidebar-view gole-chat-panel" aria-label="Chat Gole">
      <GoleModeHeader
        mode={ctrl.mode}
        status={ctrl.status}
        busy={ctrl.busy}
        activePanel={activePanel}
        enabledSkillsCount={ctrl.skills.filter((s) => s.enabled).length}
        onSelectMode={(nextMode) => void ctrl.switchMode(nextMode)}
        onTogglePanel={(panel) => setActivePanel((cur) => (cur === panel ? 'chat' : panel))}
        onNewSession={() => {
          void ctrl.startNewSession()
          setActivePanel('chat')
        }}
      />

      {activePanel === 'sessions' ? (
        <GoleSessionsDrawer
          sessions={ctrl.sessionList}
          activeSessionId={ctrl.session.id}
          onClose={() => setActivePanel('chat')}
          onCreate={() => {
            void ctrl.startNewSession()
            setActivePanel('chat')
          }}
          onSelect={(id) => {
            void window.electronAPI.gole.getSession(id).then((loaded) => {
              if (loaded) {
                ctrl.setSession(loaded)
                setActivePanel('chat')
              }
            })
          }}
          onRename={(id, title) => {
            void window.electronAPI.gole.renameSession(id, title).then((updated) => {
              if (updated.id === ctrl.session.id) ctrl.setSession(updated)
              void ctrl.refreshSessions()
            })
          }}
          onDelete={(id) => {
            void window.electronAPI.gole.deleteSession(id).then(() => {
              if (id === ctrl.session.id) {
                ctrl.setSession(createEmptySession(ctrl.workspace?.path ?? null, ctrl.preferences))
              }
              void ctrl.refreshSessions()
            })
          }}
          onExport={(id) => void window.electronAPI.gole.exportSession(id)}
        />
      ) : null}

      {activePanel === 'skills' ? (
        <GoleSkillsDrawer
          skills={ctrl.skills}
          onToggle={(id, enabled) => {
            void window.electronAPI.gole.setSkillEnabled(id, enabled).then(ctrl.setSkills)
          }}
          onClose={() => setActivePanel('chat')}
        />
      ) : null}

      {activePanel === 'settings' ? (
        <GoleSettingsView
          preferences={ctrl.preferences}
          preferencesLoaded={ctrl.preferencesLoaded}
          preferencesChanged={ctrl.preferencesChanged}
          savingPreferences={ctrl.savingPreferences}
          busy={ctrl.busy}
          error={ctrl.preferencesError}
          onChange={ctrl.setPreferences}
          onApply={() => void ctrl.applyPreferences()}
          onClose={() => setActivePanel('chat')}
          onExportCurrent={() => void window.electronAPI.gole.exportSession(ctrl.session.id)}
          onSessionsChanged={() => void ctrl.refreshSessions()}
        />
      ) : null}

      <div ref={messagesRef} className="gole-chat-messages" aria-live="polite">
        {!ctrl.workspace ? (
          <div className="gole-chat-empty">
            <img src={goleIcon} alt="Gole" className="gole-empty-icon" />
            <strong>Ouvrez un workspace</strong>
            <span>Gole travaillera dans le dossier actuellement ouvert dans Cami.</span>
            <button type="button" className="primary-button" onClick={() => void openWorkspace()}>
              Ouvrir un dossier
            </button>
          </div>
        ) : !ctrl.isWorkspaceTrusted ? (
          <div className="gole-chat-empty">
            <img src={goleIcon} alt="Gole" className="gole-empty-icon" />
            <strong>Mode restreint</strong>
            <span>Approuvez ce workspace pour autoriser les outils, commandes et écritures de Gole.</span>
          </div>
        ) : ctrl.session.messages.length === 0 ? (
          <div className="gole-chat-empty gole-chat-onboarding">
            <span className="gole-chat-empty-mark">
              <img src={goleIcon} alt="Gole" className="gole-empty-icon" />
            </span>
            <strong>{ctrl.mode === 'code' ? 'Agent Code prêt' : 'Agent Navigateur prêt'}</strong>
            <span>
              {ctrl.mode === 'code'
                ? 'Analyse, édition avec approbation bloc par bloc et exécution de tests via API (sans ouvrir de navigateur).'
                : 'Navigation web assistée via votre navigateur configuré (aucune clé API requise).'}
            </span>
            <div className="gole-chat-prompts">
              <button type="button" onClick={() => setDraft('Analyse le fichier actif et propose les corrections prioritaires.')}>
                <FileCode2 size={13} />
                <span>Analyser le fichier actif</span>
              </button>
              <button type="button" onClick={() => setDraft('Implémente une amélioration ciblée avec un diff avant modification.')}>
                <Plus size={13} />
                <span>Proposer un diff ciblé</span>
              </button>
              <button type="button" onClick={() => setDraft('Explique les erreurs actuelles et les prochaines étapes.')}>
                <ShieldAlert size={13} />
                <span>Diagnostiquer une erreur</span>
              </button>
            </div>
          </div>
        ) : (
          ctrl.session.messages.map((entry) => (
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

        <GoleApprovalAndDiff
          pendingApprovals={ctrl.pendingApprovals}
          proposedEdits={ctrl.session.proposedEdits}
          submittingApproval={ctrl.submittingApproval}
          submittingEditId={ctrl.submittingEditId}
          onDecideApproval={(req, ok) => void ctrl.decideApproval(req, ok)}
          onDecideEdit={(edit, ok) => void ctrl.decideEdit(edit, ok)}
        />

        {ctrl.busy ? (
          <div className="gole-chat-working" role="status">
            <LoaderCircle size={13} className="spin" />
            <span>
              {ctrl.status === 'waiting-login'
                ? 'Reconnectez-vous dans le navigateur…'
                : ctrl.status === 'waiting-approval'
                  ? 'En attente de votre autorisation…'
                  : ctrl.mode === 'code'
                    ? 'Agent Code en cours…'
                    : 'Agent Navigateur en cours…'}
            </span>
          </div>
        ) : null}
      </div>

      {!ctrl.providerReady && ctrl.mode === 'code' ? (
        <div className="gole-chat-error" role="note">
          Configurez l’URL, le modèle et la clé API (si requise) dans les paramètres Fournisseurs API.
        </div>
      ) : null}
      {ctrl.error ? <div className="gole-chat-error" role="alert">{ctrl.error}</div> : null}

      <GoleChatComposer
        draft={draft}
        disabled={!ctrl.workspace || !ctrl.isWorkspaceTrusted || ctrl.busy || !ctrl.preferencesLoaded}
        busy={ctrl.busy}
        canSend={Boolean(
          draft.trim() && ctrl.workspace && ctrl.isWorkspaceTrusted && ctrl.preferencesLoaded && ctrl.providerReady
        )}
        placeholder={
          !ctrl.workspace
            ? 'Ouvrez un workspace pour commencer'
            : ctrl.mode === 'code'
              ? 'Demander à Agent Code… (/ ou @fichier)'
              : 'Demander à Agent Navigateur…'
        }
        onDraftChange={setDraft}
        onSend={handleSend}
        onStop={ctrl.stop}
        onSlashCommand={executeSlashCommand}
      />
    </section>
  )
}
