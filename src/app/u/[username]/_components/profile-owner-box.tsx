'use client'

import Link from 'next/link'
import { useBrowserSession } from '@/lib/browser-session'
import { isProfileOwner } from '@/lib/public-profile'
import { buttonClasses } from '@/app/components/ui/button'

/**
 * The link to /settings that only the signed-in owner of the profile sees. The session is
 * read in the browser, so the page is the same for everyone on the server and the build can
 * save it as a file (#783). Nobody else gets the box, and a guest never loads the session.
 */
export function ProfileOwnerBox({ profileId }: { profileId: string }) {
  const session = useBrowserSession()
  if (!isProfileOwner(session.status === 'user' ? session.userId : null, profileId)) return null
  return (
    <section aria-label="Twój profil" className="mb-6 rounded-tile bg-surface-3 p-4">
      <p className="mb-3 text-[19px] text-ink">Tak widzą Twój profil inni.</p>
      <Link href="/settings" className={`${buttonClasses('outline', 'lg')} w-full sm:w-auto`}>
        Zmień nazwę lub obrazek
      </Link>
    </section>
  )
}
