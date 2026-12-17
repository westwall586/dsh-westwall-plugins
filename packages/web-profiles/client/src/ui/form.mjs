import { createElement as h, useEffect, useId, useRef, useState } from 'react'
import { errorMessage } from '../format.mjs'
import { CloseIcon } from '../icons.mjs'
import { useDialogFocus } from './focus.mjs'
import { ModalFrame } from './modal-frame.mjs'

const PORT_MIN = 1024
const PORT_MAX = 65535
const DESCRIPTION_MAX = 80

/** Create and edit share one form; edit only locks the name field. */
export function ProfileFormDialog({ mode, profile, api, text, onClose, onSaved, returnTo }) {
  const editing = mode === 'edit'
  const ids = useId()
  const titleId = `${ids}-title`
  const nameId = `${ids}-name`
  const portId = `${ids}-port`
  const descriptionId = `${ids}-description`

  const [name, setName] = useState(editing ? profile.name : '')
  const [port, setPort] = useState(editing ? String(profile.port) : '')
  const [description, setDescription] = useState(editing ? (profile.description || '') : '')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const requestedDefaultPort = useRef(false)

  const dialogRef = useRef(null)
  const nameRef = useRef(null)
  const portRef = useRef(null)
  const descriptionRef = useRef(null)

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

    setError(null)
    setSubmitting(true)
    const input = { name: finalName, port: portNumber, description: finalDescription }
    try {
      if (editing) await api.update(input)
      else await api.create(input)
      onSaved(editing ? 'edit' : 'create')
    } catch (reason) {
      setError(errorMessage(reason) || text('error.unknown'))
      setSubmitting(false)
    }
  }

  const autoPortDisabled = submitting || suggesting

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
