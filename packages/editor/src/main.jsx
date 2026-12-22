import { createRoot } from 'react-dom/client'
import { App } from './App.jsx'
import { makeCognitoAuth } from './auth/cognito.js'
import { makeApi } from './api/client.js'

const root = createRoot(document.getElementById('root'))

if (import.meta.env.DEV && new URLSearchParams(location.search).has('etat')) {
  // Dev-only branch: the bundler drops it, and the states with it, from the build.
  import('./dev/DevApp.jsx').then(({ DevApp }) => root.render(<DevApp />))
} else {
  const auth = makeCognitoAuth({
    userPoolId: import.meta.env.VITE_USER_POOL_ID,
    clientId: import.meta.env.VITE_USER_POOL_CLIENT_ID,
    // Closing the tab ends the session.
    storage: sessionStorage,
  })
  root.render(<App api={makeApi({ auth, fetch: (...args) => fetch(...args) })} auth={auth} />)
}
