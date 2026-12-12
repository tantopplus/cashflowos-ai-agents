import { redirect } from 'next/navigation'
import AuthForm from '@/app/_components/AuthForm'
import { changePassword } from '@/app/auth-actions'
import { getCurrentUser } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function Account({ searchParams }: { searchParams: Promise<{ force?: string }> }) {
  const me = await getCurrentUser()
  if (!me) redirect('/login')
  const forced = me.must_change_password || (await searchParams).force === '1'
  return (
    <AuthForm
      title={forced ? 'Choose your own password' : 'Change your password'}
      subtitle={
        forced
          ? `Hi ${me.display_name} — you signed in with a temporary password. Pick your own before you continue.`
          : `Signed in as ${me.display_name} (${me.username}). Changing it signs you out on your other devices.`
      }
      fields={[
        { name: 'current', label: forced ? 'Temporary password' : 'Current password', type: 'password', autoComplete: 'current-password' },
        { name: 'next', label: 'New password', type: 'password', autoComplete: 'new-password', hint: 'At least 8 characters.' },
      ]}
      confirmField="next"
      submitLabel="Save new password"
      action={changePassword}
      footer={forced ? null : <a href="/">Back to the office</a>}
    />
  )
}
