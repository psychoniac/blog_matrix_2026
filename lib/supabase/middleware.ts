import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// Préfixes de routes nécessitant une session authentifiée
const PROTECTED_PREFIXES = ['/dashboard', '/profil']

/**
 * Récupère et valide la configuration Supabase côté Edge/Middleware.
 * Supporte la clé "publishable" récente et "anon" en secours.
 */
function getSupabaseMiddlewareConfig(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  if (!url) {
    throw new Error(
      '[supabase/middleware] Variable manquante : NEXT_PUBLIC_SUPABASE_URL.'
    )
  }

  if (!key) {
    throw new Error(
      '[supabase/middleware] Variable manquante : NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (ou NEXT_PUBLIC_SUPABASE_ANON_KEY).'
    )
  }

  return { url, key }
}

/**
 * Sécurise le paramètre de redirection "next" pour éviter les failles Open Redirect
 * et les boucles de redirection vers /login.
 */
function sanitizeNextPath(rawNext: string | null): string {
  if (!rawNext) return '/dashboard'

  // Doit commencer par un seul "/" (bloque "//evil.com", "/\evil.com", "https://...")
  if (!rawNext.startsWith('/') || rawNext.startsWith('//') || rawNext.startsWith('/\\')) {
    return '/dashboard'
  }

  // Bloque les caractères de contrôle / retours à la ligne
  if (/[\r\n\0]/.test(rawNext)) {
    return '/dashboard'
  }

  // Évite de renvoyer un utilisateur connecté vers /login
  if (rawNext === '/login' || rawNext.startsWith('/login?')) {
    return '/dashboard'
  }

  return rawNext
}

/**
 * Copie les cookies positionnés sur `sourceResponse` (notamment les tokens Supabase
 * rafraîchis) vers `targetResponse` afin de ne pas les perdre lors d'une redirection.
 */
function copyCookies(sourceResponse: NextResponse, targetResponse: NextResponse) {
  for (const cookie of sourceResponse.cookies.getAll()) {
    targetResponse.cookies.set(cookie)
  }
}

/**
 * Synchronise la session Supabase à chaque requête entrante et applique
 * les règles d'accès sur les routes protégées.
 */
export async function updateSession(request: NextRequest) {
  const { url, key } = getSupabaseMiddlewareConfig()

  // Réponse de base qui portera les éventuels cookies rafraîchis
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(url, key, {
    cookies: {
      // Lecture des cookies de la requête entrante
      getAll() {
        return request.cookies.getAll()
      },

      // Mise à jour des cookies sur la requête ET sur la réponse sortante
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value)
        }

        supabaseResponse = NextResponse.next({
          request,
        })

        for (const { name, value, options } of cookiesToSet) {
          supabaseResponse.cookies.set(name, value, options)
        }
      },
    },
  })

  // Vérification réelle du JWT côté serveur (plus sûr que getSession())
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError && process.env.NODE_ENV === 'development') {
    console.warn('[supabase/middleware] getUser :', authError.message)
  }

  const { pathname, search } = request.nextUrl

  // Important : ne pas bloquer /blog (doit rester public pour la lecture et le SEO)
  const isProtectedRoute = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )

  // Redirection vers /login si non authentifié sur une route privée
  if (!user && isProtectedRoute) {
    const loginUrl = request.nextUrl.clone()
    loginUrl.pathname = '/login'
    loginUrl.searchParams.set('next', `${pathname}${search}`)

    const redirectResponse = NextResponse.redirect(loginUrl)
    copyCookies(supabaseResponse, redirectResponse)
    return redirectResponse
  }

  // Redirection hors de /login si l'utilisateur est déjà connecté
  if (user && pathname === '/login') {
    const safeNext = sanitizeNextPath(request.nextUrl.searchParams.get('next'))
    const redirectUrl = new URL(safeNext, request.nextUrl.origin)

    const redirectResponse = NextResponse.redirect(redirectUrl)
    copyCookies(supabaseResponse, redirectResponse)
    return redirectResponse
  }

  return supabaseResponse
}