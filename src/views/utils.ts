/**
 * Escape HTML characters to prevent XSS.
 */
export function escHtml(str: string = ''): string {
  if (!str) return ''
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Get responsive poster size based on viewport width.
 */
export function getPosterSize(): string {
  if (typeof window === 'undefined') return 'w342'
  return window.innerWidth < 640 ? 'w185' : 'w342'
}

/**
 * Debounce function calls.
 */
export function debounce<T extends (...args: any[]) => any>(fn: T, delay: number): (...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  return (...args: Parameters<T>) => {
    clearTimeout(timer!)
    timer = setTimeout(() => fn(...args), delay)
  }
}

/**
 * Normalize a title for comparison.
 */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}
