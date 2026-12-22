import { useState } from 'react'
import './styles/theme.css'
import './styles/layout.css'
import './styles/conversation.css'
import './styles/sign-in.css'
import './styles/panel.css'
import { Header } from './components/Header.jsx'
import { Home } from './components/Home.jsx'
import { SignIn } from './components/SignIn.jsx'
import { Conversation } from './components/Conversation.jsx'
import { Composer } from './components/Composer.jsx'
import { Panel } from './components/Panel.jsx'
import { useEditor } from './useEditor.js'

const nothingYet = (state, progress) => state.messages.length === 0 && !state.panel && !progress && !state.limitReached && !state.busy

export const Shell = ({ state: served, pending, progress, placing, deployment, problem, panelProblem, working, text, onText, onSend, onAttach, onRemove, onResume, onRetry, actions, onSignOut, confirming }) => {
  const state = pending
    ? { ...served, messages: [...served.messages, { id: 'pending', from: 'user', text: pending, files: [], failed: false }] }
    : served
  const composer = {
    disabled: Boolean(state.busy) || Boolean(progress) || state.limitReached,
    files: state.attachments,
    text, onText, onSend, onAttach, onRemove, onResume, problem,
  }
  const split = Boolean(state.panel)
  const home = nothingYet(state, progress)
  return (
    <>
      <Header onSignOut={onSignOut} />
      <main className={split ? 'page-body split' : 'page-body'}>
        <div className={home ? 'talk home' : 'talk'}>
          {home ? <Home /> : <Conversation state={state} progress={progress} onRetry={onRetry} />}
          <Composer {...composer} />
        </div>
        {split && <Panel state={state} working={working} problem={panelProblem} placing={placing} deployment={deployment} actions={actions} initialConfirm={confirming} />}
      </main>
    </>
  )
}

export const App = ({ api, auth }) => {
  const editor = useEditor({ api, auth })
  const [text, setText] = useState('')
  const { session, state, actions } = editor

  if (session === 'checking') return null
  if (session !== 'signed-in') {
    return <><Header /><SignIn auth={auth} notice={editor.notice} onDone={editor.signedIn} /></>
  }
  if (!state) {
    if (!editor.problem) return null
    return (
      <>
        <Header onSignOut={editor.signOut} />
        <main className="page-body">
          <div className="talk load-problem">
            <p className="notice" role="alert">{editor.problem}</p>
            <button type="button" className="btn" onClick={actions.reload}>Réessayer</button>
          </div>
        </main>
      </>
    )
  }

  const send = async () => {
    const sent = text
    setText('')
    // The text goes back into the box when the message did not leave, unless she has started another.
    if (!(await actions.send(sent))) setText((current) => current || sent)
  }

  return (
    <Shell
      state={state} pending={editor.pending} progress={editor.progress} placing={editor.placing}
      deployment={editor.deployment} problem={editor.problem} panelProblem={editor.panelProblem} working={editor.working}
      text={text} onText={setText} onSend={send}
      onAttach={actions.attach} onRemove={actions.removeFile} onResume={actions.resumeFile}
      onRetry={actions.retry}
      actions={actions} onSignOut={editor.signOut}
    />
  )
}
