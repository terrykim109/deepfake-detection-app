import { useEffect, useRef, type SyntheticEvent } from 'react'
import { AppShell } from '../components/AppShell'
import themeTokens from '../styles/tokens.css?inline'

export function SpotTheDifference() {
  const cleanup = useRef<() => void>(() => {})

  useEffect(() => () => cleanup.current(), [])

  function connectLesson(event: SyntheticEvent<HTMLIFrameElement>) {
    cleanup.current()
    const frame = event.currentTarget
    const lesson = frame.contentDocument
    const layout = lesson?.querySelector('main')
    const pair = layout?.querySelector('.pair')
    const photos = pair?.querySelectorAll('.frame')
    const controls = layout?.querySelector('.actions')
    if (!lesson || !layout || !pair || !photos || !controls) return

    const appRoot = document.documentElement
    const style = lesson.createElement('style')
    style.textContent = themeTokens
    lesson.head.append(style)

    function syncTheme() {
      if (!lesson) return
      lesson.documentElement.dataset.theme = appRoot.dataset.theme ?? 'light'
      lesson.documentElement.style.fontSize = getComputedStyle(appRoot).fontSize
    }

    const fitLesson = () => {
      const photo = [...photos].find((element) => element.getClientRects().length > 0)
      if (!photo) return
      const fixedHeight = controls.getBoundingClientRect().bottom - photo.getBoundingClientRect().height
      const available = window.innerHeight - Math.max(0, frame.getBoundingClientRect().top + window.scrollY)
      const visibleWidth = photo.getBoundingClientRect().width
      const photoHeight = Math.max(0, Math.floor(Math.min(available - fixedHeight - 16, visibleWidth)))
      const fittedHeight = photoHeight >= 140 ? photoHeight : Math.min(140, visibleWidth)
      layout.style.setProperty('--photo-height', fittedHeight + 'px')
      if (visibleWidth > 0) layout.style.setProperty('--marker-ratio', String(fittedHeight / visibleWidth))
      frame.style.height = Math.ceil(layout.getBoundingClientRect().height) + 'px'
    }

    const themeObserver = new MutationObserver(syncTheme)
    themeObserver.observe(appRoot, { attributes: true, attributeFilter: ['data-theme', 'style'] })
    const layoutObserver = new ResizeObserver(fitLesson)
    layoutObserver.observe(layout)
    layoutObserver.observe(controls)
    window.addEventListener('resize', fitLesson)
    syncTheme()
    fitLesson()
    cleanup.current = () => {
      themeObserver.disconnect()
      layoutObserver.disconnect()
      window.removeEventListener('resize', fitLesson)
    }
  }

  return (
    <AppShell>
      <iframe
        title="Spot the Difference"
        src={`${import.meta.env.BASE_URL}spot-difference/index.html`}
        sandbox="allow-scripts allow-same-origin allow-popups"
        onLoad={connectLesson}
        style={{ display: 'block', width: '100%', height: '85dvh', border: 0 }}
      />
    </AppShell>
  )
}
