import { Check, FileDiff, LoaderCircle, ShieldAlert, X } from 'lucide-react'
import type { GoleChatEvent, GoleProposedEdit } from '../../../preload'

export type ToolApprovalRequest = Extract<GoleChatEvent, { type: 'tool-approval-needed' }>

interface GoleApprovalAndDiffProps {
  pendingApprovals: ToolApprovalRequest[]
  proposedEdits: GoleProposedEdit[]
  submittingApproval: string | null
  submittingEditId: string | null
  onDecideApproval: (request: ToolApprovalRequest, approved: boolean) => void
  onDecideEdit: (edit: GoleProposedEdit, accept: boolean) => void
}

export function GoleApprovalAndDiff({
  pendingApprovals,
  proposedEdits,
  submittingApproval,
  submittingEditId,
  onDecideApproval,
  onDecideEdit
}: GoleApprovalAndDiffProps): React.JSX.Element {
  return (
    <>
      {pendingApprovals.map((pendingApproval) => (
        <div
          key={pendingApproval.approvalId}
          className="gole-tool-approval"
          role="alertdialog"
          aria-label="Approbation d’une action Gole"
        >
          <div className="gole-tool-approval-title">
            <ShieldAlert size={15} />
            <strong>Gole demande l’autorisation</strong>
          </div>
          <span className="gole-tool-approval-name">{pendingApproval.name}</span>
          <pre>{JSON.stringify(pendingApproval.args, null, 2)}</pre>
          <div className="gole-tool-approval-actions">
            <button
              type="button"
              className="gole-tool-deny"
              disabled={submittingApproval !== null}
              onClick={() => onDecideApproval(pendingApproval, false)}
            >
              <X size={13} />
              Refuser
            </button>
            <button
              type="button"
              className="gole-tool-approve"
              disabled={submittingApproval !== null}
              onClick={() => onDecideApproval(pendingApproval, true)}
            >
              {submittingApproval === pendingApproval.approvalId ? (
                <LoaderCircle size={13} className="spin" />
              ) : (
                <Check size={13} />
              )}
              Autoriser
            </button>
          </div>
        </div>
      ))}

      {proposedEdits
        .filter((edit) => edit.status === 'pending')
        .map((edit) => (
          <div
            key={edit.id}
            className="gole-tool-approval gole-diff-card"
            role="region"
            aria-label={`Modification proposée pour ${edit.relativePath}`}
          >
            <div className="gole-tool-approval-title">
              <FileDiff size={14} />
              <strong>{edit.relativePath}</strong>
            </div>
            <div className="gole-diff-preview">
              {edit.originalSnippet ? (
                <pre className="is-removed">- {edit.originalSnippet}</pre>
              ) : null}
              <pre className="is-added">+ {edit.proposedSnippet}</pre>
            </div>
            <div className="gole-tool-approval-actions">
              <button
                type="button"
                className="gole-tool-deny"
                disabled={submittingEditId !== null}
                onClick={() => onDecideEdit(edit, false)}
              >
                <X size={13} />
                Refuser le bloc
              </button>
              <button
                type="button"
                className="gole-tool-approve"
                disabled={submittingEditId !== null}
                onClick={() => onDecideEdit(edit, true)}
              >
                {submittingEditId === edit.id ? (
                  <LoaderCircle size={13} className="spin" />
                ) : (
                  <Check size={13} />
                )}
                Appliquer le bloc
              </button>
            </div>
          </div>
        ))}
    </>
  )
}
