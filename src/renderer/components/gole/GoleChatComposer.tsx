import { FileCode2, Send, Square } from 'lucide-react'
import { useState } from 'react'
import { useEditorStore } from '../../store/editorStore'
import { SLASH_COMMANDS, type SlashCommandItem } from './goleConstants'

interface GoleChatComposerProps {
  draft: string
  disabled: boolean
  busy: boolean
  canSend: boolean
  placeholder: string
  onDraftChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  onSlashCommand: (command: SlashCommandItem) => void
}

export function GoleChatComposer({
  draft,
  disabled,
  busy,
  canSend,
  placeholder,
  onDraftChange,
  onSend,
  onStop,
  onSlashCommand
}: GoleChatComposerProps): React.JSX.Element {
  const [slashIndex, setSlashIndex] = useState(0)
  const [mentionIndex, setMentionIndex] = useState(0)
  const openFiles = useEditorStore((state) => state.openFiles)
  const workspacePath = useEditorStore((state) => state.workspace?.path ?? '')

  const slashQuery = draft.match(/^\/[^\s]*$/)?.[0] ?? null
  const matchingSlash = slashQuery
    ? SLASH_COMMANDS.filter((item) => item.command.startsWith(slashQuery.toLowerCase()))
    : []

  const mentionMatch = draft.match(/(?:^|\s)@([^\s]*)$/)
  const mentionQuery = mentionMatch ? mentionMatch[1]!.toLowerCase() : null
  const matchingFiles =
    mentionQuery !== null
      ? openFiles
          .map((file) => {
            const rel =
              workspacePath && file.path.startsWith(`${workspacePath}/`)
                ? file.path.slice(workspacePath.length + 1).replace(/\\/g, '/')
                : file.name
            return { name: file.name, relativePath: rel }
          })
          .filter((item) => item.relativePath.toLowerCase().includes(mentionQuery))
          .slice(0, 8)
      : []

  const insertMention = (relativePath: string): void => {
    const replaced = draft.replace(/@([^\s]*)$/, `@${relativePath} `)
    onDraftChange(replaced)
    setMentionIndex(0)
  }

  return (
    <div className="gole-chat-composer">
      {matchingSlash.length > 0 ? (
        <div className="gole-slash-menu" role="listbox" aria-label="Commandes Gole">
          {matchingSlash.map((command, index) => (
            <button
              key={command.command}
              type="button"
              role="option"
              aria-selected={slashIndex === index}
              className={`gole-slash-option${slashIndex === index ? ' is-selected' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSlashCommand(command)}
            >
              <span className="gole-slash-command">{command.command}</span>
              <span className="gole-slash-copy">
                <strong>{command.label}</strong>
                <small>{command.description}</small>
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {matchingSlash.length === 0 && matchingFiles.length > 0 ? (
        <div className="gole-slash-menu" role="listbox" aria-label="Mentionner un fichier">
          {matchingFiles.map((file, index) => (
            <button
              key={file.relativePath}
              type="button"
              role="option"
              aria-selected={mentionIndex === index}
              className={`gole-slash-option${mentionIndex === index ? ' is-selected' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertMention(file.relativePath)}
            >
              <FileCode2 size={13} />
              <span className="gole-slash-copy">
                <strong>{file.name}</strong>
                <small>{file.relativePath}</small>
              </span>
            </button>
          ))}
        </div>
      ) : null}

      <textarea
        aria-label="Message pour Gole"
        placeholder={placeholder}
        value={draft}
        disabled={disabled}
        rows={3}
        onChange={(event) => {
          onDraftChange(event.target.value)
          setSlashIndex(0)
          setMentionIndex(0)
        }}
        onKeyDown={(event) => {
          if (matchingSlash.length > 0) {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setSlashIndex((i) => (i + 1) % matchingSlash.length)
              return
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              setSlashIndex((i) => (i - 1 + matchingSlash.length) % matchingSlash.length)
              return
            }
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              const cmd = matchingSlash[slashIndex] ?? matchingSlash[0]
              if (cmd) onSlashCommand(cmd)
              return
            }
          }
          if (matchingFiles.length > 0 && (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey))) {
            event.preventDefault()
            const target = matchingFiles[mentionIndex] ?? matchingFiles[0]
            if (target) insertMention(target.relativePath)
            return
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            onSend()
          }
        }}
      />

      <div className="gole-chat-composer-actions">
        <span>/ commandes · @fichier · Entrée pour envoyer</span>
        {busy ? (
          <button
            type="button"
            className="gole-chat-send"
            title="Arrêter Gole"
            aria-label="Arrêter Gole"
            onClick={onStop}
          >
            <Square size={13} fill="currentColor" />
          </button>
        ) : (
          <button
            type="button"
            className="gole-chat-send"
            title="Envoyer à Gole"
            aria-label="Envoyer à Gole"
            disabled={!canSend}
            onClick={onSend}
          >
            <Send size={14} />
          </button>
        )}
      </div>
    </div>
  )
}
