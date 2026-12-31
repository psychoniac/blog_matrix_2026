export type ProfileRecord = {
  id: string
  username: string | null
  avatar_url: string | null
  age: number | null
  gender: string | null
  hobbies: string[]
  mantra: string | null
  updated_at: string
}

export const GENDER_OPTIONS = [
  'Femme',
  'Homme',
  'Non-binaire',
  'Genderfluid',
  'Agender',
  'Agenre / Demigenre',
  'Femme trans',
  'Homme trans',
  'Queer',
  'En questionnement',
  'Préfère ne pas préciser',
  'Autre',
] as const

export const PRESET_AVATARS = [
  { label: 'Preset 1', url: '/avatars/avatar-1.svg' },
  { label: 'Preset 2', url: '/avatars/avatar-2.svg' },
  { label: 'Preset 3', url: '/avatars/avatar-3.svg' },
  { label: 'Preset 4', url: '/avatars/avatar-4.svg' },
] as const