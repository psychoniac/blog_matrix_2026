import { createClient } from '@/lib/supabase/client'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif']
const MAX_SIZE = 2 * 1024 * 1024

export async function uploadAvatar(file: File): Promise<string> {
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error('Formats acceptés : JPG, PNG, WebP ou AVIF.')
  }
  if (file.size > MAX_SIZE) {
    throw new Error("L'avatar ne doit pas dépasser 2 Mo.")
  }

  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    throw new Error('Vous devez être connecté pour envoyer un avatar.')
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || 'png'
  const path = `${user.id}/avatar-${Date.now()}.${ext}`

  const { error } = await supabase.storage
    .from('avatars')
    .upload(path, file, { cacheControl: '3600', upsert: false })

  if (error) {
    throw new Error(error.message)
  }

  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
}