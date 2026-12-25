import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { AuthUser } from '../types/audit';

interface LoginViewProps {
  onAuthenticated: (user: AuthUser, token: string) => void;
}

export function LoginView({ onAuthenticated }: LoginViewProps) {
  const [checking, setChecking] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [setupMode, setSetupMode] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const checkServerStatus = useCallback(async () => {
    setChecking(true);
    setStatusError('');
    setError('');
    try {
      const status = await api.authStatus();
      setSetupMode(!status.hasAdmin && !status.envAdminConfigured);
    } catch (err: unknown) {
      setSetupMode(false);
      setStatusError(
        err instanceof Error
          ? err.message
          : 'Unable to reach authentication server or database.',
      );
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkServerStatus();
  }, [checkServerStatus]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier) {
      setError('Email or username is required.');
      return;
    }

    if (setupMode) {
      const trimmedName = name.trim();
      if (!trimmedName) {
        setError('Full name is required.');
        return;
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError('Password must be at least 8 characters and include both letters and numbers.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Password and Confirm Password do not match.');
        return;
      }

      setSubmitting(true);
      try {
        const res = await api.setupAdmin({
          identifier: trimmedIdentifier,
          name: trimmedName,
          password,
          confirmPassword,
        });
        onAuthenticated(res.user, res.token);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to complete Admin setup.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.login({
        identifier: trimmedIdentifier,
        password,
      });
      onAuthenticated(res.user, res.token);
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
                : statusError
                  ? 'Connection error'
                  : setupMode
                    ? 'Initial Admin setup'
                    : 'Sign in'}
            </h1>
            <p className="mt-1 text-[13px] text-black/[0.45]">
              {checking
                ? 'Checking server and database status…'
                : statusError
                  ? 'Could not verify Admin account status from the backend database.'
                  : setupMode
                    ? 'No Admin account exists yet. Create the single Admin account for this workspace.'
                    : 'Enter your account credentials to access the audit dashboard.'}
            </p>
          </div>

          {(statusError || error) && (
            <div
              role="alert"
              className="mb-4 rounded-[6px] border border-[#ffccc7] bg-[#fff2f0] px-3 py-2.5 text-[13px] text-[#cf1322]"
            >
              {statusError || error}
            </div>
          )}

          {checking ? (
            <div className="space-y-3 py-4">
              <div className="h-9 w-full animate-pulse rounded-[6px] bg-[#f0f0f0]" />
              <div className="h-9 w-full animate-pulse rounded-[6px] bg-[#f0f0f0]" />
              <div className="h-9 w-full animate-pulse rounded-[6px] bg-[#f0f0f0]" />
            </div>
          ) : statusError ? (
            <button
              type="button"
              onClick={() => void checkServerStatus()}
              className="h-9 w-full rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 text-[14px] font-medium text-white transition-colors hover:border-[#4096ff] hover:bg-[#4096ff]"
            >
              Retry connection
            </button>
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
                    placeholder="Admin full name"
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
                  Email or username
                </label>
                <input
                  id="auth-email"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="name@company.com or username"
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
                  placeholder={
                    setupMode
                      ? 'Min 8 chars, include letters & numbers'
                      : 'Enter password'
                  }
                  autoComplete={setupMode ? 'new-password' : 'current-password'}
                  className="ant-control h-9 w-full px-3 text-[14px]"
                />
              </div>

              {setupMode && (
                <div>
                  <label
                    htmlFor="auth-confirm-password"
                    className="mb-1.5 block text-[12px] font-medium text-black/[0.65]"
                  >
                    Confirm password
                  </label>
                  <input
                    id="auth-confirm-password"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    className="ant-control h-9 w-full px-3 text-[14px]"
                  />
                </div>
              )}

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
