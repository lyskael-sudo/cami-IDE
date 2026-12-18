import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import type { MenuCommand } from '../preload'

type WindowGetter = () => BrowserWindow | null

interface ShortcutDefinition {
  code: string
  command: MenuCommand
  primary?: boolean
  shift?: boolean
  alt?: boolean
}

const shortcutDefinitions: ShortcutDefinition[] = [
  { code: 'KeyP', command: 'quick-open' },
  { code: 'KeyU', command: 'show-settings' },
  { code: 'KeyO', command: 'open-workspace' },
  { code: 'KeyN', command: 'new-file' },
  { code: 'KeyN', command: 'new-folder', shift: true },
  { code: 'KeyS', command: 'save-active' },
  { code: 'KeyS', command: 'save-all', alt: true },
  { code: 'KeyW', command: 'close-active-tab' },
  { code: 'KeyP', command: 'command-palette', shift: true },
  { code: 'KeyF', command: 'focus-search', shift: true },
  { code: 'Backslash', command: 'split-editor' },
  { code: 'KeyJ', command: 'toggle-panel' },
  { code: 'KeyB', command: 'toggle-sidebar' },
  { code: 'Backquote', command: 'toggle-terminal' },
  { code: 'KeyM', command: 'show-problems', shift: true },
  { code: 'KeyU', command: 'show-output', shift: true },
  { code: 'KeyG', command: 'show-git', shift: true },
  { code: 'KeyD', command: 'show-debug', shift: true },
  { code: 'KeyB', command: 'run-task', shift: true },
  { code: 'KeyY', command: 'show-debug-console', shift: true },
  { code: 'KeyW', command: 'show-web-preview', shift: true },
  { code: 'KeyO', command: 'show-symbols', shift: true },
  { code: 'KeyT', command: 'workspace-symbols' },
  { code: 'KeyF', command: 'format-document', primary: false, shift: true, alt: true },
  { code: 'F5', command: 'debug-start-or-continue', primary: false },
  { code: 'F5', command: 'debug-stop', primary: false, shift: true },
  { code: 'F9', command: 'debug-toggle-breakpoint', primary: false },
  { code: 'F10', command: 'debug-step-over', primary: false },
  { code: 'F11', command: 'debug-step-into', primary: false },
  { code: 'F11', command: 'debug-step-out', primary: false, shift: true },
  { code: 'ArrowDown', command: 'cursor-line-down-select', primary: false, shift: true, alt: true },
  { code: 'ArrowUp', command: 'cursor-line-up-select', primary: false, shift: true, alt: true },
  { code: 'ArrowUp', command: 'add-cursor-above', alt: true },
  { code: 'ArrowDown', command: 'add-cursor-below', alt: true },
  { code: 'KeyD', command: 'select-next-occurrence' },
  { code: 'KeyL', command: 'select-all-occurrences', shift: true },
  { code: 'ArrowRight', command: 'expand-selection', shift: true, alt: true },
  { code: 'ArrowLeft', command: 'shrink-selection', shift: true, alt: true },
  { code: 'KeyL', command: 'select-line' },
  { code: 'KeyG', command: 'go-to-line' },
  { code: 'F12', command: 'go-to-definition', primary: false },
  { code: 'F12', command: 'go-to-declaration' },
  { code: 'F12', command: 'go-to-references', primary: false, shift: true },
  { code: 'F12', command: 'go-to-implementation', primary: false, alt: true },
  { code: 'F8', command: 'next-problem', primary: false, alt: true },
  { code: 'F8', command: 'prev-problem', primary: false, alt: true, shift: true },
  { code: 'ArrowLeft', command: 'navigate-back', alt: true },
  { code: 'ArrowRight', command: 'navigate-forward', alt: true },
  { code: 'Tab', command: 'next-editor' },
  { code: 'Tab', command: 'previous-editor', shift: true }
]

/** Transmet une commande de menu à la fenêtre ciblée. */
function dispatchCommand(getWindow: WindowGetter, command: MenuCommand): void {
  const target = BrowserWindow.getFocusedWindow() ?? getWindow()
  if (!target || target.isDestroyed()) {
    return
  }

  target.webContents.send('menu:command', command)
}

