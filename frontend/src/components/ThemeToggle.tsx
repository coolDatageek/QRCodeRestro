import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { cx } from './ui'

type Theme = 'light' | 'dark'

const current = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')

/** Sun/moon switch. The choice is remembered on this device (the initial theme is set in index.html). */
export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>(current)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f5f3fb' : '#07060d')
  }, [theme])

  function toggle() {
    const next: Theme = theme === 'light' ? 'dark' : 'light'
    setTheme(next)
    try { localStorage.setItem('rq.theme', next) } catch { /* private mode */ }
  }

  return (
    <button type="button" onClick={toggle} aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
      title={theme === 'light' ? 'Dark mode' : 'Light mode'}
      className={cx('glass inline-flex size-10 items-center justify-center rounded-full text-zinc-100 transition hover:scale-105', className)}>
      {theme === 'light' ? <Moon className="size-[18px]" /> : <Sun className="size-[18px]" />}
    </button>
  )
}
