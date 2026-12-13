import React from 'react'
import { AppShell } from '../components/AppShell'
import { FullPageSpinner } from '../components/ui'
import { usePublishedAboutContent } from './About'
import { AboutView } from './AboutView'

/* Authenticated About page: same published content as the public page,
   presented inside the app shell. */
export const AppAbout: React.FC = () => {
  const content = usePublishedAboutContent()

  if (!content) return <FullPageSpinner />
  return (
    <AppShell>
      <AboutView content={content} variant="app" />
    </AppShell>
  )
}
