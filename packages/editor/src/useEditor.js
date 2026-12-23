import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { upload as defaultUpload } from './api/upload.js'

export const SESSION_ENDED = 'Votre session est terminée. Reconnectez-vous pour continuer.'
const BUSY = 'Le site est déjà en cours de modification dans une autre fenêtre. Attendez un instant, puis actualisez la page.'
const OFFLINE = 'La connexion à Internet semble coupée. Vérifiez-la et réessayez.'
const GENERAL = 'Une erreur est survenue. Réessayez dans un instant.'
export const NOT_SAVED = "Votre choix n'a pas pu être enregistré. Réessayez dans un instant."
export const DEFAULT_SETTINGS = { enter: 'newline' }
const STATE_HOLDS = ['stale', 'limit', 'model', 'publish', 'too-long']
const messageFor = (error) => {
  if (error?.code === 'network') return OFFLINE
  if (error?.code === 'busy') return BUSY
  if (error?.code === 'refused' && error.reason) return error.reason
  return GENERAL
}
const FOLLOW_MS = 3000
const DEPLOYMENT_MS = 10_000
const FINAL = ['updated', 'failed']
const userMessages = (state) => (state?.messages ?? []).filter((m) => m.from === 'user').length

export const useEditor = ({ api, auth, upload = defaultUpload }) => {
  const [session, setSession] = useState('checking')
  const [notice, setNotice] = useState(null)
  const [served, setServed] = useState(null)
  const [progress, setProgress] = useState(null)
  const [placing, setPlacing] = useState(null)
  const [pending, setPending] = useState(null)
  const [problem, setProblem] = useState(null)
  // What went wrong with a publication, an undo or a discard is shown with the changes, where the user clicked.
  const [panelProblem, setPanelProblem] = useState(null)
  const [runningKind, setRunningKind] = useState(null)
  const [deployment, setDeployment] = useState(null)
  const [uploads, setUploads] = useState([])
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  // Changes when a session ends: an answer about the settings of one account must never reach the next.
  const account = useRef(0)
  // Set by a save: the reading started with the session would bring back the former value.
  const chosen = useRef(false)
  const running = useRef(false)
  const attempt = useRef(null)
  const controller = useRef(null)
  const sending = useRef(new Map())
  const counter = useRef(0)
  // How many of her messages the state held when the pending one was sent: one more means it is stored.
  const askedBefore = useRef(0)
  // Set by a sign-out she chose: session errors that arrive after it are not "session ended".
  const signingOut = useRef(false)

  useEffect(() => {
    auth.status().then(setSession, () => setSession('signed-out'))
  }, [auth])

  const show = useCallback((next) => {
    setServed(next)
    setProblem(null)
    setPanelProblem(null)
  }, [])

  const expire = useCallback(() => {
    if (signingOut.current) return
    setNotice(SESSION_ENDED)
    setProblem(null)
    setPanelProblem(null)
    setSession('signed-out')
    setProgress(null)
    setPlacing(null)
    setPending(null)
  }, [])

  // A failed call ends the session, or says what happened; it returns whether the session is still there.
  const guardedWith = useCallback(
    (say) => (error) => {
      if (error?.code === 'session') {
        expire()
        return false
      }
      say(messageFor(error))
      return true
    },
    [expire],
  )
  const guarded = useMemo(() => guardedWith(setProblem), [guardedWith])
  const panelGuarded = useMemo(() => guardedWith(setPanelProblem), [guardedWith])
  // Resolves to whether the call succeeded, so that the block of changes knows where to put the focus.
  const panelCall = (call) => call().then((next) => { show(next); return true }, (error) => { panelGuarded(error); return false })

  const load = useCallback(() => api.state({ open: true }).then(show, guarded), [api, show, guarded])
  useEffect(() => {
    if (session === 'signed-in') load()
  }, [session, load])

  useEffect(() => {
    if (session !== 'signed-in') return
    const mine = account.current
    chosen.current = false
    // Settings that cannot be read are not worth a message: the page works with the default.
    api.settings().then((next) => {
      if (mine === account.current && !chosen.current) setSettings(next)
    }, () => {})
    return () => {
      account.current += 1
      setSettings(DEFAULT_SETTINGS)
    }
  }, [api, session])

  // Resolves to null once saved, otherwise to the sentence to show next to the choice.
  const saveSettings = async (next) => {
    const mine = account.current
    try {
      const saved = await api.saveSettings(next)
      if (mine === account.current) {
        chosen.current = true
        setSettings(saved)
      }
      return null
    } catch (error) {
      if (mine !== account.current) return null
      if (error?.code === 'session') {
        expire()
        return null
      }
      return error?.code === 'network' ? OFFLINE : NOT_SAVED
    }
  }

  const busy = Boolean(served?.busy)
  // The work goes on in the function when the stream is cut or the page was closed: the answer is fetched.
  useEffect(() => {
    if (session !== 'signed-in' || !busy || progress) return
    const timer = setInterval(() => {
      api.state().then((next) => {
        show(next)
        // A message that the function is still answering stays in the conversation until the state holds it.
        setPending((text) => (next.busy && userMessages(next) <= askedBefore.current ? text : null))
      }, guarded)
    }, FOLLOW_MS)
    return () => clearInterval(timer)
  }, [api, session, busy, progress, guarded, show])

  const publication = served?.panel?.kind === 'published' ? (served.panel.publication?.id ?? 'published') : null
  useEffect(() => {
    setDeployment(null)
    if (session !== 'signed-in' || !publication) return
    let stopped = false
    const check = () => {
      api.deployment().then(({ status }) => {
        if (stopped) return
        setDeployment(status)
        if (FINAL.includes(status)) clearInterval(timer)
      }, (error) => {
        if (!stopped && error?.code === 'session') expire()
      })
    }
    const timer = setInterval(check, DEPLOYMENT_MS)
    check()
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [api, session, publication, expire])

  const onEvent = useCallback((event) => {
    if (event.type === 'progress') setProgress(event.data.label)
    else if (event.type === 'placing') setPlacing(event.data)
    else if (event.type === 'state') {
      show(event.data)
      setPending(null)
      setProgress(null)
      setPlacing(null)
    }
  }, [show])

  const run = async (start, kind) => {
    if (running.current) return false
    running.current = true
    const mine = new AbortController()
    controller.current = mine
    const say = kind === 'publish' ? setPanelProblem : setProblem
    say(null)
    setRunningKind(kind)
    setProgress('Je me mets au travail…')
    try {
      await start({ signal: mine.signal })
      return true
    } catch (error) {
      if (mine.signal.aborted) return false
      if (error?.code === 'session') {
        expire()
        return false
      }
      if (error?.code === 'cut') {
        // The message did reach the function: the work goes on, and the polling above brings the result.
        setServed((s) => ({ ...s, busy: s.busy ?? { kind, label: '' } }))
        return true
      }
      if (error?.streamed && kind === 'answer') {
        // The message is stored and marked failed: the conversation shows it with its retry button.
        // Until then the pending one stays: a request that left and came back would look like a new one,
        // and the conversation would jump to its end.
        const settle = (then) => (result) => {
          then(result)
          // After a sign-out, what is pending belongs to the next session.
          if (!mine.signal.aborted) setPending(null)
        }
        await api.state().then(settle(show), settle(guarded))
        return true
      }
      setPending(null)
      if (STATE_HOLDS.includes(error?.code)) await api.state().then(show, kind === 'publish' ? panelGuarded : guarded)
      else say(messageFor(error))
      return false
    } finally {
      if (controller.current === mine) {
        controller.current = null
        running.current = false
      }
      if (!mine.signal.aborted) {
        setRunningKind(null)
        setProgress(null)
        setPlacing(null)
      }
    }
  }

  const send = (text) => {
    if (running.current) return Promise.resolve(false)
    const fileIds = (served?.attachments ?? []).map((f) => f.id)
    const same = attempt.current && attempt.current.text === text && attempt.current.fileIds.join() === fileIds.join()
    const body = same ? attempt.current : { clientId: crypto.randomUUID(), text, fileIds }
    attempt.current = body
    askedBefore.current = userMessages(served)
    setPending(text)
    return run((options) => api.sendMessage(body, onEvent, options), 'answer').then((ok) => {
      if (ok) attempt.current = null
      return ok
    })
  }

  const patchUpload = (id, patch) => setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...patch } : u)))
  const dropUpload = (id) => {
    sending.current.delete(id)
    setUploads((list) => list.filter((u) => u.id !== id))
  }

  const startUpload = async (id, resume = null) => {
    const job = sending.current.get(id)
    const controller = new AbortController()
    job.controller = controller
    patchUpload(id, { status: 'uploading', problem: undefined })
    try {
      const next = await upload({
        api,
        file: job.file,
        resume,
        signal: controller.signal,
        onStarted: (serverId) => {
          job.serverId = serverId
          patchUpload(id, { serverId })
          // Removed before the function had answered: the file is on its side now.
          if (job.removed) api.deleteFile(serverId).then(show, () => {})
        },
        onProgress: (percent) => patchUpload(id, { percent }),
      })
      if (controller.signal.aborted) return
      if (next) show(next)
      dropUpload(id)
    } catch (error) {
      if (error?.code === 'aborted' || controller.signal.aborted) return
      job.resume = error?.resume ?? job.resume
      job.serverId = error?.id ?? job.serverId
      if (error?.code === 'session') {
        patchUpload(id, { problem: { kind: 'cut' } })
        return expire()
      }
      patchUpload(id, {
        problem:
          error?.code === 'refused' ? { kind: 'refused', reason: error.reason }
          : error?.code === 'expired' ? { kind: 'stopped' }
          : { kind: 'cut' },
      })
    }
  }

  const attach = (files) =>
    Promise.all(
      files.map((file) => {
        counter.current += 1
        const id = `local-${counter.current}`
        sending.current.set(id, { file })
        setUploads((list) => [...list, { id, name: file.name, type: file.type, size: file.size, status: 'uploading', percent: 0 }])
        return startUpload(id)
      }),
    )

  const removeFile = async (id) => {
    const job = sending.current.get(id)
    if (!job) return api.deleteFile(id).then(show, guarded)
    job.removed = true
    job.controller?.abort()
    dropUpload(id)
    const serverId = job.serverId ?? job.resume?.id
    if (serverId) await api.deleteFile(serverId).then(show, () => {})
  }

  const resumeFile = (id) => {
    const job = sending.current.get(id)
    if (job) return startUpload(id, job.resume ?? null)
  }

  const actions = {
    send,
    retry: () => run((options) => api.retry(onEvent, options), 'answer'),
    publish: (version) => run((options) => api.publish({ version }, onEvent, options), 'publish'),
    undo: (version) => run((options) => api.undo({ version }, onEvent, options), 'publish'),
    discard: () => panelCall(() => api.discard()),
    previewUndo: () => panelCall(() => api.previewUndo()),
    cancelUndo: () => panelCall(() => api.cancelUndo()),
    reload: load,
    attach,
    removeFile,
    resumeFile,
    saveSettings,
  }

  const state = useMemo(() => {
    if (!served) return null
    const mine = new Set(uploads.map((u) => u.serverId).filter(Boolean))
    // The function lists a file that is being sent too: the local card wins, and one nobody sends is stopped.
    const known = served.attachments
      .filter((a) => !mine.has(a.id))
      .map((a) => (a.status === 'uploading' ? { ...a, problem: { kind: 'stopped' } } : a))
    return { ...served, attachments: [...known, ...uploads] }
  }, [served, uploads])

  return {
    session,
    notice,
    state,
    settings,
    progress,
    placing,
    deployment,
    pending,
    problem,
    panelProblem,
    // The work under way, from this window or followed after a cut stream: 'answer', 'publish' or null.
    working: runningKind ?? served?.busy?.kind ?? null,
    actions,
    signedIn: () => {
      signingOut.current = false
      setNotice(null)
      setProblem(null)
      setPanelProblem(null)
      setSession('signed-in')
    },
    signOut: async () => {
      signingOut.current = true
      for (const job of sending.current.values()) {
        job.removed = true
        job.controller?.abort()
      }
      sending.current.clear()
      setUploads([])
      attempt.current = null
      controller.current?.abort()
      controller.current = null
      running.current = false
      setPending(null)
      setProgress(null)
      setPlacing(null)
      setRunningKind(null)
      await auth.signOut()
      setNotice(null)
      setSession('signed-out')
    },
  }
}
