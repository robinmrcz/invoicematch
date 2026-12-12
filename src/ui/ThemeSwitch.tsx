import { useLayoutEffect, useState } from 'react'

const storageKey = 'invoicematch.theme'

function readTheme() {
  try {
    return localStorage.getItem(storageKey) === 'light'
  } catch {
    return false
  }
}

export default function ThemeSwitch() {
  const [light, setLight] = useState(readTheme)

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = light ? 'light' : 'dark'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f5f8f3' : '#0d130e')
  }, [light])

  function toggle() {
    setLight(!light)
    try {
      localStorage.setItem(storageKey, light ? 'dark' : 'light')
    } catch {
      // The switch still works for this page when storage is disabled.
    }
  }

  return (
    <button type="button" className="theme-switch" role="switch" aria-checked={light}
      aria-label="Helles Design" title={light ? 'Dunkles Design aktivieren' : 'Helles Design aktivieren'}
      onClick={toggle}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z" />
      </svg>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5" />
      </svg>
    </button>
  )
}
