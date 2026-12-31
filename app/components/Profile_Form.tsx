// components/profile-form.tsx
'use client'

import { useActionState, useState } from 'react'
import { upsertProfileAction, type ProfileActionState } from '@/app/profil/actions'
import { uploadAvatar } from '@/lib/supabase/upload-avatar'
import { GENDER_OPTIONS, PRESET_AVATARS, type ProfileRecord } from '@/lib/types/profile'
import { Button } from './ui/button'
import { Card, CardContent, CardHeader, CardTitle } from './ui/card'
import { Input } from './ui/input'
import { Label } from './ui/label'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from './ui/select'

const initialState: ProfileActionState = {}

export function ProfileForm({ profile }: { profile: ProfileRecord | null }) {
    const [state, formAction, isPending] = useActionState(upsertProfileAction, initialState)

    const knownGender =
        profile?.gender && (GENDER_OPTIONS as readonly string[]).includes(profile.gender)
            ? profile.gender
            : profile?.gender
                ? 'Autre'
                : ''

    const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url ?? PRESET_AVATARS[0].url)
    const [genderChoice, setGenderChoice] = useState(knownGender)
    const [genderCustom, setGenderCustom] = useState(
        knownGender === 'Autre' ? (profile?.gender ?? '') : ''
    )
    const [uploading, setUploading] = useState(false)
    const [uploadError, setUploadError] = useState<string | null>(null)

    async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return

        setUploadError(null)
        setUploading(true)
        try {
            const publicUrl = await uploadAvatar(file)
            setAvatarUrl(publicUrl)
        } catch (err) {
            setUploadError(err instanceof Error ? err.message : "Échec de l'upload.")
        } finally {
            setUploading(false)
        }
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Modifier mon profil</CardTitle>
            </CardHeader>
            <CardContent>
                <form action={formAction} className="space-y-5">
                    <div className="space-y-2">
                        <Label htmlFor="username">Pseudo *</Label>
                        <Input
                            id="username"
                            name="username"
                            required
                            minLength={2}
                            maxLength={30}
                            defaultValue={profile?.username ?? ''}
                            placeholder="Ex. psychoniac"
                        />
                    </div>

                    <div className="space-y-3">
                        <Label>Avatar *</Label>
                        <input type="hidden" name="avatar_url" value={avatarUrl} />

                        <div className="flex flex-wrap gap-2">
                            {PRESET_AVATARS.map((preset) => (
                                <button
                                    key={preset.url}
                                    type="button"
                                    onClick={() => setAvatarUrl(preset.url)}
                                    className={`overflow-hidden rounded-full border-2 p-0.5 ${avatarUrl === preset.url ? 'border-primary' : 'border-transparent'
                                        }`}
                                >
                                    <img
                                        src={preset.url}
                                        alt={preset.label}
                                        className="h-12 w-12 rounded-full object-cover"
                                    />
                                </button>
                            ))}
                        </div>

                        <Input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/avif"
                            onChange={handleAvatarUpload}
                            disabled={uploading || isPending}
                        />
                        {uploading && <p className="text-xs text-muted-foreground">Upload en cours...</p>}
                        {uploadError && <p className="text-xs text-red-600">{uploadError}</p>}
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="age">Âge (optionnel)</Label>
                            <Input
                                id="age"
                                name="age"
                                type="number"
                                min={13}
                                max={120}
                                defaultValue={profile?.age ?? ''}
                                placeholder="Ex. 34"
                            />
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="gender_choice">Genre (optionnel)</Label>
                            <input type="hidden" name="gender_choice" value={genderChoice} />
                            <Select value={genderChoice} onValueChange={(v) => setGenderChoice(v ?? '')}>
                                <SelectTrigger id="gender_choice">
                                    <SelectValue placeholder="Choisir une option" />
                                </SelectTrigger>
                                <SelectContent>
                                    {GENDER_OPTIONS.map((option) => (
                                        <SelectItem key={option} value={option}>
                                            {option}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    {genderChoice === 'Autre' && (
                        <div className="space-y-2">
                            <Label htmlFor="gender_custom">Préciser votre genre</Label>
                            <Input
                                id="gender_custom"
                                name="gender_custom"
                                value={genderCustom}
                                onChange={(e) => setGenderCustom(e.target.value)}
                                placeholder="Votre identité de genre"
                            />
                        </div>
                    )}

                    <div className="space-y-2">
                        <Label htmlFor="hobbies">Hobbies (optionnel, séparés par des virgules)</Label>
                        <Input
                            id="hobbies"
                            name="hobbies"
                            defaultValue={profile?.hobbies?.join(', ') ?? ''}
                            placeholder="Ex. lecture, photo, code, rando"
                        />
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="mantra">Mantra (optionnel)</Label>
                        <Input
                            id="mantra"
                            name="mantra"
                            maxLength={160}
                            defaultValue={profile?.mantra ?? ''}
                            placeholder="Une phrase qui vous guide"
                        />
                    </div>

                    {state.error && <p className="text-sm text-red-600">{state.error}</p>}
                    {state.success && <p className="text-sm text-emerald-600">{state.success}</p>}

                    <Button type="submit" disabled={uploading || isPending}>
                        {isPending ? 'Enregistrement...' : 'Enregistrer le profil'}
                    </Button>
                </form>
            </CardContent>
        </Card>
    )
}