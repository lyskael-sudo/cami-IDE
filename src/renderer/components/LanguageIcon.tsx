import type { CSSProperties } from 'react'
import { File, Image as ImageIcon } from 'lucide-react'
import { isRasterImagePath, isSvgPath, languageForPath } from '../store/editorStore'
import { LANGUAGE_ICON_ASSETS } from './languageIconAssets'
import {
  LANGUAGE_COLORS,
  languageIconKeyForId,
  languageIconKeyForPath
} from './languageIconCatalog'

function TextBadge({
  label,
  size
}: {
  label: string
  size: number
}): React.JSX.Element {
  const text = label.slice(0, 3).toLocaleUpperCase()
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <rect x=".5" y=".5" width="15" height="15" rx="3" fill="var(--bg-active)" />
      <text
        x="8"
        y="8.35"
        fill="var(--text-secondary)"
        fontFamily="system-ui, sans-serif"
        fontSize={text.length > 2 ? 5 : 6.5}
        fontWeight="700"
        textAnchor="middle"
        dominantBaseline="middle"
      >
        {text}
      </text>
    </svg>
  )
}

export function LanguageIcon({
  filePath,
  languageId,
  kind = 'file',
  size = 15
}: {
  filePath?: string
  languageId?: string
  kind?: 'file' | 'extension'
  size?: number
}): React.JSX.Element {
  const language = languageId ?? (filePath ? languageForPath(filePath) : '')
  const fileIcon = filePath ? languageIconKeyForPath(filePath) : undefined
  const iconKey =
    fileIcon ??
    (language ? languageIconKeyForId(language) : undefined) ??
    (language && LANGUAGE_ICON_ASSETS[language] ? language : undefined)
  const iconUrl = iconKey ? LANGUAGE_ICON_ASSETS[iconKey] : undefined
  const isImage =
    (filePath !== undefined && (isRasterImagePath(filePath) || isSvgPath(filePath))) ||
    ['image', 'imagepreview'].includes(language.toLocaleLowerCase())

  if (isImage) {
    return <ImageIcon size={size} strokeWidth={1.7} aria-hidden="true" />
  }

  if (iconUrl) {
    const style: CSSProperties = {
      width: size,
      height: size,
      color: LANGUAGE_COLORS[iconKey ?? ''] ?? 'var(--text-secondary)',
      maskImage: `url("${iconUrl}")`,
      maskPosition: 'center',
      maskRepeat: 'no-repeat',
      maskSize: 'contain',
      WebkitMaskImage: `url("${iconUrl}")`,
      WebkitMaskPosition: 'center',
      WebkitMaskRepeat: 'no-repeat',
      WebkitMaskSize: 'contain'
    }
    return <span className="language-icon" style={style} aria-hidden="true" />
  }

  if (language && language.toLocaleLowerCase() !== 'plaintext') {
    return <TextBadge label={language} size={size} />
  }

  if (filePath) {
    const name = filePath.split(/[\\/]/).at(-1) ?? ''
    const extension = name.includes('.') ? name.split('.').at(-1) ?? '' : ''
    if (extension) return <TextBadge label={extension} size={size} />
  }

  if (kind === 'extension') {
    return <TextBadge label="EXT" size={size} />
  }

  return <File size={size - 1} strokeWidth={1.7} aria-hidden="true" />
}
