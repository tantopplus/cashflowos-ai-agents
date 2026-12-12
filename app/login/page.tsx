import Link from 'next/link'
import { redirect } from 'next/navigation'
import AuthForm from '@/app/_components/AuthForm'
import { signIn } from '@/app/auth-actions'
import { getCurrentUser, ownerExists } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function Login() {
  if (await getCurrentUser()) redirect('/')
  if (!(await ownerExists())) redirect('/setup')
  return (
    <AuthForm
      title="Sign in"
      subtitle="Use the username and password you created."
      fields={[
        { name: 'username', label: 'Username', autoComplete: 'username' },
        { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' },
      ]}
      submitLabel="Sign in"
      action={signIn}
      footer={
        <>
          New here? <Link href="/signup">Create an account</Link>
          <br />
          <span className="auth-muted">Forgot your password? Ask the owner to reset it.</span>
        </>
      }
    />
  )
}
