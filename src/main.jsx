import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/inter'
import '@fontsource-variable/fraunces/opsz.css'
import '@fontsource-variable/plus-jakarta-sans'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)

// Remove the branded boot loader once React has mounted.
requestAnimationFrame(() => {
  const boot = document.getElementById('shm-boot')
  if (boot) {
    boot.style.transition = 'opacity 250ms ease'
    boot.style.opacity = '0'
    setTimeout(() => boot.remove(), 300)
  }
})