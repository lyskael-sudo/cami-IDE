import { formatGoleError, type GoleApiTestResult } from '../goleTypes'

/** Teste une API compatible OpenAI (OpenRouter, OpenAI, Ollama, llama.cpp). */
export async function testOpenAiCompatibleApi(
  baseUrl: string,
  apiKey: string,
  model: string
): Promise<GoleApiTestResult> {
  const started = Date.now()
  let parsedUrl: URL
  try {
    parsedUrl = new URL(baseUrl.trim())
  } catch {
    return {
      ok: false,
      status: null,
      latencyMs: 0,
      message: 'URL de base invalide (ex. https://openrouter.ai/api/v1 ou http://localhost:11434/v1).'
    }
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return {
      ok: false,
      status: null,
      latencyMs: 0,
      message: 'Le protocole doit être http:// ou https://.'
    }
  }

  const normalizedRoot = baseUrl.trim().replace(/\/+$/, '')
  const endpoint = `${normalizedRoot}/models`
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`
  }

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10_000)
    })
    const latencyMs = Date.now() - started

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      const reason = formatGoleError(`HTTP ${response.status}: ${body.slice(0, 240)}`)
      return { ok: false, status: response.status, latencyMs, message: reason }
    }

    let modelFound: boolean | undefined
    try {
      const json = (await response.json()) as { data?: Array<{ id?: string }> }
      if (Array.isArray(json.data) && model.trim()) {
        modelFound = json.data.some((entry) => entry.id === model.trim())
      }
    } catch {
      // Some compatible endpoints return non-standard /models payloads.
    }

    return {
      ok: true,
      status: response.status,
      latencyMs,
      modelFound,
      message:
        modelFound === false
          ? `Connexion réussie (${latencyMs} ms), mais le modèle « ${model.trim()} » n’apparaît pas dans /models.`
          : `Connexion réussie (${latencyMs} ms).`
    }
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      status: null,
      latencyMs: Date.now() - started,
      message: formatGoleError(raw)
    }
  }
}
