import { createElement as h, useEffect, useId, useRef, useState } from 'react'
import { errorMessage } from '../format.mjs'
import { CloseIcon } from '../icons.mjs'
import { useDialogFocus } from './focus.mjs'
import { ModalFrame } from './modal-frame.mjs'

const PORT_MIN = 1024
const PORT_MAX = 65535
const DESCRIPTION_MAX = 80
const LOCAL_HOST = '127.0.0.1'

/** Create and edit share one form; edit only locks the name field. */
export function ProfileFormDialog({ mode, profile, api, sources, text, onClose, onSaved, returnTo }) {
  const editing = mode === 'edit'
  const ids = useId()
  const titleId = `${ids}-title`
  const nameId = `${ids}-name`
  const portId = `${ids}-port`
  const descriptionId = `${ids}-description`
  const accessHintId = `${ids}-access-hint`
  const accessWarningId = `${ids}-access-warning`
  const addressId = `${ids}-address`
  const isolationHintId = `${ids}-isolation-hint`
  const dshHomeId = `${ids}-dsh-home`
  const definitionFromId = `${ids}-definition-from`
  const initialHost = editing && typeof profile.host === 'string' && profile.host !== '' ? profile.host : LOCAL_HOST
  const initialIsolated = editing && profile.dshHome !== null && profile.dshHome !== undefined

  const [name, setName] = useState(editing ? profile.name : '')
  const [port, setPort] = useState(editing ? String(profile.port) : '')
  const [description, setDescription] = useState(editing ? (profile.description || '') : '')
  const [hostScope, setHostScope] = useState(initialHost === LOCAL_HOST ? 'local' : 'lan')
  const [lanHost, setLanHost] = useState(initialHost === LOCAL_HOST ? '' : initialHost)
  const [addresses, setAddresses] = useState(null)
  const [addressesError, setAddressesError] = useState(null)
  const [addressesAttempt, setAddressesAttempt] = useState(0)
  const [isolated, setIsolated] = useState(initialIsolated)
  const [dshHome, setDshHome] = useState(editing && profile.dshHome ? profile.dshHome.displayPath : '')
  const [definitionFrom, setDefinitionFrom] = useState(
    editing ? (profile.dshHome ? (profile.dshHome.definitionFrom ?? '') : profile.name) : '',
  )
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const requestedDefaultPort = useRef(false)

  const dialogRef = useRef(null)
  const nameRef = useRef(null)
  const portRef = useRef(null)
  const descriptionRef = useRef(null)
  const addressRef = useRef(null)
  const dshHomeRef = useRef(null)

  function requestClose() {
    if (!submitting) onClose()
  }

  useDialogFocus({
    containerRef: dialogRef,
    initialFocusRef: editing ? portRef : nameRef,
    returnTo,
    onEscape: requestClose,
  })

  function applySuggestedPort(value, overwrite) {
    const next = String(value ?? '').trim()
    if (!/^\d+$/.test(next)) return
    if (overwrite) setPort(next)
    else setPort(current => (current === '' ? next : current))
  }

  useEffect(() => {
    if (editing || requestedDefaultPort.current) return
    requestedDefaultPort.current = true
    api.suggestPort()
      .then(value => applySuggestedPort(value, false))
      .catch((reason) => {
        setError(errorMessage(reason) || text('error.unknown'))
      })
  }, [api, editing, text])

  useEffect(() => {
    let alive = true
    setAddressesError(null)
    api.localAddresses()
      .then((result) => {
        if (!alive) return
        const entries = Array.isArray(result?.addresses) ? result.addresses : []
        setAddresses(entries.filter(entry => entry
          && typeof entry.address === 'string'
          && typeof entry.interface === 'string'))
      })
      .catch((reason) => {
        if (!alive) return
        setAddresses([])
        setAddressesError(errorMessage(reason) || text('error.unknown'))
      })
    return () => { alive = false }
  }, [api, text, addressesAttempt])

  async function handleSuggest() {
    if (suggesting || submitting) return
    setSuggesting(true)
    setError(null)
    try {
      const value = await api.suggestPort()
      applySuggestedPort(value, true)
    } catch (reason) {
      setError(errorMessage(reason) || text('error.unknown'))
    } finally {
      setSuggesting(false)
    }
  }

  function changeIsolation(next) {
    if (next === isolated) return
    setIsolated(next)
    setError(null)
    if (next && dshHome.trim() === '') {
      const profileName = editing ? profile.name : name.trim()
      if (profileName !== '') setDshHome(`~/.dsh-web-profiles/${profileName}`)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return

    const finalName = editing ? profile.name : name.trim()
    if (!finalName) {
      setError(text('validation.nameRequired'))
      nameRef.current?.focus()
      return
    }
    const portText = port.trim()
    const portNumber = Number(portText)
    if (!/^\d+$/.test(portText) || !Number.isInteger(portNumber)
      || portNumber < PORT_MIN || portNumber > PORT_MAX) {
      setError(text('validation.port'))
      portRef.current?.focus()
      return
    }
    const finalDescription = description.trim()
    if (finalDescription.length > DESCRIPTION_MAX) {
      setError(text('validation.description'))
      descriptionRef.current?.focus()
      return
    }
    let finalHost = LOCAL_HOST
    if (hostScope === 'lan') {
      finalHost = lanHost.trim()
      if (finalHost === '') {
        setError(text('validation.hostRequired'))
        addressRef.current?.focus()
        return
      }
      if (addresses !== null && addresses.length > 0
        && !addresses.some(entry => entry.address === finalHost)) {
        setError(text('validation.hostUnavailable'))
        addressRef.current?.focus()
        return
      }
    }

    setError(null)
    setSubmitting(true)
    const input = {
      name: finalName,
      port: portNumber,
      description: finalDescription,
      host: finalHost,
      dshHome: isolated
        ? {
          mode: 'isolated',
          path: dshHome.trim(),
          ...(definitionFrom === '' ? {} : { definitionFrom }),
        }
        : { mode: 'shared' },
    }
    try {
      if (editing) await api.update(input)
      else await api.create(input)
      onSaved(editing ? 'edit' : 'create')
    } catch (reason) {
      setError(errorMessage(reason) || text('error.unknown'))
      setSubmitting(false)
    }
  }

  const lanDisabled = submitting || (hostScope !== 'lan' && (addresses === null || addresses.length === 0))
  const currentHostListed = addresses !== null && addresses.some(entry => entry.address === lanHost)
  const showUnavailableHost = hostScope === 'lan' && lanHost !== '' && addresses !== null && !currentHostListed
  let accessHint
  if (hostScope === 'local') accessHint = text('form.access.localHint')
  else if (addresses === null) accessHint = text('form.access.loading')
  else if (addresses.length === 0) accessHint = text('form.access.noAddresses')
  else accessHint = text('form.access.lanHint')
  const accessDescribedBy = hostScope === 'lan' ? `${accessHintId} ${accessWarningId}` : accessHintId

  function retryAddresses() {
    setAddresses(null)
    setAddressesError(null)
    setAddressesAttempt(attempt => attempt + 1)
  }

  const autoPortDisabled = submitting || suggesting
  const sourceNames = (Array.isArray(sources) ? sources : [])
    .map(item => item?.name)
    .filter(item => typeof item === 'string' && item !== '')

  return h(ModalFrame, {
    containerRef: dialogRef,
    className: 'wp-dialog--form',
    labelledBy: titleId,
    onScrim: requestClose,
  },
  h('div', { className: 'wp-dialog-head' },
    h('h2', { id: titleId, className: 'wp-dialog-title' },
      text(editing ? 'form.edit.title' : 'form.create.title')),
    h('button', {
      type: 'button',
      className: 'wp-close-btn wp-control',
      'aria-label': text('common.close'),
      title: text('common.close'),
      onClick: requestClose,
      disabled: submitting,
    }, h(CloseIcon))),
  h('form', {
    className: 'wp-form',
    noValidate: true,
    onSubmit: handleSubmit,
    'aria-busy': submitting ? 'true' : undefined,
  },
  h('div', { className: 'wp-field' },
    h('label', { htmlFor: nameId }, text('form.field.name')),
    h('input', {
      ref: nameRef,
      id: nameId,
      className: 'wp-input wp-control',
      type: 'text',
      value: name,
      readOnly: editing || submitting,
      required: true,
      autoComplete: 'off',
      spellCheck: false,
      title: editing ? text('form.nameReadonly') : undefined,
      onChange: (event) => {
        setName(event.target.value)
        setError(null)
      },
    })),
  h('div', { className: 'wp-field' },
    h('label', { htmlFor: portId }, text('form.field.port')),
    h('div', { className: 'wp-port-row' },
      h('input', {
        ref: portRef,
        id: portId,
        className: 'wp-input wp-control',
        type: 'text',
        inputMode: 'numeric',
        value: port,
        readOnly: submitting,
        required: true,
        autoComplete: 'off',
        onChange: (event) => {
          setPort(event.target.value)
          setError(null)
        },
      }),
      h('button', {
        type: 'button',
        className: 'wp-btn wp-btn--secondary wp-control',
        onClick: () => { void handleSuggest() },
        disabled: autoPortDisabled,
        'aria-busy': suggesting ? 'true' : undefined,
      }, text('form.autoPort')))),
  h('fieldset', {
    className: 'wp-field wp-access-fieldset',
    'aria-describedby': accessDescribedBy,
  },
  h('legend', null, text('form.field.access')),
  h('div', { className: 'wp-access-options' },
    h('label', { className: 'wp-radio' },
      h('input', {
        type: 'radio',
        name: `${ids}-access`,
        value: 'local',
        'aria-label': text('form.access.local'),
        checked: hostScope === 'local',
        disabled: submitting,
        onChange: () => {
          setHostScope('local')
          setError(null)
        },
      }),
      h('span', null, text('form.access.local'))),
    h('label', { className: `wp-radio${lanDisabled ? ' wp-radio--disabled' : ''}` },
      h('input', {
        type: 'radio',
        name: `${ids}-access`,
        value: 'lan',
        'aria-label': text('form.access.lan'),
        checked: hostScope === 'lan',
        disabled: lanDisabled,
        onChange: () => {
          setHostScope('lan')
          setError(null)
        },
      }),
      h('span', null, text('form.access.lan')))),
  h('p', { id: accessHintId, className: 'wp-field-hint' }, accessHint),
  hostScope === 'lan' ? h('select', {
    ref: addressRef,
    id: addressId,
    className: 'wp-input wp-control',
    value: lanHost,
    'aria-label': text('form.access.address'),
    onChange: (event) => {
      setLanHost(event.target.value)
      setError(null)
    },
  },
  h('option', { value: '' }, text('form.access.placeholder')),
  showUnavailableHost ? h('option', { value: lanHost },
    `${lanHost} · ${text('form.access.unavailable')}`) : null,
  (addresses ?? []).map(entry => h('option', {
    key: `${entry.interface}:${entry.address}`,
    value: entry.address,
  }, `${entry.address} · ${entry.interface}`))) : null,
  showUnavailableHost ? h('p', { className: 'wp-field-hint wp-field-hint--warn' },
    text('form.access.unavailableHint')) : null,
  addressesError !== null ? h('div', {
    className: 'wp-field-hint wp-field-hint--warn',
    role: 'alert',
  },
  h('span', null, `${text('form.access.loadFailed')} ${addressesError}`),
  h('button', {
    type: 'button',
    className: 'wp-link-btn wp-control',
    onClick: retryAddresses,
  }, text('retry'))) : null,
  hostScope === 'lan' ? h('p', {
    id: accessWarningId,
    className: 'wp-access-warning',
  }, text('form.access.warning')) : null),
  h('fieldset', {
    className: 'wp-field wp-access-fieldset',
    'aria-describedby': isolationHintId,
  },
  h('legend', null, text('form.field.isolation')),
  h('div', { className: 'wp-access-options' },
    h('label', { className: 'wp-radio' },
      h('input', {
        type: 'radio',
        name: `${ids}-isolation`,
        value: 'shared',
        'aria-label': text('form.isolation.shared'),
        checked: !isolated,
        disabled: submitting,
        onChange: () => changeIsolation(false),
      }),
      h('span', null, text('form.isolation.shared'))),
    h('label', { className: 'wp-radio' },
      h('input', {
        type: 'radio',
        name: `${ids}-isolation`,
        value: 'isolated',
        'aria-label': text('form.isolation.isolated'),
        checked: isolated,
        disabled: submitting,
        onChange: () => changeIsolation(true),
      }),
      h('span', null, text('form.isolation.isolated')))),
  h('p', { id: isolationHintId, className: 'wp-field-hint' },
    text(isolated ? 'form.isolation.isolatedHint' : 'form.isolation.sharedHint')),
  isolated ? h('div', { className: 'wp-isolation-body' },
    h('div', { className: 'wp-field wp-field--nested' },
      h('label', { htmlFor: dshHomeId }, text('form.field.dshHome')),
      h('input', {
        ref: dshHomeRef,
        id: dshHomeId,
        className: 'wp-input wp-control wp-input--mono',
        type: 'text',
        value: dshHome,
        placeholder: text('form.isolation.dshHomePlaceholder'),
        readOnly: submitting,
        autoComplete: 'off',
        spellCheck: false,
        onChange: (event) => {
          setDshHome(event.target.value)
          setError(null)
        },
      }),
      h('p', { className: 'wp-field-hint' }, text('form.isolation.dshHomeHint'))),
    h('div', { className: 'wp-field wp-field--nested' },
      h('label', { htmlFor: definitionFromId }, text('form.field.definitionFrom')),
      h('select', {
        id: definitionFromId,
        className: 'wp-input wp-control',
        value: definitionFrom,
        disabled: submitting,
        onChange: (event) => {
          setDefinitionFrom(event.target.value)
          setError(null)
        },
      },
      h('option', { value: '' }, text('form.isolation.definitionTemplate')),
      definitionFrom !== '' && !sourceNames.includes(definitionFrom)
        ? h('option', { value: definitionFrom },
          `${definitionFrom} · ${text('form.isolation.definitionMissing')}`)
        : null,
      sourceNames.map(item => h('option', { key: item, value: item }, item))),
      h('p', { className: 'wp-field-hint' }, text('form.isolation.definitionHint')),
      h('p', { className: 'wp-field-hint' }, text('form.isolation.existingHint'))),
    editing ? h('p', { className: 'wp-field-hint wp-field-hint--warn' }, text('form.isolation.switchHint')) : null,
  ) : null),
  h('div', { className: 'wp-field' },
    h('label', { htmlFor: descriptionId }, text('form.field.description')),
    h('input', {
      ref: descriptionRef,
      id: descriptionId,
      className: 'wp-input wp-control',
      type: 'text',
      value: description,
      maxLength: DESCRIPTION_MAX,
      readOnly: submitting,
      autoComplete: 'off',
      onChange: (event) => {
        setDescription(event.target.value)
        setError(null)
      },
    })),
  error ? h('p', { className: 'wp-form-error', role: 'alert' }, error) : null,
  h('div', { className: 'wp-dialog-foot' },
    h('div', { className: 'wp-dialog-actions' },
      h('button', {
        type: 'button',
        className: 'wp-btn wp-btn--secondary wp-control',
        onClick: requestClose,
        disabled: submitting,
      }, text('common.cancel')),
      h('button', {
        type: 'submit',
        className: 'wp-btn wp-btn--primary wp-control',
        disabled: submitting,
      }, text(editing ? 'form.edit.submit' : 'form.create.submit'))))))
}
