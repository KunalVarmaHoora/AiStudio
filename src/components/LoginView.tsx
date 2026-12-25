import { Eye, EyeOff } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { hasAdminAccount, loginWithCredentials, setupInitialAdmin } from '../lib/authStore';
import type { AuthUser } from '../types/audit';

interface LoginViewProps {
  onAuthenticated: (user: AuthUser) => void;
}

export function LoginView({ onAuthenticated }: LoginViewProps) {
  const [setupMode, setSetupMode] = useState<boolean>(() => !hasAdminAccount());
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      if (setupMode) {
        if (hasAdminAccount()) {
          setSetupMode(false);
          throw new Error('An Admin account already exists. Please sign in.');
        }
        const admin = await setupInitialAdmin({
          fullName,
          email,
          password,
          confirmPassword,
          rememberMe,
        });
        onAuthenticated(admin);
      } else {
        const user = await loginWithCredentials({
          email,
          password,
          rememberMe,
        });
        onAuthenticated(user);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f5f5f5] p-4 text-black/[0.88]">
      <div className="w-full max-w-[410px]">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-[#001529] text-[17px] font-bold text-white">
            H
          </div>
          <span className="text-[24px] font-semibold tracking-tight text-[#001529]">Hoora</span>
        </div>

        <section className="ant-card p-6 sm:p-7">
          <div className="mb-5">
            <h1 className="m-0 text-[20px] font-semibold text-black/[0.88]">
              {setupMode ? 'Initial Admin Setup' : 'Welcome Back'}
            </h1>
            <p className="mt-1 text-[13px] text-black/[0.45]">
              {setupMode
                ? 'Set up the single Admin account for this browser workspace.'
                : 'Sign in with your email and password to access the cancellation audit dashboard.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-[6px] border border-[#ffccc7] bg-[#fff2f0] px-3 py-2.5 text-[13px] text-[#cf1322]"
            >
              {error}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {setupMode && (
              <div>
                <label
                  htmlFor="auth-full-name"
                  className="mb-1.5 block text-[12px] font-medium text-black/[0.65]"
                >
                  Full name
                </label>
                <input
                  id="auth-full-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="ant-control h-9 w-full px-3 text-[14px]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-[12px] font-medium text-black/[0.65]"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="ant-control h-9 w-full px-3 text-[14px]"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-[12px] font-medium text-black/[0.65]"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={setupMode ? 8 : 1}
                  autoComplete={setupMode ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    setupMode ? 'Min 8 chars, letters & numbers' : 'Enter your password'
                  }
                  className="ant-control h-9 w-full px-3 pr-10 text-[14px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-black/[0.45] hover:text-black/[0.78]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {setupMode && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="mb-1.5 block text-[12px] font-medium text-black/[0.65]"
                >
                  Confirm password
                </label>
                <div className="relative">
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className="ant-control h-9 w-full px-3 pr-10 text-[14px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-black/[0.45] hover:text-black/[0.78]"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-black/[0.68]">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded accent-[#1677ff]"
              />
              <span>Remember me</span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="h-9 w-full rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 text-[14px] font-medium text-white shadow-[0_2px_0_rgba(5,145,255,0.1)] transition-colors hover:border-[#4096ff] hover:bg-[#4096ff] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting
                ? setupMode
                  ? 'Creating Admin Account…'
                  : 'Signing in…'
                : setupMode
                  ? 'Create Admin Account'
                  : 'Log in'}
            </button>
          </form>
        </section>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-black/[0.45]">
          Local browser authentication · Accounts apply only to this browser and site origin.
        </p>
      </div>
    </div>
  );
}
