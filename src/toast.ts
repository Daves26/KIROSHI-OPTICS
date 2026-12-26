import { escHtml } from './views/utils.js'
import type { ToastType, ToastConfig } from './types.js'

const TOAST_DURATION: number = 3000
const TOAST_MAX: number = 3
let toasts: HTMLElement[] = []
let container: HTMLElement | null = null

// Toast types with icons and colors
const TOAST_TYPES: Record<ToastType, ToastConfig> = {
  success: {
    icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path d="M13.5 4.5l-7 7L3 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5"/>
    </svg>`,
    accent: '#aa9bf3',
  },
  info: {
    icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5"/>
      <path d="M8 7v3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      <circle cx="8" cy="5" r="0.75" fill="currentColor"/>
    </svg>`,
    accent: '#aaa6eb',
  },
  warning: {
    icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path d="M8 5.5v3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      <circle cx="8" cy="10.5" r="0.75" fill="currentColor"/>
      <path d="M8 2L1.5 13h13L8 2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
    </svg>`,
    accent: '#FBBF24',
  },
  error: {
    icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
    </svg>`,
    accent: '#ffa1b4',
  },
}

function getContainer(): HTMLElement {
  if (!container?.isConnected) {
    container = document.createElement('div')
    container.className = 'toast-container'
    container.setAttribute('aria-live', 'polite')
    container.setAttribute('aria-label', 'Notifications')
    document.body.appendChild(container)
  }
  return container
}

export function showToast(message: string, type: ToastType = 'info', duration: number = TOAST_DURATION): HTMLElement {
  const toastType = TOAST_TYPES[type] ?? TOAST_TYPES.info
  const container = getContainer()

  // Remove oldest toast if max reached
  if (toasts.length >= TOAST_MAX) {
    const oldest = toasts.shift()
    oldest?.querySelector<HTMLButtonElement>('.toast-close')?.click()
  }

  const toast = document.createElement('div')
  toast.className = 'toast'
  toast.setAttribute('aria-atomic', 'true')
  toast.innerHTML = `
    <span class="toast-icon">${toastType.icon}</span>
    <span class="toast-message">${escHtml(message)}</span>
    <button class="toast-close" aria-label="Dismiss notification">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path d="M1 1l10 10M11 1L1 11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
    </button>
  `

  // Style the accent
  toast.style.setProperty('--toast-accent', toastType.accent)

  container.appendChild(toast)
  toasts.push(toast)

  requestAnimationFrame(() => toast.classList.add('toast-enter'))

  function dismiss(): void {
    clearTimeout(timer)
    toasts = toasts.filter(t => t !== toast)
    toast.classList.remove('toast-enter')
    toast.addEventListener('transitionend', () => toast.remove(), { once: true })
    setTimeout(() => toast.remove(), 260)
  }

  let remaining = duration
  let started = performance.now()
  let timer = setTimeout(dismiss, duration)
  const holds = new Set<string>()
  function hold(reason: string) {
    if (!holds.size) {
      clearTimeout(timer)
      remaining = Math.max(0, remaining - (performance.now() - started))
    }
    holds.add(reason)
  }
  function release(reason: string) {
    if (!holds.delete(reason) || holds.size) return
    started = performance.now()
    timer = setTimeout(dismiss, remaining)
  }
  toast.onpointerenter = () => hold('pointer')
  toast.onpointerleave = () => release('pointer')
  toast.addEventListener('focusin', () => hold('focus'))
  toast.addEventListener('focusout', event => {
    if (!toast.contains(event.relatedTarget as Node | null)) release('focus')
  })
  toast.querySelector('button')!.onclick = dismiss
  return toast
}
