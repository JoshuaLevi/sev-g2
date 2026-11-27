// The real lens frames the website shows: captures of Sev in the Even Hub simulator, in DEMO
// with a made-up incident (docs/screens, the same files as the Hub listing). The alt text is the
// words on each frame. The one place to update when docs/screens changes; server/site/sources.ts
// serves them at /lens/<name>.png.

export interface LensFrame {
  /** Served at /lens/<name>.png. */
  readonly name: 'calm' | 'card' | 'confirm-reply' | 'update-due' | 'confirm-update' | 'resolve'
  /** The file under apps/sev. */
  readonly file: string
  /** The words on the frame, for the alt text. */
  readonly alt: string
}

export const FRAMES: Readonly<Record<LensFrame['name'], LensFrame>> = {
  calm: {
    name: 'calm',
    file: 'docs/screens/demo-calm.png',
    alt: 'DEMO · #inc-price-feed · Investigating · 14m. Next update 13:43 (in 30s). Nothing needs you. Slack: following, no messages yet. A cadence ring with 1 in the middle. Tap: post update · Menu: more',
  },
  card: {
    name: 'card',
    file: 'docs/screens/demo-card.png',
    alt: 'DEMO · #inc-price-feed · 14m · update in 27s. Maya (Support) asks: Customers asking, ETA? Her initials MA in a circle. Selected reply: Still investigating. Next update 13:58. 1 of 4. Swipe: other replies · Tap: choose',
  },
  'confirm-reply': {
    name: 'confirm-reply',
    file: 'docs/screens/demo-confirm-reply.png',
    alt: 'DEMO -> #inc-price-feed · thread Maya · as Sam. Still investigating. Next update 13:58. Tap default · no AI. Post selected, Cancel. swipe = choose · tap = confirm',
  },
  'update-due': {
    name: 'update-due',
    file: 'docs/screens/demo-update-due.png',
    alt: 'DEMO · #inc-price-feed · Investigating · 15m. Update due · none posted yet. Selected: No change, still investigating. Next 13:58. 1 of 7. Swipe: more options · Tap: choose',
  },
  'confirm-update': {
    name: 'confirm-update',
    file: 'docs/screens/demo-confirm-update.png',
    alt: 'DEMO -> #inc-price-feed · as Sam · update. Identified · Bad config change on the feed, rolling back · Next update 13:58. DEMO · made-up Claude draft · check it. Post selected, Cancel. swipe = choose · tap = confirm',
  },
  resolve: {
    name: 'resolve',
    file: 'docs/screens/demo-resolve.png',
    alt: 'DEMO · Resolve #inc-price-feed? 15m. Postmortem draft -> your Google Drive. Review: first free 30 min -> your Calendar. -> #inc-price-feed · as Sam: Resolved. Create both selected, Only resolve, Cancel. swipe = choose · tap = confirm',
  },
}

/** The path a page uses for a frame. */
export const framePath = (name: LensFrame['name']): string => `/lens/${name}.png`
