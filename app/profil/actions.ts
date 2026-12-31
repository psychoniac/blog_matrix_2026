'use server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'

// État retourné au formulaire / composant client via la Server Action
export type ProfileActionState = {
  error?: string
  success?: string
}

// Limites de validation pour éviter les payloads abusifs ou incohérents
const MIN_USERNAME_LENGTH = 2
const MAX_USERNAME_LENGTH = 20
const MAX_GENDER_LENGTH = 60
const MAX_HOBBIES_COUNT = 10
const MAX_HOBBY_LENGTH = 40
const MAX_MANTRA_LENGTH = 200
const MIN_AGE = 18
const MAX_AGE = 80

// Liste blanche des choix de genre prédéfinis (ajuste selon ton formulaire)
const ALLOWED_GENDER_CHOICES = new Set([
  '',
  'Homme',
  'Femme',
  'Non-binaire',
  'Autre',
])

/**
 * Valide et normalise l'URL d'avatar.
 * Accepte uniquement un chemin relatif local ("/...") ou une URL HTTPS valide.
 * Refuse les schémas dangereux ("javascript:", "data:", etc.) et les "//".
 */
function sanitizeAvatarUrl(rawUrl: string): {
  value?: string
  error?: string
} {
  if (!rawUrl) {
    return { error: 'Veuillez choisir ou importer un avatar.' }
  }

  // Chemin relatif local (ex. /assets/chat/chat-01.jpg)
  if (rawUrl.startsWith('/')) {
    if (rawUrl.startsWith('//')) {
      return { error: "L'URL de l'avatar n'est pas valide." }
    }
    return { value: rawUrl }
  }

  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') {
      return { error: "L'URL de l'avatar doit utiliser le protocole HTTPS." }
    }

    // Optionnel : restreindre au domaine Supabase du projet si tu n'acceptes que le Storage
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    if (supabaseUrl) {
      const expectedOrigin = new URL(supabaseUrl).origin
      if (parsed.origin !== expectedOrigin) {
        return {
          error:
            "L'URL de l'avatar doit provenir du stockage autorisé du projet.",
        }
      }
    }

    return { value: parsed.toString() }
  } catch {
    return { error: "L'URL de l'avatar n'est pas valide." }
  }
}

/**
 * Parse et valide l'âge optionnel (entier compris entre MIN_AGE et MAX_AGE).
 */
function parseAge(rawAge: string): { value: number | null; error?: string } {
  if (rawAge === '') {
    return { value: null }
  }

  // Refuse les flottants ou chaînes mixtes (ex. "25abc")
  if (!/^\d+$/.test(rawAge)) {
    return {
  error: `L'âge doit être un entier compris entre ${MIN_AGE} et ${MAX_AGE}.`,
  value: null
}
  }

  const parsed = Number(rawAge)
  if (!Number.isSafeInteger(parsed) || parsed < MIN_AGE || parsed > MAX_AGE) {
    return {
      error: `L'âge doit être un entier compris entre ${MIN_AGE} et ${MAX_AGE}.`,
    }
  }

  return { value: parsed }
}

/**
 * Nettoie et déduplique la liste des hobbies séparés par des virgules.
 */
function parseHobbies(rawHobbies: string): {
  value: string[]
  error?: string
} {
  const items = Array.from(
    new Set(
      rawHobbies
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, MAX_HOBBIES_COUNT)
    )
  )

  const tooLong = items.find((item) => item.length > MAX_HOBBY_LENGTH)
  if (tooLong) {
    return {
      value: [],
      error: `Chaque centre d'intérêt doit faire au maximum ${MAX_HOBBY_LENGTH} caractères.`,
    }
  }

  return { value: items }
}

/**
 * Crée ou met à jour le profil de l'utilisateur authentifié (upsert sur id = user.id),
 * puis synchronise les métadonnées Auth utiles côté interface.
 */
