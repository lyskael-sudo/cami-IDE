import type { WorkspaceTrustDecision } from './workspaceTrust'

export type WorkspaceTrustStatus = WorkspaceTrustDecision | 'untrusted'

export class WorkspaceAccessGate {
  /** Initialise une instance et ses dépendances. */
  constructor(
    private readonly getRoot: () => string | null,
    private readonly getTrustStatus: () => WorkspaceTrustStatus
  ) {}

  /** Implémente l’opération « require Workspace ». */
  requireWorkspace(): string {
    const root = this.getRoot()
    if (!root) {
      throw new Error('Aucun dossier de travail n’est ouvert.')
    }
    return root
  }

  /** Implémente l’opération « require Trusted Workspace ». */
  requireTrustedWorkspace(): string {
    const root = this.requireWorkspace()
    if (this.getTrustStatus() !== 'trusted') {
      throw new Error(
        this.getTrustStatus() === 'restricted'
          ? 'Ce workspace est en mode restreint. Faites-lui confiance pour activer les tâches, les serveurs de langage, le débogueur, le terminal et Gole.'
          : 'Ce workspace n’est pas approuvé. Choisissez « Faire confiance » ou « Mode restreint » avant de continuer.'
      )
    }
    return root
  }

  /** Implémente l’opération « require Writable Workspace ». */
  requireWritableWorkspace(): string {
    const root = this.requireWorkspace()
    if (this.getTrustStatus() !== 'trusted') {
      throw new Error('Le workspace est en lecture seule tant qu’il n’est pas approuvé.')
    }
    return root
  }

  /** Exécute Trusted. */
  runTrusted<T>(action: (root: string) => T): T {
    return action(this.requireTrustedWorkspace())
  }
}
