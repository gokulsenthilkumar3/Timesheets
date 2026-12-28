import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree/wght.css'
import './styles.css'
import { App } from './App'
import { QuickAdd } from './QuickAdd'
import { Switcher } from './Switcher'
import { LockGate } from './LockGate'
import { ToastProvider } from './ui'
import { initTheme } from './theme'

initTheme()
createRoot(document.getElementById('root')!).render(
  <ToastProvider><LockGate>{location.hash === '#quick' ? <QuickAdd /> : location.hash === '#switch' ? <Switcher /> : <App />}</LockGate></ToastProvider>)
