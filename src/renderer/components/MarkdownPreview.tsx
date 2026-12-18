import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { useMemo } from 'react'

interface MarkdownPreviewProps {
  content: string
  fileName: string
}

// Convertit le Markdown en HTML nettoyé avant de l’afficher en aperçu.
export function MarkdownPreview({
  content,
  fileName
}: MarkdownPreviewProps): React.JSX.Element {
  const html = useMemo(
    () => DOMPurify.sanitize(marked.parse(content, { async: false })),
    [content]
  )

  return (
    <article
      className="markdown-preview"
      aria-label={`Aperçu Markdown de ${fileName}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
