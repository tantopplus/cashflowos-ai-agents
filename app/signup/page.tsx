import Link from 'next/link'
import { redirect } from 'next/navigation'
import AuthForm from '@/app/_components/AuthForm'
import { signUp } from '@/app/auth-actions'
import { getCurrentUser } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function SignUp() {
  if (await getCurrentUser()) redirect('/')
  return (
    <AuthForm
      title="Create your account"
      subtitle="The owner approves every new account and chooses which parts of the office you can use."
      fields={[
        { name: 'name', label: 'Your name', autoComplete: 'name' },
        { name: 'username', label: 'Username', autoComplete: 'username', hint: '3–30 characters: letters, numbers, dot, dash or underscore.' },
        { name: 'password', label: 'Password', type: 'password', autoComplete: 'new-password', hint: 'At least 8 characters.' },
      ]}
      confirmField="password"
      submitLabel="Create account"
      action={signUp}
      footer={<>Already have an account? <Link href="/login">Sign in</Link></>}
    />
  )
}
