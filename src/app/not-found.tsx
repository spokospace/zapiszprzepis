import type { Metadata } from 'next'
import Link from 'next/link'
import { AppShell } from '@/app/components/app-shell'
import { PageContainer } from '@/app/components/page-container'
import { buttonClasses } from '@/app/components/ui/button'
import { SEARCH_PATH } from '@/lib/routes'
import { SITE_NAME } from '@/lib/site'

// Next adds `noindex` to every 404 by itself; the title names the page for the tab and history.
export const metadata: Metadata = {
  title: `Nie znaleziono strony · ${SITE_NAME}`,
}

/**
 * Every 404 in the app (#668): a missing recipe, category or profile (`notFound()`) and any
 * unknown address. The root boundary renders inside the root layout only, above the segment
 * layouts that carry the header, so it brings its own AppShell. Static, like the header: it
 * reads no session, so it stays one prerendered page and answers with status 404.
 */
export default function NotFound() {
  return (
    <AppShell>
      <main className="flex-1 bg-white py-12">
        <PageContainer>
          <h1 className="mb-3 text-[28px] font-bold leading-tight text-ink">Nie znaleziono strony</h1>
          <p className="mb-8 max-w-prose text-[19px] text-ink-soft">
            Pod tym adresem nie ma przepisu ani strony. Mógł zostać usunięty albo adres ma literówkę. Poszukaj
            przepisu albo wróć na stronę główną.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href={SEARCH_PATH} className={buttonClasses('primary', 'lg')}>
              Szukaj przepisu
            </Link>
            <Link href="/" className={buttonClasses('outline', 'lg')}>
              Strona główna
            </Link>
          </div>
        </PageContainer>
      </main>
    </AppShell>
  )
}
