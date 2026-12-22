import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './App'
import { QuickAdd } from './QuickAdd'
import { LockGate } from './LockGate'

createRoot(document.getElementById('root')!).render(<LockGate>{location.hash === '#quick' ? <QuickAdd /> : <App />}</LockGate>)
