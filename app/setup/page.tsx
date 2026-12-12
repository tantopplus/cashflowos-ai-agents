import Link from 'next/link'
import AuthForm from '@/app/_components/AuthForm'
import { setupOwner } from '@/app/auth-actions'
import { ownerExists } from '@/lib/auth'

export const dynamic = 'force-dynamic'

// One-time screen: creates the single owner account. Proves it's you with the old
// shared passcode. Once the owner exists this page only points to Sign in, and the
// passcode no longer opens anything.
export default async function Setup() {
  if (await ownerExists()) {
    return (
      <div className="login-wrap">
        <div className="login-card">
          <h1 className="auth-title">Already set up</h1>
          <p className="auth-sub">The owner account exists. <Link href="/login">Sign in</Link></p>
        </div>
      </div>
    )
  }
  return (
    <AuthForm
      title="Set up your owner account"
      subtitle="One time only. Enter your old app passcode to prove it's you, then choose the username and password you'll use from now on. After this, the passcode stops working."
      fields={[
        { name: 'passcode', label: 'Old app passcode', type: 'password', autoComplete: 'off' },
        { name: 'name', label: 'Your name', autoComplete: 'name' },
        { name: 'username', label: 'Choose a username', autoComplete: 'username', hint: '3–30 characters: letters, numbers, dot, dash or underscore.' },
        { name: 'password', label: 'Choose a password', type: 'password', autoComplete: 'new-password', hint: 'At least 8 characters.' },
      ]}
      confirmField="password"
      submitLabel="Create owner account"
      action={setupOwner}
    />
  )
}