export async function upsertProfileAction(
  _prevState: ProfileActionState,
  formData: FormData
): Promise<ProfileActionState> {
  const supabase = await createClient()

  // Vérification d'identité réelle côté serveur (jamais se fier à un id envoyé par le client)
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Authentification requise.' }
  }

  // Extraction et nettoyage des champs du formulaire
  const username = String(formData.get('username') ?? '').trim()
  const rawAvatarUrl = String(formData.get('avatar_url') ?? '').trim()
  const rawAge = String(formData.get('age') ?? '').trim()
  const genderChoice = String(formData.get('gender_choice') ?? '').trim()
  const genderCustom = String(formData.get('gender_custom') ?? '').trim()
  const rawHobbies = String(formData.get('hobbies') ?? '')
  const mantraRaw = String(formData.get('mantra') ?? '').trim()
  const mantra = mantraRaw || null

  // Validation du pseudo
  if (
    username.length < MIN_USERNAME_LENGTH ||
    username.length > MAX_USERNAME_LENGTH
  ) {
    return {
      error: `Le pseudo doit contenir entre ${MIN_USERNAME_LENGTH} et ${MAX_USERNAME_LENGTH} caractères.`,
    }
  }

  // Validation de l'avatar
  const avatarCheck = sanitizeAvatarUrl(rawAvatarUrl)
  if (avatarCheck.error || !avatarCheck.value) {
    return { error: avatarCheck.error ?? 'Avatar invalide.' }
  }
  const avatarUrl = avatarCheck.value

  // Validation de l'âge
  const ageCheck = parseAge(rawAge)
  if (ageCheck.error) {
    return { error: ageCheck.error }
  }

  // Validation du genre (choix prédéfini ou saisie libre bornée)
  if (!ALLOWED_GENDER_CHOICES.has(genderChoice)) {
    return { error: 'Valeur de genre non autorisée.' }
  }

  let gender: string | null = null
  if (genderChoice === 'Autre') {
    const custom = genderCustom || 'Autre'
    if (custom.length > MAX_GENDER_LENGTH) {
      return {
        error: `Le genre personnalisé ne doit pas dépasser ${MAX_GENDER_LENGTH} caractères.`,
      }
    }
    gender = custom
  } else {
    gender = genderChoice || null
  }

  // Validation des hobbies
  const hobbiesCheck = parseHobbies(rawHobbies)
  if (hobbiesCheck.error) {
    return { error: hobbiesCheck.error }
  }

  // Validation du mantra
  if (mantra && mantra.length > MAX_MANTRA_LENGTH) {
    return {
      error: `Le mantra ne doit pas dépasser ${MAX_MANTRA_LENGTH} caractères.`,
    }
  }

  // Upsert sécurisé : la clé id est forcée à user.id (et confirmée par la RLS)
  const { error } = await supabase.from('profiles').upsert(
    {
      id: user.id,
      username,
      avatar_url: avatarUrl,
      age: ageCheck.value,
      gender,
      hobbies: hobbiesCheck.value,
      mantra,
    },
    { onConflict: 'id' }
  )

  if (error) {
    if (error.code === '23505') {
      return { error: 'Ce pseudo est déjà pris.' }
    }
    console.error('[upsertProfileAction] Erreur upsert profil :', error)
    return { error: "Impossible d'enregistrer le profil pour le moment." }
  }

  // Synchronisation des métadonnées Auth pour un accès rapide côté header
  const { error: authUpdateError } = await supabase.auth.updateUser({
    data: { username, avatar_url: avatarUrl },
  })

  if (authUpdateError) {
    console.warn(
      '[upsertProfileAction] Synchro métadonnées Auth échouée :',
      authUpdateError
    )
  }

  // Revalidation des pages affichant le pseudo ou l'avatar
  revalidatePath('/profil')
  revalidatePath('/dashboard')
  revalidatePath('/blog')
  revalidatePath('/')

  return { success: 'Profil enregistré.' }
}