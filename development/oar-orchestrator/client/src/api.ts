/** Remote descriptors for the oarRuntime Host namespace. */
export const JSON_CODEC = {
  mode: 'strict',
  typeSymbol: 'json',
  create: () => ({ parse: (value: unknown) => value }),
}

const DESCRIPTORS = ['status', 'refresh'].map(method => ({
  version: 1,
  id: `dsh-oar-orchestrator/oarRuntime.${method}`,
  service: 'oarRuntime',
  namespace: 'oarRuntime',
  method,
  invocation: { kind: 'direct' },
  parameters: [],
  result: JSON_CODEC,
}))

export const CLIENT_CONTRIBUTION = { package: 'dsh-oar-orchestrator', descriptors: DESCRIPTORS }

interface RemoteResult<T> {
  readonly ok: boolean
  readonly value?: T
  readonly error?: { readonly message?: string; readonly code?: string }
}

export function unwrap<T>(result: RemoteResult<T>): T {
  if (result.ok && result.value !== undefined) return result.value
  const error = new Error(result.error?.message ?? 'oarRuntime request failed') as Error & { code?: string }
  if (result.error?.code !== undefined) error.code = result.error.code
  throw error
}

interface RuntimeNamespace {
  status(): Promise<RemoteResult<{ runtimes: import('./settings.tsx').RuntimeStatus[] }>>
  refresh(): Promise<RemoteResult<{ runtimes: import('./settings.tsx').RuntimeStatus[] }>>
}

export function createRuntimeApi(namespace: RuntimeNamespace): import('./settings.tsx').RuntimeApi {
  return {
    async status() { return unwrap(await namespace.status()) },
    async refresh() { return unwrap(await namespace.refresh()) },
  }
}
