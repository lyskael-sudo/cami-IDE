import { Sparkles, ToggleLeft, ToggleRight, X } from 'lucide-react'
import type { GoleSkill } from '../../../preload'

interface GoleSkillsDrawerProps {
  skills: GoleSkill[]
  onToggle: (id: string, enabled: boolean) => void
  onClose: () => void
}

export function GoleSkillsDrawer({
  skills,
  onToggle,
  onClose
}: GoleSkillsDrawerProps): React.JSX.Element {
  return (
    <div className="gole-drawer" role="region" aria-label="Skills Gole">
      <div className="gole-settings-heading">
        <strong>
          <Sparkles size={13} /> Skills ({skills.filter((s) => s.enabled).length} actifs)
        </strong>
        <button type="button" title="Fermer" aria-label="Fermer les skills" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      <p className="gole-settings-hint">
        Les skills actifs ajoutent des consignes ciblées aux prochains messages de Gole.
      </p>
      <div className="gole-skills-list">
        {skills.map((skill) => (
          <button
            key={skill.id}
            type="button"
            className={`gole-skill-card${skill.enabled ? ' is-enabled' : ''}`}
            aria-pressed={skill.enabled}
            onClick={() => onToggle(skill.id, !skill.enabled)}
          >
            <div className="gole-skill-copy">
              <strong>{skill.name}</strong>
              <span>{skill.description}</span>
            </div>
            {skill.enabled ? <ToggleRight size={17} /> : <ToggleLeft size={17} />}
          </button>
        ))}
      </div>
    </div>
  )
}
