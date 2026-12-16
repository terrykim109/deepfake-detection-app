import React, { useEffect, useState } from 'react'
import { contentApi } from '../api/client'
import { ABOUT_DEFAULT } from '../content/defaults'
import type { AboutContent } from '../content/types'
import { AboutView } from './AboutView'
import { FullPageSpinner } from '../components/ui'

/** Published About CMS content with local defaults as fallback (shared by
    the public page and the authenticated in-app About page). */
export function usePublishedAboutContent(): AboutContent | null {
  const [content, setContent] = useState<AboutContent | null>(null)

  useEffect(() => {
    let cancelled = false
    contentApi.publishedAbout().then((res) => {
      if (cancelled) return
      const published = res.data?.content
      setContent(published ?? ABOUT_DEFAULT)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return content
}

/* Public About page — published CMS content with local defaults as fallback. */
export const About: React.FC = () => {
  const content = usePublishedAboutContent()

  if (!content) return <FullPageSpinner />
  return <AboutView content={content} />
}