/** Installe les raccourcis clavier globaux de la fenêtre. */
export function installWindowShortcuts(window: BrowserWindow): void {
  const usesCommandKey = process.platform === 'darwin'

  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') {
      return
    }

    const primaryModifier = usesCommandKey ? input.meta : input.control
    const oppositeModifier = usesCommandKey ? input.control : input.meta
    if (oppositeModifier) {
      return
    }

    if (primaryModifier && input.code === 'KeyW' && input.shift && !input.alt) {
      event.preventDefault()
      if (!input.isAutoRepeat) {
        window.close()
      }
      return
    }

    if (primaryModifier && input.code === 'KeyQ' && !input.shift && !input.alt) {
      event.preventDefault()
      if (!input.isAutoRepeat) {
        app.quit()
      }
      return
    }

    const shortcut = shortcutDefinitions.find((candidate) => {
      return (
        candidate.code === input.code &&
        Boolean(candidate.primary ?? true) === primaryModifier &&
        Boolean(candidate.shift) === input.shift &&
        Boolean(candidate.alt) === input.alt
      )
    })

    if (!shortcut) {
      return
    }

    event.preventDefault()
    if (!input.isAutoRepeat) {
      dispatchCommand(() => window, shortcut.command)
    }
  })
}

/** Construit et installe le menu applicatif natif. */
export function installApplicationMenu(getWindow: WindowGetter): void {
  const isMac = process.platform === 'darwin'
  const template: MenuItemConstructorOptions[] = []

  if (isMac) {
    template.push({
      label: app.name,
      submenu: [
        { role: 'about', label: 'À propos de Cami' },
        { type: 'separator' },
        { role: 'services', label: 'Services' },
        { type: 'separator' },
        { role: 'hide', label: 'Masquer Cami' },
        { role: 'hideOthers', label: 'Masquer les autres' },
        { role: 'unhide', label: 'Tout afficher' },
        { type: 'separator' },
        { role: 'quit', label: 'Quitter Cami' }
      ]
    })
  }

  template.push({
    label: 'Fichier',
    submenu: [
      {
        label: 'Ouvrir rapidement un fichier…',
        accelerator: 'CmdOrCtrl+P',
        click: () => dispatchCommand(getWindow, 'quick-open')
      },
      { type: 'separator' },
      {
        label: 'Ouvrir un dossier…',
        accelerator: 'CmdOrCtrl+O',
        click: () => dispatchCommand(getWindow, 'open-workspace')
      },
      {
        label: 'Nouveau fichier',
        accelerator: 'CmdOrCtrl+N',
        click: () => dispatchCommand(getWindow, 'new-file')
      },
      {
        label: 'Nouveau dossier',
        accelerator: 'CmdOrCtrl+Shift+N',
        click: () => dispatchCommand(getWindow, 'new-folder')
      },
      { type: 'separator' },
      {
        label: 'Enregistrer',
        accelerator: 'CmdOrCtrl+S',
        click: () => dispatchCommand(getWindow, 'save-active')
      },
      {
        label: 'Enregistrer tout',
        accelerator: 'CmdOrCtrl+Alt+S',
        click: () => dispatchCommand(getWindow, 'save-all')
      },
      { type: 'separator' },
      {
        label: 'Fermer l’onglet',
        accelerator: 'CmdOrCtrl+W',
        click: () => dispatchCommand(getWindow, 'close-active-tab')
      },
      {
        label: 'Fermer tous les onglets',
        click: () => dispatchCommand(getWindow, 'close-all-tabs')
      },
      {
        label: 'Fermer la fenêtre',
        accelerator: 'CmdOrCtrl+Shift+W',
        role: 'close'
      },
      { type: 'separator' },
      isMac
        ? { role: 'quit', label: 'Quitter Cami' }
        : { role: 'quit', label: 'Quitter Cami', accelerator: 'CmdOrCtrl+Q' }
    ]
  })

  template.push({
    label: 'Édition',
    submenu: [
      { role: 'undo', label: 'Annuler' },
      { role: 'redo', label: 'Rétablir' },
      { type: 'separator' },
      { role: 'cut', label: 'Couper' },
      { role: 'copy', label: 'Copier' },
      { role: 'paste', label: 'Coller' },
      { role: 'delete', label: 'Supprimer' },
      { type: 'separator' },
      { role: 'selectAll', label: 'Tout sélectionner' },
      { type: 'separator' },
      {
        label: 'Formater le document',
        accelerator: 'Shift+Alt+F',
        click: () => dispatchCommand(getWindow, 'format-document')
      }
    ]
  })

  template.push({
    label: 'Sélection',
    submenu: [
      {
        label: 'Dupliquer la ligne vers le bas',
        accelerator: 'Alt+Shift+Down',
        click: () => dispatchCommand(getWindow, 'cursor-line-down-select')
      },
      {
        label: 'Dupliquer la ligne vers le haut',
        accelerator: 'Alt+Shift+Up',
        click: () => dispatchCommand(getWindow, 'cursor-line-up-select')
      },
      { type: 'separator' },
      {
        label: 'Ajouter un curseur au-dessus',
        accelerator: 'CmdOrCtrl+Alt+Up',
        click: () => dispatchCommand(getWindow, 'add-cursor-above')
      },
      {
        label: 'Ajouter un curseur en dessous',
        accelerator: 'CmdOrCtrl+Alt+Down',
        click: () => dispatchCommand(getWindow, 'add-cursor-below')
      },
      { type: 'separator' },
      {
        label: 'Sélectionner toutes les occurrences',
        accelerator: 'CmdOrCtrl+Shift+L',
        click: () => dispatchCommand(getWindow, 'select-all-occurrences')
      },
      {
        label: 'Sélectionner l\'occurrence suivante',
        accelerator: 'CmdOrCtrl+D',
        click: () => dispatchCommand(getWindow, 'select-next-occurrence')
      },
      { type: 'separator' },
      {
        label: 'Étendre la sélection',
        accelerator: 'Shift+Alt+Right',
        click: () => dispatchCommand(getWindow, 'expand-selection')
      },
      {
        label: 'Réduire la sélection',
        accelerator: 'Shift+Alt+Left',
        click: () => dispatchCommand(getWindow, 'shrink-selection')
      },
      { type: 'separator' },
      {
        label: 'Sélectionner le contenu de la ligne',
        accelerator: 'CmdOrCtrl+L',
        click: () => dispatchCommand(getWindow, 'select-line')
      }
    ]
  })

  template.push({
    label: 'Accéder',
    submenu: [
      {
        label: 'Ouvrir un fichier…',
        accelerator: 'CmdOrCtrl+P',
        click: () => dispatchCommand(getWindow, 'quick-open')
      },
      {
        label: 'Ouvrir un fichier à côté…',
        accelerator: 'CmdOrCtrl+K P',
        click: () => dispatchCommand(getWindow, 'quick-open-side')
      },
      { type: 'separator' },
      {
        label: 'Aller à la ligne…',
        accelerator: 'CmdOrCtrl+G',
        click: () => dispatchCommand(getWindow, 'go-to-line')
      },
      {
        label: 'Aller à la définition',
        accelerator: 'F12',
        click: () => dispatchCommand(getWindow, 'go-to-definition')
      },
      {
        label: 'Aller à la déclaration',
        accelerator: 'CmdOrCtrl+F12',
        click: () => dispatchCommand(getWindow, 'go-to-declaration')
      },
      {
        label: 'Aller aux références',
        accelerator: 'Shift+F12',
        click: () => dispatchCommand(getWindow, 'go-to-references')
      },
      {
        label: 'Aller à l\'implémentation',
        accelerator: 'Alt+F12',
        click: () => dispatchCommand(getWindow, 'go-to-implementation')
      },
      {
        label: 'Aller au symbole…',
        accelerator: 'CmdOrCtrl+Shift+O',
        click: () => dispatchCommand(getWindow, 'show-symbols')
      },
      {
        label: 'Aller au symbole dans le dossier…',
        accelerator: 'CmdOrCtrl+T',
        click: () => dispatchCommand(getWindow, 'workspace-symbols')
      },
      { type: 'separator' },
      {
        label: 'Aller au problème suivant',
        accelerator: 'Alt+F8',
        click: () => dispatchCommand(getWindow, 'next-problem')
      },
      {
        label: 'Aller au problème précédent',
        accelerator: 'Shift+Alt+F8',
        click: () => dispatchCommand(getWindow, 'prev-problem')
      },
      { type: 'separator' },
      {
        label: 'Naviguer en arrière',
        accelerator: 'CmdOrCtrl+Alt+Left',
        click: () => dispatchCommand(getWindow, 'navigate-back')
      },
      {
        label: 'Naviguer en avant',
        accelerator: 'CmdOrCtrl+Alt+Right',
        click: () => dispatchCommand(getWindow, 'navigate-forward')
      },
      { type: 'separator' },
      {
        label: 'Aller au fichier suivant',
        accelerator: 'CmdOrCtrl+Tab',
        click: () => dispatchCommand(getWindow, 'next-editor')
      },
      {
        label: 'Aller au fichier précédent',
        accelerator: 'CmdOrCtrl+Shift+Tab',
        click: () => dispatchCommand(getWindow, 'previous-editor')
      }
    ]
  })

  template.push({
    label: 'Affichage',
    submenu: [
      {
        label: 'Palette de commandes…',
        accelerator: 'CmdOrCtrl+Shift+P',
        click: () => dispatchCommand(getWindow, 'command-palette')
      },
      {
        label: 'Rechercher dans le dossier',
        accelerator: 'CmdOrCtrl+Shift+F',
        click: () => dispatchCommand(getWindow, 'focus-search')
      },
      { type: 'separator' },
      {
        label: 'Diviser l’éditeur',
        accelerator: 'CmdOrCtrl+\\',
        click: () => dispatchCommand(getWindow, 'split-editor')
      },
      {
        label: 'Fermer la division',
        click: () => dispatchCommand(getWindow, 'close-split-editor')
      },
      { type: 'separator' },
      {
        label: 'Afficher le panneau',
        accelerator: 'CmdOrCtrl+J',
        click: () => dispatchCommand(getWindow, 'toggle-panel')
      },
      {
        label: 'Afficher la barre latérale',
        accelerator: 'CmdOrCtrl+B',
        click: () => dispatchCommand(getWindow, 'toggle-sidebar')
      },
      {
        label: 'Terminal intégré',
        accelerator: 'CmdOrCtrl+`',
        click: () => dispatchCommand(getWindow, 'toggle-terminal')
      },
      {
        label: 'Problèmes',
        accelerator: 'CmdOrCtrl+Shift+M',
        click: () => dispatchCommand(getWindow, 'show-problems')
      },
      {
        label: 'Sortie',
        accelerator: 'CmdOrCtrl+Shift+U',
        click: () => dispatchCommand(getWindow, 'show-output')
      },
      { type: 'separator' },
      {
        label: 'Contrôle de source',
        accelerator: 'CmdOrCtrl+Shift+G',
        click: () => dispatchCommand(getWindow, 'show-git')
      },
      {
        label: 'Exécuter et déboguer',
        accelerator: 'CmdOrCtrl+Shift+D',
        click: () => dispatchCommand(getWindow, 'show-debug')
      },
      {
        label: 'Tâches',
        accelerator: 'CmdOrCtrl+Shift+B',
        click: () => dispatchCommand(getWindow, 'run-task')
      },
      {
        label: 'Console de débogage',
        accelerator: 'CmdOrCtrl+Shift+Y',
        click: () => dispatchCommand(getWindow, 'show-debug-console')
      },
      {
        label: 'Aperçu Web',
        accelerator: 'CmdOrCtrl+Shift+W',
        click: () => dispatchCommand(getWindow, 'show-web-preview')
      },
      {
        label: 'Plan du fichier',
        accelerator: 'CmdOrCtrl+Shift+O',
        click: () => dispatchCommand(getWindow, 'show-symbols')
      },
      {
        label: 'Symboles du dossier',
        accelerator: 'CmdOrCtrl+T',
        click: () => dispatchCommand(getWindow, 'workspace-symbols')
      },
      { type: 'separator' },
      ...(app.isPackaged
        ? []
        : ([
            { role: 'reload', label: 'Recharger' },
            { role: 'forceReload', label: 'Forcer le rechargement' },
            { role: 'toggleDevTools', label: 'Outils de développement' },
            { type: 'separator' }
          ] satisfies MenuItemConstructorOptions[])),
      { role: 'resetZoom', label: 'Taille réelle' },
      { role: 'zoomIn', label: 'Zoom avant' },
      { role: 'zoomOut', label: 'Zoom arrière' },
      { type: 'separator' },
      { role: 'togglefullscreen', label: 'Plein écran' }
    ]
  })

  template.push({
    label: 'Exécution',
    submenu: [
      {
        label: 'Démarrer ou continuer',
        accelerator: 'F5',
        click: () => dispatchCommand(getWindow, 'debug-start-or-continue')
      },
      {
        label: 'Arrêter le débogage',
        accelerator: 'Shift+F5',
        click: () => dispatchCommand(getWindow, 'debug-stop')
      },
      { type: 'separator' },
      {
        label: 'Pas à pas par-dessus',
        accelerator: 'F10',
        click: () => dispatchCommand(getWindow, 'debug-step-over')
      },
      {
        label: 'Pas à pas dans',
        accelerator: 'F11',
        click: () => dispatchCommand(getWindow, 'debug-step-into')
      },
      {
        label: 'Sortir de la fonction',
        accelerator: 'Shift+F11',
        click: () => dispatchCommand(getWindow, 'debug-step-out')
      },
      {
        label: 'Activer ou désactiver un point d’arrêt',
        accelerator: 'F9',
        click: () => dispatchCommand(getWindow, 'debug-toggle-breakpoint')
      },
      { type: 'separator' },
      {
        label: 'Exécuter une tâche…',
        accelerator: 'CmdOrCtrl+Shift+B',
        click: () => dispatchCommand(getWindow, 'run-task')
      }
    ]
  })

  template.push({
    label: 'Terminal',
    submenu: [
      {
        label: 'Nouveau terminal',
        accelerator: 'CmdOrCtrl+Shift+`',
        click: () => dispatchCommand(getWindow, 'toggle-terminal')
      }
    ]
  })

  if (isMac) {
    template.push({
      label: 'Fenêtre',
      submenu: [
        { role: 'minimize', label: 'Réduire' },
        { role: 'zoom', label: 'Zoom' },
        { type: 'separator' },
        { role: 'front', label: 'Tout ramener au premier plan' }
      ]
    })
  }

  template.push({
    label: 'Aide',
    submenu: [
      {
        label: 'À propos de Cami',
        click: () => app.showAboutPanel()
      }
    ]
  })

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
