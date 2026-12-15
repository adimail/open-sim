import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/archivo/standard.css'
import '@fontsource/instrument-serif/400.css'
import '@fontsource/instrument-serif/400-italic.css'
import '@fontsource/space-mono/400.css'
import '@fontsource/space-mono/700.css'
import '@fontsource-variable/big-shoulders-stencil-display/wght'
import './styles/global.css'
import './styles/components.css'
import { installNoise } from './lib/noise'
import { App } from './App'

installNoise()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
