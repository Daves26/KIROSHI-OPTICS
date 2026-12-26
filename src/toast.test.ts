import { afterEach, describe, expect, it, vi } from 'vitest'
import { showToast } from './toast.js'

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

describe('notification accessibility', () => {
  it('announces once and keeps the remaining time while hovered or focused', () => {
    vi.useFakeTimers()
    const toast = showToast('Saved', 'success', 2000)
    const button = toast.querySelector('button')!
    expect(document.querySelectorAll('[aria-live], [role="status"]')).toHaveLength(1)
    vi.advanceTimersByTime(1000)
    toast.onpointerenter?.(new PointerEvent('pointerenter'))
    button.focus()
    vi.advanceTimersByTime(3000)
    toast.onpointerleave?.(new PointerEvent('pointerleave'))
    vi.advanceTimersByTime(3000)
    expect(toast.isConnected).toBe(true)
    button.blur()
    vi.advanceTimersByTime(900)
    expect(toast.isConnected).toBe(true)
    vi.advanceTimersByTime(400)
    expect(toast.isConnected).toBe(false)
  })
})
