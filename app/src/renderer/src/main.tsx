import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './App'
import { QuickAdd } from './QuickAdd'
import { LockGate } from './LockGate'
import { ToastProvider } from './ui'
import { initTheme } from './theme'

initTheme()
createRoot(document.getElementById('root')!).render(
  <ToastProvider><LockGate>{location.hash === '#quick' ? <QuickAdd /> : <App />}</LockGate></ToastProvider>)
