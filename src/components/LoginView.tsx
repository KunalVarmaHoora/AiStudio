import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { AuthUser } from '../types/audit';

interface LoginViewProps {
  onAuthenticated: (user: AuthUser, token: string) => void;
}

export function LoginView({ onAuthenticated }: LoginViewProps) {
  const [checking, setChecking] = useState(true);
  const [setupMode, setSetupMode] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api
      .authStatus()
      .then((status) => {
        if (!active) return;
        setSetupMode(!status.hasAdmin && !status.envAdminConfigured);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to reach authentication server.');
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (setupMode) {
        const res = await api.setupAdmin({
          email: identifier.trim(),
          name: name.trim(),
          password,
        });
        onAuthenticated(res.user, res.token);
      } else {
        const res = await api.login({
          identifier: identifier.trim(),
          password,
        });
        onAuthenticated(res.user, res.token);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f5f5f5] p-4 text-black/[0.88]">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-[#001529] text-[17px] font-bold text-white">
            H
          </div>
          <span className="text-[24px] font-semibold tracking-tight text-[#001529]">Hoora</span>
        </div>

        <section className="ant-card p-6 sm:p-7">
          <div className="mb-5">
            <h1 className="m-0 text-[18px] font-semibold text-black/[0.88]">
              {checking
                ? 'Booking cancellation audit'
                : setupMode
                  ? 'Initial Admin setup'
                  : 'Sign in'}
            </h1>
            <p className="mt-1 text-[13px] text-black/[0.45]">
              {checking
                ? 'Checking server status…'
                : setupMode
                  ? 'Create the single Admin account for this workspace.'
                  : 'Enter your account credentials to access the audit dashboard.'}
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

          {checking ? (
            <div className="space-y-3 py-4">
              <div className="h-9 w-full animate-pulse rounded-[6px] bg-[#f0f0f0]" />
              <div className="h-9 w-full animate-pulse rounded-[6px] bg-[#f0f0f0]" />
              <div className="h-9 w-full animate-pulse rounded-[6px] bg-[#f0f0f0]" />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {setupMode && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="mb-1.5 block text-[12px] font-medium text-black/[0.65]"
                  >
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Admin name"
                    autoComplete="name"
                    className="ant-control h-9 w-full px-3 text-[14px]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-[12px] font-medium text-black/[0.65]"
                >
                  {setupMode ? 'Admin email address' : 'Email or username'}
                </label>
                <input
                  id="auth-email"
                  type={setupMode ? 'email' : 'text'}
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={setupMode ? 'name@company.com' : 'name@company.com or username'}
                  autoComplete="username"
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
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={setupMode ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={setupMode ? 'Minimum 8 characters' : 'Enter password'}
                  autoComplete={setupMode ? 'new-password' : 'current-password'}
                  className="ant-control h-9 w-full px-3 text-[14px]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="h-9 w-full rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 text-[14px] font-medium text-white shadow-[0_2px_0_rgba(5,145,255,0.1)] transition-colors hover:border-[#4096ff] hover:bg-[#4096ff] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting
                  ? setupMode
                    ? 'Creating Admin…'
                    : 'Signing in…'
                  : setupMode
                    ? 'Create Admin account'
                    : 'Sign in'}
              </button>
            </form>
          )}
        </section>

        <p className="mt-4 text-center text-[12px] text-black/[0.45]">
          Booking cancellation audit · Role-based access control
        </p>
      </div>
    </div>
  );
}
