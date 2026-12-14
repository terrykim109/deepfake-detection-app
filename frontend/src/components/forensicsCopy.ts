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

export const C2PA_TITLE = 'Content credentials (C2PA)'

export const C2PA_EXPLAINER =
  'C2PA is a standard that lets cameras and editing apps attach a signed record to an image, saying how and with what it was made. Most images don’t have one.'

export const C2PA_TRUST_NOTE =
  'We check that content credentials are intact and unchanged. We don’t check the signer against the official list of trusted signers.'

export const EXIF_STRIPPED_NOTE =
  'Messaging apps, social media and screenshots usually remove camera details, so missing information is common and doesn’t point either way.'

export const MAPS_INTRO =
  'These maps show your photo in a different way, to help you spot parts that don’t match. They can’t prove a photo was edited: real, untouched photos have bright colours and red squares too.'

/* Step-by-step guide to reading the maps on the results page, written for
   someone with no technical background. Step 2 is shown with a red-square icon. */
export const MAP_STEPS = [
  'Look at one map at a time. Find an area that looks different from the area right around it, especially one with a sharp outline, like a cut-out.',
  'Look at the thin red squares. Each one marks a small spot that is very different from the spots next to it. Squares scattered everywhere, or following an outline, are normal. Squares bunched into a shape are worth a look.',
  'Ask yourself if there’s a simple reason for it. Under each map we list things that often stand out in untouched photos.',
  'Zoom in on that spot in your original photo. If it still looks odd, compare it with the other maps and checks. One hint on its own isn’t proof.',
] as const

/* Colour-scale labels for each map. Grain and detail use OpenCV's JET scale
   (blue to red); compression shows the change itself, dark to bright. */
export const MAP_KEY = {
  ela: { low: 'Little change', high: 'A lot of change' },
  noise: { low: 'Smooth', high: 'Very grainy' },
  edges: { low: 'Flat', high: 'Sharp lines' },
} as const

export const MAP_COPY = {
  ela: {
    title: 'Compression (ELA)',
    body: 'Re-saves the image and shows how much each area changes. An area added after the photo was saved may stand out from similar areas around it.',
    normal:
      'Look for an area that is clearly brighter or darker than its surroundings, with a sharp outline. Phones and editing apps save the whole picture again, so edits often show only faintly, and a dark map does not mean the photo is real. An ELA map for an AI-generated image will usually not pick up manipulated areas since the whole image is generated in one-go.',
  },
  noise: {
    title: 'Grain (noise)',
    body: 'Shows the fine grain in each area. A pasted-in or retouched area can look smoother or grainier than the rest.',
    normal:
      'Often normal: hair, fabric and leaves are grainy, while sky and blurry backgrounds are smooth. Squares along outlines are normal.',
  },
  edges: {
    title: 'Detail (edges)',
    body: 'Use this map to check the other two. If they light up where this map also lights up, it’s probably just texture, like hair or fabric. If they light up where this map is calm, take a closer look. Also look for an outline that is much sharper or softer than the rest of the photo, like a sticker placed on top.',
    normal:
      'Often normal: eyes, hair, writing and the outlines of objects. Squares following natural lines are normal. This map can’t tell on its own whether a picture was edited or made by AI.',
  },
} as const

export type MapSignal = keyof typeof MAP_COPY
