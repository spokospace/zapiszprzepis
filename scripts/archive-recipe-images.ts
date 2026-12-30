import { createClient } from '@supabase/supabase-js'
import { Inngest } from 'inngest'
import { retryDispatchKey } from '../src/inngest/dispatch-key'

const STORAGE_URL_PREFIX = '/storage/v1/object/public/recipe-images/'

async function main(): Promise<void> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const inngestEventKey = process.env.INNGEST_EVENT_KEY

  if (!supabaseUrl) {
    console.error('✗ Brak NEXT_PUBLIC_SUPABASE_URL w .env.local')
    process.exit(1)
  }
  if (!serviceRoleKey) {
    console.error('✗ Brak SUPABASE_SERVICE_ROLE_KEY w .env.local')
    process.exit(1)
  }
  if (!inngestEventKey) {
    console.error('✗ Brak INNGEST_EVENT_KEY w .env.local')
    process.exit(1)
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: recipes, error } = await supabase
    .from('recipes')
    .select('id, source_url, user_id, source_type, image_url')

  if (error) {
    console.error(`✗ Query failed: ${error.message}`)
    process.exit(1)
  }
  if (!recipes || recipes.length === 0) {
    console.log('✓ No recipes to scan.')
    return
  }

  const targets = recipes.filter((r) => {
    if (!r.source_url) return false
    if (!r.image_url) return true
    return !r.image_url.includes(STORAGE_URL_PREFIX)
  })

  if (targets.length === 0) {
    console.log('✓ Nothing to archive — all recipes already point at Supabase Storage.')
    return
  }

  console.log(`Found ${targets.length} recipe(s) with non-archived images.`)

  const inngest = new Inngest({ id: 'zapiszprzepis' })

  for (const r of targets) {
    const { data: share } = await supabase
      .from('recipe_shares')
      .select('id')
      .eq('recipe_id', r.id)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!share) {
      console.log(`  skip recipe ${r.id}: no linked share`)
      continue
    }

    await inngest.send({
      name: 'recipe/extract',
      data: {
        shareId: share.id,
        sharedUrl: r.source_url,
        userId: r.user_id,
        sourceType: r.source_type,
        // Re-sends a share the function already ran, so a key of its own (#380).
        dispatchKey: retryDispatchKey(share.id),
      },
    })
    console.log(`  ✓ Triggered archive for recipe ${r.id} (${r.source_url})`)
  }

  console.log(`✓ Done. Check Inngest dashboard for run progress.`)
}

main().catch((err: Error) => {
  console.error(`✗ Archive failed: ${err.message}`)
  process.exit(1)
})
