import { useEffect, useState } from 'react'
import { useEditorStore } from '../store/editorStore'

export function SettingsPanel() {
  const settings = useEditorStore((state) => state.settings)
  const updateSettings = useEditorStore((state) => state.updateSettings)
  const resetSettings = useEditorStore((state) => state.resetSettings)

  const defaultSettings = {
    fontSize: 13,
    tabSize: 2,
    wordWrap: false,
    minimap: true,
    terminalFontSize: 13,
    lineNumbers: 'on'
  }
  const safe = settings || defaultSettings
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [open])

  if (!open) return null

  const handleFontSize = () => {
    updateSettings({ fontSize: safe.fontSize === 20 ? 13 : safe.fontSize + 1 })
  }
  const handleTabSize = () => {
    updateSettings({ tabSize: safe.tabSize === 4 ? 2 : safe.tabSize + 1 })
  }
  const handleWordWrap = () => {
    updateSettings({ wordWrap: !safe.wordWrap })
  }
  const handleLineNumbers = () => {
    updateSettings({
      lineNumbers: safe.lineNumbers === 'on' ? 'relative' : safe.lineNumbers === 'relative' ? 'off' : 'on'
    })
  }
  const handleMinimap = () => {
    updateSettings({ minimap: !safe.minimap })
  }

  return (
    <div className="settings-panel" role="dialog" aria-modal="true" aria-labelledby="title">
      <div className="content" onClick={(e) => e.stopPropagation()}>
        <h2 id="title">Paramètres</h2>
        <button className="reset" onClick={() => { resetSettings(); setOpen(false) }}>Réinitialiser</button>
        <div className="section">
          <p className="title">Éditeur</p>
          <div className="row">
            <span className="label">Taille de police</span>
            <div className="select" onClick={handleFontSize}>{safe.fontSize}</div>
          </div>
          <div className="row">
            <span className="label">Tab size</span>
            <div className="select" onClick={handleTabSize}>{safe.tabSize}</div>
          </div>
          <div className="row">
            <span className="label">Retour à la ligne</span>
            <div className="select" onClick={handleWordWrap}>{safe.wordWrap ? 'Activé' : 'Désactivé'}</div>
          </div>
          <div className="row">
            <span className="label">Numéros de ligne</span>
            <div className="select" onClick={handleLineNumbers}>{safe.lineNumbers}</div>
          </div>
          <div className="row">
            <span className="label">Minimap</span>
            <div className="select" onClick={handleMinimap}>{safe.minimap ? 'Activé' : 'Désactivé'}</div>
          </div>
        </div>
        <div className="section">
          <p className="title">Terminal</p>
          <div className="row">
            <span className="label">Taille de police</span>
            <div className="select" onClick={() => updateSettings({ terminalFontSize: safe.terminalFontSize === 15 ? 13 : safe.terminalFontSize + 1 })}>{safe.terminalFontSize}</div>
          </div>
          <div className="row">
            <span className="label">Copier sur sélection</span>
            <div className="toggle" onClick={() => updateSettings({ stickyScroll: !safe.stickyScroll })}>{safe.stickyScroll ? 'Activé' : 'Désactivé'}</div>
          </div>
        </div>
        <div className="section">
          <p className="title">Apparence</p>
          <div className="row">
            <span className="label">Arrondis</span>
            <div className="select"><span>var(--radius-sm)</span></div>
          </div>
          <div className="row">
            <span className="label">Densité</span>
            <div className="select"><span>Standard</span></div>
          </div>
        </div>
        <div className="footnote">
          <p>Modifications appliquées immédiatement. Cliquez en dehors pour fermer.</p>
        </div>
      </div>
    </div>
  )
}
