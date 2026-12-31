'use client'

import { useEffect } from 'react'
import { installRscFileFetch } from '@/lib/rsc-files'

/**
 * Makes in-app links to pages saved as static files read the page's RSC payload file, so the
 * link is a client navigation that starts no Worker (#740, src/lib/rsc-files.ts). Production
 * only: `next dev` saves no files, so every try would be one wasted request.
 */
export function RscFileFetch() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') installRscFileFetch()
  }, [])
  return null
}
