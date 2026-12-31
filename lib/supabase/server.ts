import 'server-only'

import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

/**
 * Récupère et valide les variables d'environnement publiques Supabase.
 * Compatible avec la clé "publishable" récente et l'ancienne clé "anon" en secours.
 */
function getSupabaseServerConfig(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  if (!url) {
    throw new Error(
      '[supabase/server] Variable manquante : NEXT_PUBLIC_SUPABASE_URL.'
    )
  }

  if (!key) {
    throw new Error(
      '[supabase/server] Variable manquante : NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (ou NEXT_PUBLIC_SUPABASE_ANON_KEY).'
    )
  }

  return { url, key }
}

/**
 * Crée un client Supabase côté serveur lié aux cookies de la requête courante.
 * À utiliser dans les Server Components, Server Actions et Route Handlers.
 */
export async function createClient() {
  // En Next.js App Router récent, cookies() est asynchrone
  const cookieStore = await cookies()
  const { url, key } = getSupabaseServerConfig()

  return createServerClient(url, key, {
    cookies: {
      // Lecture de tous les cookies entrants pour reconstruire la session Auth
      getAll() {
        return cookieStore.getAll()
      },

      // Écriture des cookies rafraîchis par @supabase/ssr (token rotation)
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options)
          }
        } catch {
          // Normal dans un Server Component (lecture seule des cookies) :
          // la persistence réelle est assurée par le middleware / proxy.
        }
      },
    },
  })
}