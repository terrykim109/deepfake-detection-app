import { AppShell } from '../components/AppShell'

export function SpotTheDifference() {
  return (
    <AppShell>
      <iframe
        title="Spot the Difference"
        src={`${import.meta.env.BASE_URL}spot-difference/index.html`}
        sandbox="allow-scripts allow-popups"
        style={{ display: 'block', width: '100%', height: '85dvh', border: 0 }}
      />
    </AppShell>
  )
}
