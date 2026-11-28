export function isMacPlatform(): boolean {
  return window.electronAPI.platform === 'darwin'
}

export function formatShortcut(shortcut: string): string {
  if (!isMacPlatform()) {
    return shortcut
  }

  return shortcut
    .replaceAll('Ctrl', '⌘')
    .replaceAll('Alt', 'Option')
}
