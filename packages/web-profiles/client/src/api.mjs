/** Remote descriptors and the value-level Client API for the `webProfiles` Host service. */

export const JSON_CODEC = {
  mode: 'strict',
  typeSymbol: 'json',
  create: () => ({ parse: value => value }),
}

const PARAM = name => ({ name, wire: name, source: 'json', codec: JSON_CODEC })

const DESCRIPTOR_SOURCES = [
  ['list', []],
  ['suggestPort', []],
  ['localAddresses', []],
  ['create', ['input']],
  ['update', ['input']],
  ['removeProfile', ['name', 'options']],
  ['start', ['name']],
  ['stop', ['name']],
  ['open', ['name']],
  ['accessUrl', ['name']],
  ['logs', ['name']],
  ['command', ['name']],
]

export const DESCRIPTOR_METHODS = DESCRIPTOR_SOURCES.map(([method]) => method)

export const DESCRIPTORS = DESCRIPTOR_SOURCES.map(([method, parameters]) => ({
  version: 1,
  id: `dsh-web-profiles/webProfiles.${method}`,
  service: 'webProfiles',
  namespace: 'webProfiles',
  method,
  invocation: { kind: 'direct' },
  parameters: parameters.map(PARAM),
  result: JSON_CODEC,
}))

export const CLIENT_CONTRIBUTION = { package: 'dsh-web-profiles', descriptors: DESCRIPTORS }

/** Return the Host value, or throw an Error carrying the Host's user-facing message. */
export function unwrap(result) {
  if (result && result.ok === true) return result.value
  const error = new Error(result?.error?.message || '')
  if (result?.error?.code !== undefined) error.code = result.error.code
  throw error
}

export function createApi(webProfiles) {
  async function call(method, ...args) {
    return unwrap(await webProfiles[method](...args))
  }

  return {
    list: () => call('list'),
    suggestPort: () => call('suggestPort'),
    localAddresses: () => call('localAddresses'),
    create: input => call('create', input),
    update: input => call('update', input),
    remove: (name, options = {}) => call('removeProfile', name, options),
    start: name => call('start', name),
    stop: name => call('stop', name),
    open: name => call('open', name),
    accessUrl: name => call('accessUrl', name),
    logs: name => call('logs', name),
    command: name => call('command', name),
  }
}
