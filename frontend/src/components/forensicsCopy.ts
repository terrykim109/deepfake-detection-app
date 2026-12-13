/* Plain-language wording for forensic results, shared by the live Results
   panel and the History detail page so both describe a result the same way. */

import type { C2paAiContent, C2paStatus } from '../api/client'
import type { AlertTone } from './ui'

export interface C2paFacts {
  /** false = the check failed; null = unknown (older History records). */
  available: boolean | null
  found: boolean
  /** null for older History records, saved before credentials were verified. */
  status: C2paStatus | null
  aiContent: C2paAiContent | null
  claimGenerator: string | null
  /** Live results only. */
  signer?: string | null
}

export interface ForensicsMessage {
  tone: AlertTone
  title: string
  body: string
}

function madeWith(generator: string | null, signer: string | null | undefined): string {
  const parts = []
  if (generator) parts.push(`Made with ${generator}.`)
  if (signer) parts.push(`Signed by ${signer}.`)
  return parts.join(' ')
}

/** What the content credentials (C2PA) tell the user, most important first. */
export function describeC2pa(c2pa: C2paFacts): ForensicsMessage {
  if (c2pa.available === false) {
    return {
      tone: 'warning',
      title: 'Content credentials could not be checked',
      body: 'Something went wrong while reading this file, so we don’t know whether it has content credentials.',
    }
  }

  const credit = madeWith(c2pa.claimGenerator, c2pa.signer)

  switch (c2pa.status) {
    case 'invalid':
      return {
        tone: 'warning',
        title: 'Content credentials don’t match this file',
        body:
          'This file has content credentials, but they don’t match the image. It may have been changed after they were added, or they may have been copied from another file.' +
          (c2pa.aiContent ? ' They say the original was made with AI.' : ''),
      }
    case 'valid':
      if (c2pa.aiContent === 'generated') {
        return {
          tone: 'warning',
          title: 'Content credentials say this image was made with AI',
          body: `The credentials are intact. ${credit}`.trim(),
        }
      }
      if (c2pa.aiContent === 'composite') {
        return {
          tone: 'warning',
          title: 'Content credentials say parts of this image were made with AI',
          body: `The credentials are intact. ${credit}`.trim(),
        }
      }
      return {
        tone: 'success',
        title: 'Content credentials found',
        body: `The credentials are intact and record where this image came from. ${credit}`.trim(),
      }
    case 'unverified':
      return {
        tone: 'info',
        title: 'Possible content credentials',
        body: 'This file seems to contain content credentials, but they could not be checked.',
      }
    case 'none':
      return noCredentials()
    default:
      // Older History records: "found" came from a byte search that was never verified.
      return c2pa.found
        ? {
            tone: 'info',
            title: 'Possible content credentials',
            body: `A sign of content credentials was found, but this older result did not check them. ${madeWith(c2pa.claimGenerator, null)}`.trim(),
          }
        : noCredentials()
  }
}

function noCredentials(): ForensicsMessage {
  return {
    tone: 'info',
    title: 'No content credentials',
    body: 'Content credentials are a signed record of where an image came from. Most images don’t have them yet, so this doesn’t point either way.',
  }
}

export const C2PA_TRUST_NOTE =
  'We check that content credentials are intact and unchanged. We don’t check the signer against the official list of trusted signers.'

export const EXIF_STRIPPED_NOTE =
  'Messaging apps, social media and screenshots usually remove camera details, so missing information is common and doesn’t point either way.'

export const MAPS_INTRO =
  'Each map shows how one property changes across the image. Real photos vary too, so use the maps to choose areas to inspect, not as proof. Red boxes mark blocks that differ sharply from the blocks around them, which also happens in unedited photos.'

export const MAP_COPY = {
  ela: {
    title: 'Compression (ELA)',
    body: 'Re-saves the image and shows how much each area changes. An area added after the photo was saved may stand out from similar areas around it.',
  },
  noise: {
    title: 'Grain (noise)',
    body: 'Shows the fine grain in each area. A pasted-in or retouched area can look smoother or grainier than the rest.',
  },
  edges: {
    title: 'Detail (edges)',
    body: 'Shows where the image has the most detail. Detailed areas light up in the other maps too, so check here before reading too much into them.',
  },
} as const
