'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '../../lib/supabase/server'

// Type partagé pour l'état retourné aux formulaires / composants via Server Actions
export type PostMutationState = {
  error?: string
  success?: string
}

// Expression régulière simple pour vérifier qu'un identifiant ressemble bien à un UUID v4 / standard
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Limites de taille pour éviter les payloads abusifs ou les erreurs d'indexation
const MAX_TITLE_LENGTH = 180
const MAX_SLUG_LENGTH = 180
const MAX_EXCERPT_LENGTH = 500
const MAX_CONTENT_LENGTH = 100_000

/**
 * Transforme un texte en slug URL propre (minuscules, sans accents, tirets uniquement).
 */
function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
}

/**
 * Valide et normalise l'URL d'image de couverture.
 * Autorise uniquement les chemins locaux commençant par "/" ou les URLs HTTPS valides.
 * Refuse les schémas dangereux comme "javascript:" ou "data:".
 */
function sanitizeCoverImageUrl(rawUrl: string | null): {
  value: string | null
  error?: string
} {
  if (!rawUrl) {
    return { value: null }
  }

  if (rawUrl.startsWith('/')) {
    // Évite les URLs protocol-relative du type "//evil.com/image.png"
    if (rawUrl.startsWith('//')) {
      return { value: null, error: "L'URL de couverture n'est pas valide." }
    }
    return { value: rawUrl }
  }

  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') {
      return {
        value: null,
        error: "L'URL de couverture doit utiliser le protocole HTTPS.",
      }
    }

    // Optionnel : restreindre strictement au domaine Supabase du projet
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    if (supabaseUrl) {
      const expectedOrigin = new URL(supabaseUrl).origin
      if (parsed.origin !== expectedOrigin) {
        return {
          value: null,
          error:
            "L'URL de couverture doit provenir du stockage autorisé du projet.",
        }
      }
    }

    return { value: parsed.toString() }
  } catch {
    return { value: null, error: "L'URL de couverture n'est pas valide." }
  }
}

/**
 * Extrait le chemin relatif dans le bucket "post-covers" si l'URL appartient
 * bien au dossier de l'utilisateur connecté (<userId>/...).
 */
function extractCoverStoragePath(
  coverUrl: string | null,
  userId: string
): string | null {
  if (!coverUrl) return null

  const marker = '/object/public/post-covers/'
  let pathname = coverUrl

  // Si c'est une URL complète, on isole son pathname pour éviter les faux positifs
  if (coverUrl.startsWith('http://') || coverUrl.startsWith('https://')) {
    try {
      pathname = new URL(coverUrl).pathname
    } catch {
      return null
    }
  }

  const idx = pathname.indexOf(marker)
  if (idx === -1) return null

  const rawPath = pathname.slice(idx + marker.length)
  let decodedPath: string

  try {
    decodedPath = decodeURIComponent(rawPath)
  } catch {
    // URL mal encodée -> on ignore proprement plutôt que de faire planter l'action
    return null
  }

  // Sécurité : bloque toute traversée de dossier et impose le préfixe de l'auteur
  if (decodedPath.includes('..') || !decodedPath.startsWith(`${userId}/`)) {
    return null
  }

  return decodedPath
}

/**
 * Extrait et valide les champs communs d'un formulaire d'article.
 */
function parsePostFormData(formData: FormData) {
  const title = String(formData.get('title') ?? '').trim()
  const rawSlug = String(formData.get('slug') ?? '').trim()
  const excerptRaw = String(formData.get('excerpt') ?? '').trim()
  const content = String(formData.get('content') ?? '').trim()
  const coverImageRaw = String(formData.get('cover_image_url') ?? '').trim() || null
  const status = formData.get('status') === 'published' ? 'published' : 'draft'

  if (!title || !content) {
    return { error: 'Le titre et le contenu sont obligatoires.' }
  }

  if (title.length > MAX_TITLE_LENGTH) {
    return { error: `Le titre ne doit pas dépasser ${MAX_TITLE_LENGTH} caractères.` }
  }

  if (excerptRaw.length > MAX_EXCERPT_LENGTH) {
    return {
      error: `Le résumé ne doit pas dépasser ${MAX_EXCERPT_LENGTH} caractères.`,
    }
  }

  if (content.length > MAX_CONTENT_LENGTH) {
    return { error: 'Le contenu dépasse la taille maximale autorisée.' }
  }

  const slug = slugify(rawSlug || title)
  if (!slug) {
    return { error: 'Impossible de générer un slug valide.' }
  }

  const coverCheck = sanitizeCoverImageUrl(coverImageRaw)
  if (coverCheck.error) {
    return { error: coverCheck.error }
  }

  return {
    data: {
      title,
      slug,
      excerpt: excerptRaw || null,
      content,
      cover_image_url: coverCheck.value,
      status,
    } as const,
  }
}

/**
 * Revalide les routes impactées par la création, modification ou suppression d'un article.
 */
function revalidatePostRoutes(slugs: string[]) {
  revalidatePath('/dashboard')
  revalidatePath('/')
  revalidatePath('/blog')

  for (const slug of new Set(slugs)) {
    if (slug) {
      revalidatePath(`/blog/${slug}`)
    }
  }
}

/**
 * Crée un nouvel article (brouillon ou publié) pour l'utilisateur authentifié.
 */
