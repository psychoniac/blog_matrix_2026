// app/profil/page.tsx
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { Badge } from '../components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { ProfileForm } from '../components/Profile_Form'
import type { ProfileRecord } from '@/lib/types/profile'

export default async function ProfilePage({
    searchParams,
}: {
    searchParams: Promise<{ onboarding?: string }>
}) {
    const { onboarding } = await searchParams
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        redirect('/login?next=%2Fprofil')
    }

    const { data: profile } = await supabase
        .from('profiles')
        .select('id, username, avatar_url, age, gender, hobbies, mantra, updated_at')
        .eq('id', user.id)
        .maybeSingle<ProfileRecord>()

    const isIncomplete = !profile?.username || !profile?.avatar_url

    return (
        <main className="mx-auto max-w-4xl space-y-8 px-6 py-10">
            <header className="space-y-1 border-b pb-5">
                <h1 className="text-3xl font-semibold tracking-tight">Mon profil</h1>
                <p className="text-sm text-muted-foreground">{user.email}</p>
                {(onboarding === '1' || isIncomplete) && (
                    <p className="pt-2 text-sm font-medium text-amber-600">
                        Complétez votre pseudo et votre avatar pour finaliser votre compte.
                    </p>
                )}
            </header>

            {/* Récapitulatif */}
            <Card>
                <CardHeader className="flex flex-row items-center gap-4">
                    {profile?.avatar_url ? (
                        <img
                            src={profile.avatar_url}
                            alt={profile.username ?? 'Avatar'}
                            className="h-16 w-16 rounded-full border object-cover"
                        />
                    ) : (
                        <div className="flex h-16 w-16 items-center justify-center rounded-full border bg-muted text-xs text-muted-foreground">
                            Avatar
                        </div>
                    )}
                    <div className="space-y-1">
                        <CardTitle>{profile?.username || 'Pseudo non défini'}</CardTitle>
                        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                            {profile?.age != null && <span>{profile.age} ans</span>}
                            {profile?.gender && <span>• {profile.gender}</span>}
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                    {profile?.mantra && (
                        <blockquote className="border-l-2 pl-3 italic text-muted-foreground">
                            « {profile.mantra} »
                        </blockquote>
                    )}
                    {!!profile?.hobbies?.length && (
                        <div className="flex flex-wrap gap-2">
                            {profile.hobbies.map((hobby) => (
                                <Badge key={hobby} variant="secondary">
                                    {hobby}
                                </Badge>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Formulaire de modification */}
            <ProfileForm profile={profile ?? null} />
        </main>
    )
}