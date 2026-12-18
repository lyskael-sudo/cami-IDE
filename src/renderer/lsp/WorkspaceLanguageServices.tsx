import { useEffect } from 'react'
import {
  installLanguageServices,
  resetLanguageDocuments,
  useActiveDocumentSymbols,
  useLanguageDocumentSync
} from './languageServices'

// Rend le composant WorkspaceLanguageServices avec son interface et ses interactions.
export function WorkspaceLanguageServices(): null {
  useLanguageDocumentSync()
  useActiveDocumentSymbols()

  useEffect(() => {
    installLanguageServices()
    return () => {
      resetLanguageDocuments(false)
    }
  }, [])

  return null
}
