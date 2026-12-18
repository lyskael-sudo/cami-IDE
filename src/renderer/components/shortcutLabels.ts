// Indique si mac platform.
export function isMacPlatform(): boolean {
  return window.electronAPI.platform === 'darwin'
}

// Implémente la logique de format shortcut.
export function formatShortcut(shortcut: string): string {
  if (!isMacPlatform()) {
    return shortcut
  }

  return shortcut
    .replaceAll('Ctrl', '⌘')
    .replaceAll('Alt', 'Option')
}
