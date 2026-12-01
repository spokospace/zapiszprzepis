import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { createSupabaseAnonClient } from '@/lib/supabase/anon'
import { getSiteUrl } from '@/lib/site-url'
import { profilePath } from '@/lib/routes'
import { avatarColorIndex, avatarUrl } from '@/lib/avatar'
import { SUPABASE_URL } from '@/lib/env'
import {
  PROFILE_CARD_COLUMNS,
  PROFILE_EMPTY_TEXT,
  isUsernameShape,
  memberSinceLabel,
  oldestCreatedAt,
  profileCountLine,
  profileRobots,
  type ProfileCard,
} from '@/lib/public-profile'
import { PageContainer } from '@/app/components/page-container'
import { Avatar } from '@/app/components/ui/avatar'
import { ProfileOwnerBox } from './_components/profile-owner-box'
import { ProfileResults } from './_components/profile-results'

type Params = Promise<{ username: string }>

/** The route param, decoded once; a malformed escape stays as is and then fails isUsernameShape. */
function decodeParam(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** PostgREST's default max-rows; the cards are read in batches of this size. */
const CARD_BATCH = 1000
/** Safety stop for the card loop (10 requests). */
const MAX_CARDS = 10_000

type ProfileRow = ProfileCard & { created_at: string }

/**
 * The profile and every recipe the person owns (S03: "added as the first
 * person"), newest first, shared by generateMetadata and the page via cache().
 * Reads only anon-readable surfaces, without a session: profiles (S18), the
 * public_recipes view — never profiles_private (nothing about gender, #376),
 * favorites or auth. Null = no such profile.
 */
const loadProfile = cache(async (username: string) => {
  if (!isUsernameShape(username)) return null
  const supabase = createSupabaseAnonClient()
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('id, display_name, username, created_at, avatar_path, avatar_color')
    .eq('username', username)
    .maybeSingle()
  if (error) throw new Error(`[profile] Profile query failed: ${error.message}`)
  if (!profile) return null

  // PostgREST caps one response at 1000 rows and the biggest profile already has
  // hundreds, so read in ranges.
  const rows: ProfileRow[] = []
  for (let from = 0; from < MAX_CARDS; from += CARD_BATCH) {
    const { data: batch, error: cardsError } = await supabase
      .from('public_recipes')
      .select(`${PROFILE_CARD_COLUMNS}, created_at`)
      .eq('author_username', username)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + CARD_BATCH - 1)
      .returns<ProfileRow[]>()
    if (cardsError) throw new Error(`[profile] Recipe query failed: ${cardsError.message}`)
    rows.push(...(batch ?? []))
    if (!batch || batch.length < CARD_BATCH) break
  }
  return {
    profile,
    // Only the card's own fields: every card goes to the browser, and of the dates only the oldest is shown.
    cards: rows.map(
      (row): ProfileCard => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        image_url: row.image_url,
        category: row.category,
        extra_categories: row.extra_categories,
        source_type: row.source_type,
        source_url: row.source_url,
        source_author: row.source_author,
      }),
    ),
    oldest: oldestCreatedAt(rows),
  }
})

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { username } = await params
  const data = await loadProfile(decodeParam(username))
  if (!data) return {}
  const name = data.profile.display_name
  return {
    title: `${name} · Zapisz Przepis`,
    description: `Przepisy dodane przez ${name} w aplikacji Zapisz Przepis.`,
    // Absolute (no metadataBase in the root layout); filters and paging are not separate documents.
    alternates: { canonical: `${await getSiteUrl()}${profilePath(data.profile.username)}` },
    robots: profileRobots(data.cards.length),
  }
}

/**
 * Public profile /u/{username} (E01-S14, screen 7): avatar, name, recipe count,
 * "W aplikacji Zapisz Przepis od …", category chips and the recipes this person added,
 * 12 more per "Pokaż kolejne". It reads no session and no address on the server: every
 * card goes to the page, ProfileResults filters and pages them in the browser, and the
 * owner's link to /settings appears there too. So the build saves the page as a file
 * (scripts/export-recipe-files.mjs, #783) and it answers while the database does not.
 * Nothing private is shown.
 */
export default async function ProfilePage({ params }: { params: Params }) {
  const { username: rawUsername } = await params
  const data = await loadProfile(decodeParam(rawUsername))
  if (!data) notFound()

  const { profile, cards, oldest } = data
  const total = cards.length

  return (
    // data-profile-page: the export checks for it before it saves the file.
    <main className="min-h-screen bg-surface" data-profile-page={profile.username}>
      <PageContainer className="py-6 sm:py-12">
        <ProfileOwnerBox profileId={profile.id} />

        <header className="mb-6 flex items-center gap-4">
          {/* The uploaded photo, else the letter on the chosen (or id-derived) colour — same as /settings (S13). */}
          <Avatar
            src={avatarUrl(SUPABASE_URL, profile.avatar_path)}
            name={profile.display_name}
            colorIndex={avatarColorIndex(profile.id, profile.avatar_color)}
            size={88}
          />
          <div className="min-w-0">
            <h1 className="break-words text-[28px] font-bold leading-tight text-ink">{profile.display_name}</h1>
            {total > 0 && <p className="text-[17px] text-ink">{profileCountLine(total)}</p>}
            <p className="text-[17px] text-ink-soft">W aplikacji Zapisz Przepis od {memberSinceLabel(profile.created_at, oldest)}</p>
          </div>
        </header>

        {total === 0 ? (
          <p className="max-w-prose text-[19px] text-ink-soft">
            {PROFILE_EMPTY_TEXT}{' '}
            <Link href="/" className="font-semibold text-action-text underline underline-offset-4 hover:text-action-hover">
              Wróć na stronę główną
            </Link>
          </p>
        ) : (
          <ProfileResults username={profile.username} cards={cards} />
        )}
      </PageContainer>
    </main>
  )
}