export async function createPostAction(
  _prevState: PostMutationState,
  formData: FormData
): Promise<PostMutationState> {
  const supabase = await createClient()

  // Toujours vérifier l'identité réelle côté serveur via getUser()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Vous devez être connecté pour créer un article.' }
  }

  const parsed = parsePostFormData(formData)
  if ('error' in parsed) {
    return { error: parsed.error }
  }

  // Injection explicite de author_id pour garantir la cohérence avec la RLS
  const { error } = await supabase.from('posts').insert({
    ...parsed.data,
    author_id: user.id,
  })

  if (error) {
    if (error.code === '23505') {
      return { error: 'Ce slug est déjà utilisé par un autre article.' }
    }
    console.error('[createPostAction] Erreur insertion article :', error)
    return { error: "Impossible de créer l'article pour le moment." }
  }

  revalidatePostRoutes(parsed.data.status === 'published' ? [parsed.data.slug] : [])

  return {
    success:
      parsed.data.status === 'published'
        ? 'Article publié avec succès.'
        : 'Brouillon enregistré avec succès.',
  }
}

/**
 * Met à jour un article existant appartenant à l'utilisateur connecté.
 * Nettoie l'ancienne image de couverture si elle a été remplacée ou supprimée.
 */
export async function updatePostAction(
  postId: string,
  _prevState: PostMutationState,
  formData: FormData
): Promise<PostMutationState> {
  if (!UUID_REGEX.test(postId)) {
    return { error: "Identifiant d'article invalide." }
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Vous devez être connecté pour modifier un article.' }
  }

  const parsed = parsePostFormData(formData)
  if ('error' in parsed) {
    return { error: parsed.error }
  }

  // Vérification d'ownership explicite en complément de la RLS Supabase
  const { data: existing, error: fetchError } = await supabase
    .from('posts')
    .select('id, slug, cover_image_url')
    .eq('id', postId)
    .eq('author_id', user.id)
    .single()

  if (fetchError || !existing) {
    return { error: 'Article introuvable ou accès refusé.' }
  }

  const { error: updateError } = await supabase
    .from('posts')
    .update(parsed.data)
    .eq('id', postId)
    .eq('author_id', user.id)

  if (updateError) {
    if (updateError.code === '23505') {
      return { error: 'Ce slug est déjà utilisé par un autre article.' }
    }
    console.error('[updatePostAction] Erreur mise à jour article :', updateError)
    return { error: "Impossible de mettre à jour l'article." }
  }

  // Nettoyage de l'ancienne couverture uniquement après réussite de l'UPDATE
  const oldPath = extractCoverStoragePath(existing.cover_image_url, user.id)
  const newPath = extractCoverStoragePath(parsed.data.cover_image_url, user.id)

  if (oldPath && oldPath !== newPath) {
    const { error: removeError } = await supabase.storage
      .from('post-covers')
      .remove([oldPath])

    if (removeError) {
      console.warn('[updatePostAction] Nettoyage couverture échoué :', removeError)
    }
  }

  revalidatePostRoutes([existing.slug, parsed.data.slug])

  return { success: 'Article mis à jour.' }
}

/**
 * Bascule rapidement un article entre "draft" (brouillon) et "published" (publié).
 */
export async function togglePostStatusAction(
  postId: string,
  currentStatus: 'draft' | 'published'
): Promise<PostMutationState> {
  if (!UUID_REGEX.test(postId)) {
    return { error: "Identifiant d'article invalide." }
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Authentification requise.' }
  }

  const nextStatus = currentStatus === 'published' ? 'draft' : 'published'

  const { data: updated, error } = await supabase
    .from('posts')
    .update({ status: nextStatus })
    .eq('id', postId)
    .eq('author_id', user.id)
    .select('slug')
    .single()

  if (error || !updated) {
    if (error) {
      console.error('[togglePostStatusAction] Erreur statut :', error)
    }
    return { error: 'Impossible de changer le statut.' }
  }

  revalidatePostRoutes([updated.slug])

  return {
    success:
      nextStatus === 'published'
        ? 'Article publié.'
        : 'Article repassé en brouillon.',
  }
}

/**
 * Supprime un article appartenant à l'utilisateur ainsi que sa couverture Storage associée.
 */
export async function deletePostAction(postId: string): Promise<PostMutationState> {
  if (!UUID_REGEX.test(postId)) {
    return { error: "Identifiant d'article invalide." }
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Authentification requise.' }
  }

  const { data: post, error: fetchError } = await supabase
    .from('posts')
    .select('id, slug, cover_image_url')
    .eq('id', postId)
    .eq('author_id', user.id)
    .single()

  if (fetchError || !post) {
    return { error: 'Article introuvable ou accès refusé.' }
  }

  const { error: deleteError } = await supabase
    .from('posts')
    .delete()
    .eq('id', postId)
    .eq('author_id', user.id)

  if (deleteError) {
    console.error('[deletePostAction] Erreur suppression article :', deleteError)
    return { error: "Impossible de supprimer l'article." }
  }

  const coverPath = extractCoverStoragePath(post.cover_image_url, user.id)
  if (coverPath) {
    const { error: removeError } = await supabase.storage
      .from('post-covers')
      .remove([coverPath])

    if (removeError) {
      console.warn('[deletePostAction] Suppression couverture échouée :', removeError)
    }
  }

  revalidatePostRoutes([post.slug])

  return { success: 'Article supprimé.' }
}