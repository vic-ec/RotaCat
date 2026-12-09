// Catches the Android install offer, which fires once, early.
import './lib/installPrompt'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { ThemeProvider } from './context/ThemeContext'
import HintLayer from './components/HintLayer'
import './styles/index.css'
import { reloadOnMissingChunk } from './lib/staleDeploy'
import { startAppUpdates } from './lib/appUpdate'

// After a deploy, move an open copy of the old version onto the new one
// at a safe moment (lib/appUpdate), rather than let it show missing images
// or pages (lib/staleDeploy).
reloadOnMissingChunk()
startAppUpdates()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {/* Outside App, and so outside AuthProvider: /login, /signup and
        /pending render before a profile exists and still need a theme. */}
    <ThemeProvider>
      <App />
      {/* Restyles every `title` tooltip in the app — see HintLayer. */}
      <HintLayer />
    </ThemeProvider>
  </React.StrictMode>
)
