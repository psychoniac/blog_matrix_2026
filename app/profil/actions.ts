
'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'

export type ProfileActionState = {
  error?: string
  success?: string
}

export async function upsertProfileAction(
  _prevState: ProfileActionState,
  formData: FormData
): Promise<ProfileActionState> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Authentification requise.' }
  }

  const username = String(formData.get('username') ?? '').trim()
  const avatarUrl = String(formData.get('avatar_url') ?? '').trim()
  const rawAge = String(formData.get('age') ?? '').trim()
  const genderChoice = String(formData.get('gender_choice') ?? '').trim()
  const genderCustom = String(formData.get('gender_custom') ?? '').trim()
  const rawHobbies = String(formData.get('hobbies') ?? '')
  const mantra = String(formData.get('mantra') ?? '').trim() || null

  if (username.length < 2 || username.length > 30) {
    return { error: 'Le pseudo doit contenir entre 2 et 30 caractères.' }
  }

  if (!avatarUrl) {
    return { error: 'Veuillez choisir ou importer un avatar.' }
  }

  let age: number | null = null
  if (rawAge !== '') {
    const parsed = Number(rawAge)
    if (!Number.isInteger(parsed) || parsed < 13 || parsed > 120) {
      return { error: "L'âge doit être un entier compris entre 13 et 120." }
    }
    age = parsed
  }

  const gender =
    genderChoice === 'Autre'
      ? genderCustom || 'Autre'
      : genderChoice || null

  const hobbies = Array.from(
    new Set(
      rawHobbies
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 12)
    )
  )

  const { error } = await supabase.from('profiles').upsert(
    {
      id: user.id,
      username,
      avatar_url: avatarUrl,
      age,
      gender,
      hobbies,
      mantra,
    },
    { onConflict: 'id' }
  )

  if (error) {
    if (error.code === '23505') {
      return { error: 'Ce pseudo est déjà pris.' }
    }
    return { error: error.message }
  }

  // Synchronise aussi les métadonnées Auth pour un accès rapide côté header si besoin
  await supabase.auth.updateUser({
    data: { username, avatar_url: avatarUrl },
  })

  revalidatePath('/profil')
  revalidatePath('/dashboard')
  revalidatePath('/blog')
  revalidatePath('/')

  return { success: 'Profil enregistré.' }
}