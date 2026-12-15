import { showToast } from './toast.js'

export function initErrorHandlers(): void {
  window.addEventListener('error', event => {
    console.error('[Kiroshi]', event.error ?? event.message)
    if (!import.meta.env.DEV && (event.error?.name === 'TypeError' || event.message.includes('Uncaught'))) {
      showToast('An unexpected error occurred. Please try again.', 'error', 6000)
    }
  })

  window.addEventListener('unhandledrejection', event => {
    console.error('[Kiroshi]', event.reason)
    if (!import.meta.env.DEV) showToast('Could not complete the action. Please try again.', 'error', 5000)
  })
}
