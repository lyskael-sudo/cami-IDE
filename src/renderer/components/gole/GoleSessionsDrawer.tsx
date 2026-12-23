import { Check, Download, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import type { GoleSessionSummary } from '../../../preload'

interface GoleSessionsDrawerProps {
  sessions: GoleSessionSummary[]
  activeSessionId: string
  onClose: () => void
  onCreate: () => void
  onSelect: (id: string) => void
  onRename: (id: string, title: string) => void
  onDelete: (id: string) => void
  onExport: (id: string) => void
}

export function GoleSessionsDrawer({
  sessions,
  activeSessionId,
  onClose,
  onCreate,
  onSelect,
  onRename,
  onDelete,
  onExport
}: GoleSessionsDrawerProps): React.JSX.Element {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')

  const startEdit = (session: GoleSessionSummary): void => {
    setEditingId(session.id)
    setEditTitle(session.title)
  }

  const commitEdit = (): void => {
    if (editingId && editTitle.trim()) {
      onRename(editingId, editTitle.trim())
    }
    setEditingId(null)
  }

  return (
    <div className="gole-drawer" role="region" aria-label="Sessions locales Gole">
      <div className="gole-settings-heading">
        <strong>Sessions locales ({sessions.length})</strong>
        <div className="gole-drawer-head-actions">
          <button type="button" title="Nouvelle session" onClick={onCreate}>
            <Plus size={13} />
          </button>
          <button type="button" title="Fermer" aria-label="Fermer les sessions" onClick={onClose}>
            <X size={13} />
          </button>
        </div>
      </div>

      {sessions.length === 0 ? (
        <p className="gole-settings-hint">Aucune session sauvegardée pour l’instant.</p>
      ) : (
        <div className="gole-sessions-list">
          {sessions.map((session) => (
            <div
              key={session.id}
              className={`gole-session-item${session.id === activeSessionId ? ' is-active' : ''}`}
            >
              {editingId === session.id ? (
                <form
                  className="gole-session-rename"
                  onSubmit={(event) => {
                    event.preventDefault()
                    commitEdit()
                  }}
                >
                  <input
                    value={editTitle}
                    onChange={(event) => setEditTitle(event.target.value)}
                    aria-label="Renommer la session"
                    autoFocus
                  />
                  <button type="submit" aria-label="Valider">
                    <Check size={12} />
                  </button>
                  <button type="button" aria-label="Annuler" onClick={() => setEditingId(null)}>
                    <X size={12} />
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    className="gole-session-main"
                    onClick={() => onSelect(session.id)}
                  >
                    <strong>{session.title}</strong>
                    <span>
                      {session.mode === 'code' ? 'Code' : 'Navigateur'} · {session.provider} ·{' '}
                      {session.messageCount} msg
                    </span>
                  </button>
                  <div className="gole-session-actions">
                    <button type="button" title="Renommer" onClick={() => startEdit(session)}>
                      <Pencil size={12} />
                    </button>
                    <button type="button" title="Exporter JSON" onClick={() => onExport(session.id)}>
                      <Download size={12} />
                    </button>
                    <button type="button" title="Supprimer" onClick={() => onDelete(session.id)}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
