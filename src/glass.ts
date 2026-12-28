// Pointer lighting is decorative. Keep it off for reduced motion and coarse pointers.
export function setupGlass(): void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const hover = window.matchMedia('(hover: hover) and (pointer: fine)')
  if (reduced.matches || !hover.matches) return

  let press: { target: HTMLElement; box: DOMRect; x: number; y: number } | null = null

  function reflect(event: PointerEvent): void {
    if (reduced.matches || !hover.matches || !event.isPrimary || !(event.target instanceof Element)) return
    const target = press?.target ?? event.target.closest<HTMLElement>('.glass:not(:disabled)')
    if (!target) return
    if (event.type === 'pointerdown' && event.button === 0 && !target.classList.contains('pager')) {
      press = { target, box: target.getBoundingClientRect(), x: event.clientX, y: event.clientY }
      target.setAttribute('data-pull', '')
    }
    const bounds = press?.box ?? target.getBoundingClientRect()
    target.style.setProperty('--light-x', `${event.clientX - bounds.left}px`)
    target.style.setProperty('--light-y', `${event.clientY - bounds.top}px`)
    if (!press) return
    const dx = Math.tanh((event.clientX - press.x) / 44)
    const dy = Math.tanh((event.clientY - press.y) / 38)
    target.style.setProperty('--pull-x', `${dx * 4}px`)
    target.style.setProperty('--pull-y', `${dy * 3}px`)
    target.style.setProperty('--stretch-x', String(.99 + Math.abs(dx) * .03))
    target.style.setProperty('--stretch-y', String(.99 + Math.abs(dy) * .03))
  }

  function release(): void {
    press?.target.removeAttribute('data-pull')
    press = null
  }

  document.addEventListener('pointerdown', reflect, { passive: true })
  document.addEventListener('pointermove', reflect, { passive: true })
  document.addEventListener('pointerleave', release)
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)
  window.addEventListener('blur', release)
}
