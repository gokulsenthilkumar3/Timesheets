import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './App'
import { QuickAdd } from './QuickAdd'

createRoot(document.getElementById('root')!).render(location.hash === '#quick' ? <QuickAdd /> : <App />)
