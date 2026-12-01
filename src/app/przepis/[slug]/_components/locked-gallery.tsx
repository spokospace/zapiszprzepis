import { Lock } from 'lucide-react'
import { LoginLink } from '@/app/components/login-link'
import { buttonClasses } from '@/app/components/ui/button'
import { photosLabel } from '@/lib/recipe-meta'

/**
 * The gallery as a guest sees it (E01-S07): a locked teaser with the photo count
 * and "Zaloguj się" that returns here. The photos themselves are a login perk
 * (decision Q3): only their count is public.
 */
export function LockedGallery({ count, loginNext }: { count: number; loginNext: string }) {
  return (
    <section aria-labelledby="gallery-heading" className="mb-12">
      <h2 id="gallery-heading" className="mb-4 text-[24px] font-bold text-ink">
        Zdjęcia
      </h2>
      {/* A5: a neutral #f9fafb box with a 1.5 px dashed #d1d5db edge, a plain sentence
          and a 48 px dark "Zaloguj się" — the orange stays for the page's main action. */}
      {/* Block flow, not a centred flex column: a flex item will not shrink below its
          longest word, so a long one would widen the page at 320 px (WCAG 1.4.10). */}
      <div className="rounded-tile border-[1.5px] border-dashed border-border-card-2 bg-surface-2 p-5 text-center">
        <Lock aria-hidden="true" size={26} className="mx-auto text-ink-soft" />
        <p className="mt-2.5 mb-3 text-[18px] leading-[1.45] text-ink">
          Galeria {photosLabel(count)} jest dostępna po zalogowaniu.
        </p>
        <LoginLink next={loginNext} className={buttonClasses('dark', 'md')}>
          Zaloguj się
        </LoginLink>
      </div>
    </section>
  )
}
