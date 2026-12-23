export const AVAILABLE_THEMES = [
  { id: 'cami-dark', label: 'Cami Sombre', description: 'Thème sombre équilibré' },
  { id: 'cami-light', label: 'Cami Clair', description: 'Thème clair pour environnements lumineux' },
  { id: 'cami-high-contrast', label: 'Contraste Élevé', description: 'Contraste renforcé et accents lisibles' },
  { id: 'cami-dracula', label: 'Dracula', description: 'Palette violette et pastel' },
  { id: 'cami-neon', label: 'Néo transparent · Cyan/Rouge', description: 'Surfaces translucides, accents cyan et rouge' },
  { id: 'cami-tui', label: 'TUI · Terminal', description: 'Transforme toute l’interface Cami en TUI monospace à bordures nettes' }
] as const

export type BuiltInThemeId = (typeof AVAILABLE_THEMES)[number]['id']

export interface UiThemePalette {
  colorScheme: 'dark' | 'light'
  colors: {
    root: string
    titlebar: string
    activity: string
    sidebar: string
    editor: string
    panel: string
    tabbar: string
    elevated: string
    hover: string
    active: string
    input: string
    border: string
    borderStrong: string
    borderSoft: string
    text: string
    textSecondary: string
    textMuted: string
    textFaint: string
    accent: string
    accentStrong: string
    accentMuted: string
    accentSurface: string
    success: string
    warning: string
    danger: string
    focus: string
  }
}

export const UI_THEME_PALETTES: Record<BuiltInThemeId, UiThemePalette> = {
  'cami-dark': {
    colorScheme: 'dark',
    colors: {
      root: '#0b0e14', titlebar: '#090c11', activity: '#090c10', sidebar: '#0a0e14',
      editor: '#0d1117', panel: '#0a0e14', tabbar: '#090c11', elevated: '#131720',
      hover: '#161c26', active: '#1b2534', input: '#0a0f16', border: 'rgba(255,255,255,.06)',
      borderStrong: 'rgba(255,255,255,.1)', borderSoft: 'rgba(255,255,255,.045)',
      text: '#d6dee9', textSecondary: '#9ba9ba', textMuted: '#6d7b8c', textFaint: '#4b5868',
      accent: '#68b5ff', accentStrong: '#8ac7ff', accentMuted: '#23496a',
      accentSurface: '#10283c', success: '#7dceac', warning: '#e4b561', danger: '#f37b84',
      focus: '#5ea9eb'
    }
  },
  'cami-light': {
    colorScheme: 'light',
    colors: {
      root: '#eef2f6', titlebar: '#f8fafc', activity: '#e9eef4', sidebar: '#f5f7fa',
      editor: '#ffffff', panel: '#f5f7fa', tabbar: '#f1f4f8', elevated: '#ffffff',
      hover: '#e8edf3', active: '#dce8f5', input: '#ffffff', border: 'rgba(25,40,58,.12)',
      borderStrong: 'rgba(25,40,58,.2)', borderSoft: 'rgba(25,40,58,.08)',
      text: '#202b38', textSecondary: '#465568', textMuted: '#667589', textFaint: '#8290a0',
      accent: '#0969da', accentStrong: '#0550ae', accentMuted: '#b6d5f5',
      accentSurface: '#dcecff', success: '#16834b', warning: '#9a6700', danger: '#cf222e',
      focus: '#0969da'
    }
  },
  'cami-high-contrast': {
    colorScheme: 'dark',
    colors: {
      root: '#000000', titlebar: '#000000', activity: '#000000', sidebar: '#000000',
      editor: '#000000', panel: '#000000', tabbar: '#000000', elevated: '#101010',
      hover: '#202020', active: '#333333', input: '#000000', border: '#777777',
      borderStrong: '#aaaaaa', borderSoft: '#555555', text: '#ffffff', textSecondary: '#ffffff',
      textMuted: '#dddddd', textFaint: '#bbbbbb', accent: '#00ffff', accentStrong: '#ffff00',
      accentMuted: '#004b4b', accentSurface: '#102a2a', success: '#00ff66', warning: '#ffff00',
      danger: '#ff5555', focus: '#ffff00'
    }
  },
  'cami-dracula': {
    colorScheme: 'dark',
    colors: {
      root: '#21222c', titlebar: '#191a21', activity: '#191a21', sidebar: '#1e1f29',
      editor: '#282a36', panel: '#1e1f29', tabbar: '#21222c', elevated: '#2d2f3d',
      hover: '#343746', active: '#44475a', input: '#21222c', border: 'rgba(248,248,242,.1)',
      borderStrong: 'rgba(248,248,242,.18)', borderSoft: 'rgba(248,248,242,.07)',
      text: '#f8f8f2', textSecondary: '#d3d5e0', textMuted: '#a0a4bc', textFaint: '#74799a',
      accent: '#bd93f9', accentStrong: '#d2b2ff', accentMuted: '#574475',
      accentSurface: '#373047', success: '#50fa7b', warning: '#ffb86c', danger: '#ff5555',
      focus: '#bd93f9'
    }
  },
  'cami-neon': {
    colorScheme: 'dark',
    colors: {
      root: '#080d17', titlebar: 'rgba(8,13,23,.82)', activity: 'rgba(7,12,22,.86)',
      sidebar: 'rgba(10,18,31,.82)', editor: 'rgba(9,16,29,.78)', panel: 'rgba(8,14,25,.86)',
      tabbar: 'rgba(8,13,23,.8)', elevated: 'rgba(16,28,47,.88)', hover: 'rgba(21,48,67,.8)',
      active: 'rgba(20,62,81,.86)', input: 'rgba(8,16,29,.88)', border: 'rgba(83,224,255,.14)',
      borderStrong: 'rgba(83,224,255,.32)', borderSoft: 'rgba(83,224,255,.09)',
      text: '#d9f7ff', textSecondary: '#a1d5e4', textMuted: '#6f9eae', textFaint: '#4a7483',
      accent: '#42e8ff', accentStrong: '#7df2ff', accentMuted: '#185c6c',
      accentSurface: 'rgba(12,82,99,.48)', success: '#6de7b2', warning: '#ffd166',
      danger: '#ff5364', focus: '#42e8ff'
    }
  },
  'cami-tui': {
    colorScheme: 'dark',
    colors: {
      root: '#050805', titlebar: '#050805', activity: '#050805',
      sidebar: '#070b07', editor: '#050805', panel: '#070b07',
      tabbar: '#050805', elevated: '#0b120b', hover: '#102010',
      active: '#163316', input: '#040704', border: '#2a5a2a',
      borderStrong: '#4af626', borderSoft: '#1b3b1b',
      text: '#d6ffd0', textSecondary: '#8ee088', textMuted: '#5a9c56', textFaint: '#356133',
      accent: '#4af626', accentStrong: '#8aff70', accentMuted: '#1c4d18',
      accentSurface: '#0d260b', success: '#4af626', warning: '#ffb000',
      danger: '#ff5555', focus: '#4af626'
    }
  }
}

export function builtInThemeId(themeId: string): BuiltInThemeId {
  return AVAILABLE_THEMES.some((theme) => theme.id === themeId)
    ? (themeId as BuiltInThemeId)
    : 'cami-dark'
}
