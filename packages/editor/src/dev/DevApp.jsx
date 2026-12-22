import { useState } from 'react'
import '../styles/theme.css'
import '../styles/layout.css'
import '../styles/conversation.css'
import '../styles/sign-in.css'
import '../styles/panel.css'
import './dev.css'
import { Shell } from '../App.jsx'
import { Header } from '../components/Header.jsx'
import { SignIn } from '../components/SignIn.jsx'
import { states } from './states/index.js'

const noop = () => {}
const actions = { publish: noop, discard: noop, previewUndo: noop, cancelUndo: noop, undo: noop }

const fakeAuth = { signIn: async () => ({ step: 'code' }), confirm: async () => ({ step: 'done' }), status: async () => 'signed-out', signOut: async () => {} }

export const Frame = ({ screen, notice, initial, ...props }) =>
  screen === 'sign-in' ? (
    <>
      <Header />
      <SignIn key={initial ? JSON.stringify(initial) : 'start'} auth={fakeAuth} onDone={noop} notice={notice} initial={initial} />
    </>
  ) : (
    <Shell {...props} onAttach={noop} onRemove={noop} onResume={noop} onRetry={noop} actions={actions} onSignOut={noop} />
  )

export const DevApp = () => {
  const initial = new URLSearchParams(location.search).get('etat')
  const [id, setId] = useState(states.some((s) => s.id === initial) ? initial : states[0].id)
  const current = states.find((s) => s.id === id)
  const [text, setText] = useState(current.props.text ?? '')
  const choose = (next) => {
    setId(next)
    setText(states.find((s) => s.id === next).props.text ?? '')
    history.replaceState(null, '', `?etat=${next}`)
  }
  return (
    <>
      <div className="dev-bar">
        <b>États de développement :</b>
        {states.map((s) => (
          <button key={s.id} type="button" aria-pressed={s.id === id} onClick={() => choose(s.id)}>{s.label}</button>
        ))}
      </div>
      {/* A fresh frame per state, so that state kept inside components (the open dialog) follows the choice. */}
      <Frame key={id} {...current.props} text={text} onText={setText} onSend={noop} />
    </>
  )
}
