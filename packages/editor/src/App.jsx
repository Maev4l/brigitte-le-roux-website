import { useMemo, useState } from 'react'
import './styles/theme.css'
import './styles/layout.css'
import './styles/conversation.css'
import './styles/sign-in.css'
import './styles/block.css'
import { Header } from './components/Header.jsx'
import { Home } from './components/Home.jsx'
import { SignIn } from './components/SignIn.jsx'
import { Conversation } from './components/Conversation.jsx'
import { Composer } from './components/Composer.jsx'
import { Block } from './components/Block.jsx'
import { DEFAULT_SETTINGS, useEditor } from './useEditor.js'

const nothingYet = (state, progress) => state.messages.length === 0 && !state.panel && !progress && !state.limitReached && !state.busy

export const Shell = ({ state: served, pending, progress, placing, deployment, problem, panelProblem, working, text, onText, onSend, onAttach, onRemove, onResume, onRetry, actions, onSignOut, confirming, settings = DEFAULT_SETTINGS, onSaveSettings, settingsOpen }) => {
  // Kept between renders, so that typing is not taken for new content in the conversation.
  const state = useMemo(
    () => (pending ? { ...served, messages: [...served.messages, { id: 'pending', from: 'user', text: pending, files: [], failed: false }] } : served),
    [served, pending],
  )
  const composer = {
    enter: settings.enter,
    disabled: Boolean(state.busy) || Boolean(progress) || state.limitReached,
    files: state.attachments,
    text, onText, onSend, onAttach, onRemove, onResume, problem,
  }
  const home = nothingYet(state, progress)
  const running = working ?? state.busy?.kind ?? null
  const block = (takesFocus) => (
    <Block
      state={state} working={working} problem={panelProblem} placing={placing} deployment={deployment}
      actions={actions} initialConfirm={confirming} takesFocus={takesFocus}
    />
  )
  return (
    <>
      <Header onSignOut={onSignOut} settings={settings} onSaveSettings={onSaveSettings} initialSettingsOpen={settingsOpen} />
      <main className="page-body">
        <div className={home ? 'talk home' : 'talk'}>
          {home ? (
            <Home />
          ) : (
            <Conversation state={state} progress={progress} working={running} onRetry={onRetry} block={block} />
          )}
          <Composer {...composer} />
        </div>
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
    // Keyed, so that a window left open when the session ended does not come back with the next one.
    return <><Header key="signed-out" /><SignIn auth={auth} notice={editor.notice} onDone={editor.signedIn} /></>
  }
  if (!state) {
    if (!editor.problem) return null
    return (
      <>
        <Header onSignOut={editor.signOut} settings={editor.settings} onSaveSettings={actions.saveSettings} />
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
      settings={editor.settings} onSaveSettings={actions.saveSettings}
    />
  )
}
