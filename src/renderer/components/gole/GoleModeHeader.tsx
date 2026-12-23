import { Code2, Globe, History, Plus, Settings, Sparkles } from 'lucide-react'
import goleIcon from '../../../../assets/icons/gole.png'
import type { GoleMode } from '../../../preload'

interface GoleModeHeaderProps {
  mode: GoleMode
  status: 'idle' | 'starting' | 'running' | 'waiting-login' | 'waiting-approval' | 'ready'
  busy: boolean
  activePanel: 'chat' | 'sessions' | 'skills' | 'settings'
  enabledSkillsCount: number
  onSelectMode: (mode: GoleMode) => void
  onTogglePanel: (panel: 'sessions' | 'skills' | 'settings') => void
  onNewSession: () => void
}

const STATUS_LABELS: Record<GoleModeHeaderProps['status'], string> = {
  idle: 'Prêt',
  starting: 'Démarrage…',
  running: 'En cours',
  'waiting-login': 'Reconnexion',
  'waiting-approval': 'Approbation',
  ready: 'Actif'
}

export function GoleModeHeader({
  mode,
  status,
  busy,
  activePanel,
  enabledSkillsCount,
  onSelectMode,
  onTogglePanel,
  onNewSession
}: GoleModeHeaderProps): React.JSX.Element {
  return (
    <div className="gole-header-wrap">
      <div className="gole-chat-header">
        <div className="gole-chat-brand">
          <span className="gole-chat-mark">
            <img src={goleIcon} alt="Gole" className="gole-brand-icon" />
          </span>
          <span>Gole</span>
          <span className={`gole-mode-badge is-${mode}`}>
            {mode === 'code' ? 'Agent Code' : 'Agent Navigateur'}
          </span>
        </div>
        <div className="gole-chat-header-actions">
          <button
            type="button"
            title="Sessions locales"
            aria-label="Sessions locales"
            aria-pressed={activePanel === 'sessions'}
            onClick={() => onTogglePanel('sessions')}
          >
            <History size={13} />
          </button>
          <button
            type="button"
            title={`Skills (${enabledSkillsCount} actif${enabledSkillsCount > 1 ? 's' : ''})`}
            aria-label="Skills Gole"
            aria-pressed={activePanel === 'skills'}
            onClick={() => onTogglePanel('skills')}
          >
            <Sparkles size={13} />
          </button>
          <button
            type="button"
            title="Nouvelle session"
            aria-label="Nouvelle session"
            disabled={busy}
            onClick={onNewSession}
          >
            <Plus size={13} />
          </button>
          <button
            type="button"
            title="Paramètres Gole"
            aria-label="Paramètres Gole"
            aria-pressed={activePanel === 'settings'}
            onClick={() => onTogglePanel('settings')}
          >
            <Settings size={13} />
          </button>
        </div>
      </div>

      <div className="gole-mode-switcher" role="tablist" aria-label="Mode de Gole">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'code'}
          className={mode === 'code' ? 'is-active' : ''}
          disabled={busy}
          onClick={() => onSelectMode('code')}
        >
          <Code2 size={13} />
          <span>Agent Code</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'browser'}
          className={mode === 'browser' ? 'is-active' : ''}
          disabled={busy}
          onClick={() => onSelectMode('browser')}
        >
          <Globe size={13} />
          <span>Agent Navigateur</span>
        </button>
        <span className={`gole-chat-status is-${status}`}>{STATUS_LABELS[status]}</span>
      </div>
    </div>
  )
}
