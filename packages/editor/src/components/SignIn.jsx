import { useEffect, useRef, useState } from 'react'
import { QrCode } from './QrCode.jsx'
import { messageFor } from '../auth/messages.js'

const fieldFor = (step, code) => {
  if (['not-ready', 'timed-out', 'empty-email'].includes(code)) return 'email'
  if (step === 'credentials') return 'password'
  return 'code'
}

export const SignIn = ({ auth, onDone, notice, initial }) => {
  const [step, setStep] = useState(initial?.step ?? 'credentials')
  const [link, setLink] = useState(initial?.link ?? null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState(initial?.error ?? null)
  const [busy, setBusy] = useState(false)
  const fields = { email: useRef(null), password: useRef(null), code: useRef(null) }
  const [focus, setFocus] = useState(null)
  const focusOn = (field) => setFocus((f) => ({ field, n: (f?.n ?? 0) + 1 }))

  useEffect(() => {
    if (focus) fields[focus.field].current?.focus()
  }, [focus])

  const fail = (from, e) => {
    const failure = e?.code ?? 'unknown'
    setError(failure)
    if (failure === 'timed-out') {
      setStep('credentials')
      setPassword('')
      setCode('')
      focusOn(fieldFor(from, failure))
      return
    }
    const field = fieldFor(from, failure)
    if (field === 'code') setCode('')
    if (from === 'credentials' && failure === 'wrong-credentials') setPassword('')
    focusOn(field)
  }

  // Checked here, so that the message names the empty field instead of a generic failure.
  const empty = (from) => {
    if (from === 'credentials') return !email.trim() ? 'empty-email' : !password ? 'empty-password' : null
    return code.replace(/\s+/g, '') ? null : 'empty-code'
  }

  const run = async (from, call) => {
    if (busy) return
    const missing = empty(from)
    if (missing) return fail(from, { code: missing })
    setBusy(true)
    setError(null)
    try {
      const result = await call()
      if (result.step === 'done') onDone()
      else {
        const linking = result.step === 'link-phone'
        setLink(linking ? { uri: result.uri, secret: result.secret } : null)
        setStep(linking ? 'link-phone' : 'code')
        focusOn('code')
      }
    } catch (e) {
      fail(from, e)
    } finally {
      setBusy(false)
    }
  }

  const message = error ? messageFor(error) : notice
  const alert = message ? <p role="alert" className="problem" id="sign-in-problem">{message}</p> : null
  const invalid = (field) => (error && fieldFor(step, error) === field ? { 'aria-invalid': 'true', 'aria-describedby': 'sign-in-problem' } : {})

  if (step === 'credentials') {
    return (
      <section className="login">
        <p className="step">Étape 1 sur 2</p>
        <h1>Connexion</h1>
        {alert}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            run('credentials', () => auth.signIn(email, password))
          }}
        >
          <label htmlFor="email">Adresse e-mail</label>
          <input id="email" ref={fields.email} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} {...invalid('email')} />
          <label htmlFor="password">Mot de passe</label>
          <input id="password" ref={fields.password} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...invalid('password')} />
          <button type="submit" className="btn dark" disabled={busy}>Continuer</button>
        </form>
      </section>
    )
  }

  const first = step === 'link-phone'
  return (
    <section className="login">
      <p className="step">{first ? 'Étape 2 sur 2, la toute première fois' : 'Étape 2 sur 2'}</p>
      <h1>{first ? 'Reliez votre téléphone' : 'Le code de votre téléphone'}</h1>
      {first ? (
        <>
          <p>Ouvrez l'application d'authentification sur votre téléphone et scannez ce dessin.</p>
          <QrCode value={link?.uri ?? ''} label="QR code à scanner avec l'application d'authentification" />
          <p>Vous ne pouvez pas scanner ? Dans l'application, choisissez d'entrer une clé, puis recopiez celle-ci :</p>
          <p className="key">{link?.secret?.replace(/(.{4})(?=.)/g, '$1 ')}</p>
        </>
      ) : (
        <p>Ouvrez l'application d'authentification sur votre téléphone. Elle affiche un code à 6 chiffres.</p>
      )}
      {alert}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run('code', () => auth.confirm(code.replace(/\s+/g, '')))
        }}
      >
        <label htmlFor="code">{first ? "Code à 6 chiffres affiché par l'application" : 'Code à 6 chiffres'}</label>
        <input id="code" ref={fields.code} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} {...invalid('code')} />
        <button type="submit" className="btn dark" disabled={busy}>Se connecter</button>
      </form>
    </section>
  )
}
