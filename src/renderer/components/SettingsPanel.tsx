import { useEffect, useState } from 'react'
import type { InstalledExtension } from '../../extensions'
import { getErrorMessage } from '../store/editorStore'
import { extensionThemeId, registerExtensionContributions } from '../extensionsRuntime'
import { useEditorStore } from '../store/editorStore'
import { AVAILABLE_THEMES } from './editorThemes'

// Rend le composant SettingsPanel avec son interface et ses interactions.
export function SettingsPanel() {
  const settings = useEditorStore((state) => state.settings)
  const updateSettings = useEditorStore((state) => state.updateSettings)
  const resetSettings = useEditorStore((state) => state.resetSettings)

  const safe = settings
  const [open, setOpen] = useState(false)
  const [extensions, setExtensions] = useState<InstalledExtension[]>([])
  const [extensionError, setExtensionError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void Promise.all([
      window.electronAPI.extensions.listInstalled(),
      window.electronAPI.extensions.listInstalledOpenVsx()
    ]).then(
      ([local, openVsx]) => {
        if (active) {
          const merged = new Map([...local, ...openVsx].map((extension) => [extension.manifest.id, extension]))
          const installed = [...merged.values()]
          setExtensions(installed.filter((extension) => extension.enabled))
          registerExtensionContributions(installed)
        }
      },
      (cause: unknown) => {
        if (active) setExtensionError(getErrorMessage(cause))
      }
    )
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
// Implémente la logique de h.
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [open])

  if (!open) return null

// Implémente la logique de cycle font size.
  const cycleFontSize = () => {
    updateSettings({ fontSize: safe.fontSize >= 24 ? 10 : safe.fontSize + 1 })
  }
// Implémente la logique de cycle tab size.
  const cycleTabSize = () => {
    updateSettings({ tabSize: safe.tabSize === 8 ? 2 : safe.tabSize === 4 ? 8 : 4 })
  }
// Inverse word wrap.
  const toggleWordWrap = () => {
    updateSettings({ wordWrap: !safe.wordWrap })
  }
// Implémente la logique de cycle line numbers.
  const cycleLineNumbers = () => {
    updateSettings({
      lineNumbers: safe.lineNumbers === 'on' ? 'relative' : safe.lineNumbers === 'relative' ? 'off' : 'on'
    })
  }
// Inverse minimap.
  const toggleMinimap = () => {
    updateSettings({ minimap: !safe.minimap })
  }
// Implémente la logique de cycle terminal font size.
  const cycleTerminalFontSize = () => {
    updateSettings({ terminalFontSize: safe.terminalFontSize >= 22 ? 10 : safe.terminalFontSize + 1 })
  }
// Inverse sticky scroll.
  const toggleStickyScroll = () => {
    updateSettings({ stickyScroll: !safe.stickyScroll })
  }
// Inverse font ligatures.
  const toggleFontLigatures = () => {
    updateSettings({ fontLigatures: !safe.fontLigatures })
  }
// Inverse bracket pair colorization.
  const toggleBracketPairColorization = () => {
    updateSettings({ bracketPairColorization: !safe.bracketPairColorization })
  }
// Implémente la logique de cycle theme.
  const themes = [
    ...AVAILABLE_THEMES,
    ...extensions.flatMap((extension) =>
      extension.manifest.contributes.themes.map((theme) => ({
        id: extensionThemeId(extension.manifest.id, theme.id),
        label: theme.label,
        description: `Extension ${extension.manifest.name}`
      }))
    )
  ]
  const cycleTheme = () => {
    const currentIndex = themes.findIndex((theme) => theme.id === safe.theme)
    const nextIndex = (Math.max(0, currentIndex) + 1) % themes.length
    updateSettings({ theme: themes[nextIndex].id })
  }
  const currentTheme = themes.find((theme) => theme.id === safe.theme) ?? themes[0]

  return (
    <div className="settings-panel" role="dialog" aria-modal="true" aria-labelledby="title">
      <div className="content" onClick={(e) => e.stopPropagation()}>
        <h2 id="title">Paramètres</h2>
        <button className="reset" onClick={() => { resetSettings(); setOpen(false) }}>Réinitialiser</button>

        <div className="section">
          <p className="title">Apparence</p>
          <div className="row">
            <span className="label">Thème</span>
            <div className="select" onClick={cycleTheme}>{currentTheme.label}</div>
          </div>
          {extensionError ? <p role="alert">{extensionError}</p> : null}
        </div>

        <div className="section">
          <p className="title">Éditeur</p>
          <div className="row">
            <span className="label">Taille de police</span>
            <div className="select" onClick={cycleFontSize}>{safe.fontSize}</div>
          </div>
          <div className="row">
            <span className="label">Tab size</span>
            <div className="select" onClick={cycleTabSize}>{safe.tabSize}</div>
          </div>
          <div className="row">
            <span className="label">Retour à la ligne</span>
            <div className="select" onClick={toggleWordWrap}>{safe.wordWrap ? 'Activé' : 'Désactivé'}</div>
          </div>
          <div className="row">
            <span className="label">Numéros de ligne</span>
            <div className="select" onClick={cycleLineNumbers}>{safe.lineNumbers}</div>
          </div>
          <div className="row">
            <span className="label">Minimap</span>
            <div className="select" onClick={toggleMinimap}>{safe.minimap ? 'Activé' : 'Désactivé'}</div>
          </div>
          <div className="row">
            <span className="label">Ligatures de police</span>
            <div className="select" onClick={toggleFontLigatures}>{safe.fontLigatures ? 'Activé' : 'Désactivé'}</div>
          </div>
          <div className="row">
            <span className="label">Colorisation paires d'accolades</span>
            <div className="select" onClick={toggleBracketPairColorization}>{safe.bracketPairColorization ? 'Activé' : 'Désactivé'}</div>
          </div>
          <div className="row">
            <span className="label">Défilement ancré (sticky scroll)</span>
            <div className="select" onClick={toggleStickyScroll}>{safe.stickyScroll ? 'Activé' : 'Désactivé'}</div>
          </div>
        </div>

        <div className="section">
          <p className="title">Terminal</p>
          <div className="row">
            <span className="label">Taille de police</span>
            <div className="select" onClick={cycleTerminalFontSize}>{safe.terminalFontSize}</div>
          </div>
        </div>

        <div className="footnote">
          <p>Modifications appliquées immédiatement. Cliquez en dehors pour fermer.</p>
        </div>
      </div>
    </div>
  )
}
