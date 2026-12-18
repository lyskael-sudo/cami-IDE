import '@xterm/xterm/css/xterm.css'
import './index.css'
import './design.css'
import {
  Component,
  StrictMode,
  type ErrorInfo,
  type ReactNode
} from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import type { ElectronAPI } from '../preload'

function installBrowserElectronFallback(): void {
  if (typeof window.electronAPI !== 'undefined') return

  const emptyAsyncApi = new Proxy({}, {
    get(_target, property: string) {
      if (property === 'then') return undefined
      if (property.startsWith('on') || property === 'subscribe') {
        return () => () => undefined
      }
      return () => Promise.resolve(
        property === 'getPreferences'
          ? {
              browser: 'cami-browser',
              ai: 'openai-compatible',
              openaiCompatible: {
                baseUrl: 'http://localhost:11434/v1',
                apiKey: '',
                model: 'llama3.2'
              }
            }
          : property === 'listInstalled' ||
            property === 'listInstalledOpenVsx' ||
            property === 'searchOpenVsx' ||
            property === 'statuses'
          ? []
          : property === 'statuses'
            ? []
            : property === 'isMaximized'
              ? false
              : null
      )
    }
  })

  const fallback = new Proxy(emptyAsyncApi, {
    get(target, property: string) {
      if (property === 'platform') return 'linux'
      if (property === 'previewInstance') return false
      if (property in target) return Reflect.get(target, property)
      return emptyAsyncApi
    }
  })

  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: fallback as ElectronAPI
  })
}

installBrowserElectronFallback()

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {
    hasError: false
  }

// Retourne ou charge les données nécessaires à derived state from error.
  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

// Implémente la logique de component did catch.
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Cami] Erreur de rendu :', error, info.componentStack)
  }

// Implémente la logique de render.
  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="fatal-error">
          <span className="fatal-error-mark" aria-hidden="true">
            C
          </span>
          <h1>L’interface a rencontré une erreur.</h1>
          <p>
            Vos fichiers restent sur le disque. Rechargez l’interface pour reprendre votre
            session.
          </p>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              window.location.reload()
            }}
          >
            Recharger Cami
          </button>
        </main>
      )
    }

    return this.props.children
  }
}

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('L’élément racine de Cami est introuvable.')
}

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
)
