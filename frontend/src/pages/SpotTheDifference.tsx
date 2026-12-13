import { AppShell } from '../components/AppShell'

export function SpotTheDifference({ checkPhoto = false }: { checkPhoto?: boolean }) {
  const title = checkPhoto ? 'Check Your Photo' : 'Spot the Difference'
  const folder = checkPhoto ? 'check-your-photo' : 'spot-difference'
  return (
    <AppShell>
      <iframe
        title={title}
        src={`${import.meta.env.BASE_URL}${folder}/index.html`}
        sandbox="allow-scripts allow-popups"
        style={{ display: 'block', width: '100%', height: '85dvh', border: 0 }}
      />
    </AppShell>
  )
}
