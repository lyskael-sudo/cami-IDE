import DOMPurify from 'dompurify'
import { useEffect, useState } from 'react'
import { getErrorMessage } from '../store/editorStore'

export function ImagePreview({ filePath }: { filePath: string }): React.JSX.Element {
  const [src, setSrc] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setSrc(null)
    setError(null)
    void window.electronAPI.workspace.readImage(filePath).then(
      (image) => {
        if (!active) return
        if (image.encoding === 'utf8') {
          const safeSvg = DOMPurify.sanitize(image.content, {
            USE_PROFILES: { svg: true, svgFilters: false },
            FORBID_TAGS: ['foreignObject', 'script', 'style'],
            FORBID_ATTR: ['href', 'xlink:href', 'style', 'onload']
          })
          setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(safeSvg)}`)
        } else {
          setSrc(`data:${image.mimeType};base64,${image.content}`)
        }
      },
      (cause: unknown) => {
        if (active) setError(getErrorMessage(cause))
      }
    )
    return () => {
      active = false
    }
  }, [filePath])

  return (
    <div className="image-preview" aria-label={`Aperçu de ${filePath}`}>
      {error ? (
        <p className="image-preview-error" role="alert">{error}</p>
      ) : src ? (
        <img src={src} alt={filePath.split(/[\\/]/).pop() ?? 'Image'} />
      ) : (
        <p className="image-preview-loading" aria-busy="true">Chargement de l’image…</p>
      )}
    </div>
  )
}
