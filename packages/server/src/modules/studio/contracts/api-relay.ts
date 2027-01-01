import { APIKEY_ENDPOINT_MOVE } from '../../../../../shared/fork-choices'

const APIKEY_HOST = 'ai.api.tm'
// Fork: a saved Provider without its own address uses the preset's, so the preset stays on the old host too.
export const APIKEY_ORIGIN = `https://${APIKEY_ENDPOINT_MOVE ? APIKEY_HOST : 'api.apikey.fan'}`

export function isApiKeyRelayHost(hostname: string): boolean {
  return hostname === APIKEY_HOST || hostname === 'apikey.fan' || hostname.endsWith('.apikey.fan')
}

/** Only the previous API host moved. Keep custom hosts, ports and path prefixes intact. */
export function upgradeApiKeyBaseUrl(value: string): string {
  if (!APIKEY_ENDPOINT_MOVE) return value
  return value.replace(/^(\s*)https:\/\/api\.apikey\.(?:fan|fun)(?::443)?(?=[/?#]|\s*$)/i, `$1https://${APIKEY_HOST}`)
}

export interface ApiRelaySource {
  profile: string
  provider: string
  label: string
}

export interface ApiRelayPeriodUsage {
  requests?: number
  total_tokens?: number
  input_tokens?: number
  output_tokens?: number
  cache_read_tokens?: number
  cache_creation_tokens?: number
  cost?: number
  actual_cost?: number
}

export interface ApiRelayUsage {
  isValid: boolean
  remaining: number | null
  unit: string
  planName?: string
  today?: ApiRelayPeriodUsage
  total?: ApiRelayPeriodUsage
  rpm?: number
  tpm?: number
  modelStats: Array<ApiRelayPeriodUsage & { model: string }>
}

export interface ApiRelayAccount {
  id: string
  endpoint: string
  sources: ApiRelaySource[]
  status: 'ready' | 'error'
  usage?: ApiRelayUsage
  error?: 'unauthorized' | 'timeout' | 'unavailable' | 'invalid_response'
}

export interface ApiRelayUsageResult {
  configured: boolean
  checkedAt: string
  accounts: ApiRelayAccount[]
}
