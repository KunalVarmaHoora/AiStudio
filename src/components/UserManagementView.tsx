import { Eye, EyeOff, KeyRound, UserPlus, X } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  createNormalUser,
  listUsers,
  resetUserPassword,
  setUserStatus,
  updateUserAccount,
} from '../lib/authStore';
import { formatIstDateTime } from '../lib/dateUtils';
import { getRoleLabel } from '../lib/permissions';
import type { AuthUser, UserAccountStatus } from '../types/audit';

interface UserManagementViewProps {
  currentUser: AuthUser;
  onCurrentUserUpdated: (user: AuthUser) => void;
  onCurrentSessionInvalidated: () => void;
}

export function UserManagementView({
  currentUser,
  onCurrentUserUpdated,
  onCurrentSessionInvalidated,
}: UserManagementViewProps) {
  const [users, setUsers] = useState<AuthUser[]>(() => listUsers());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [resetUser, setResetUser] = useState<AuthUser | null>(null);

  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formConfirmPassword, setFormConfirmPassword] = useState('');
  const [formStatus, setFormStatus] = useState<UserAccountStatus>('active');
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const refreshUsers = useCallback(() => {
    setUsers(listUsers());
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        setCreateOpen(false);
        setEditingUser(null);
        setResetUser(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [submitting]);

  const openCreateModal = () => {
    setFormName('');
    setFormEmail('');
    setFormPassword('');
    setFormConfirmPassword('');
    setFormStatus('active');
    setShowPwd(false);
    setShowConfirmPwd(false);
    setModalError('');
    setCreateOpen(true);
  };

  const openEditModal = (user: AuthUser) => {
    setFormName(user.fullName);
    setFormEmail(user.email);
    setFormStatus(user.status);
    setModalError('');
    setEditingUser(user);
  };

  const openResetModal = (user: AuthUser) => {
    setFormPassword('');
    setFormConfirmPassword('');
    setShowPwd(false);
    setShowConfirmPwd(false);
    setModalError('');
    setResetUser(user);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setModalError('');
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const created = await createNormalUser({
        fullName: formName,
        email: formEmail,
        password: formPassword,
        confirmPassword: formConfirmPassword,
        status: formStatus,
      });
      refreshUsers();
      setCreateOpen(false);
      setNotice(`Normal User "${created.fullName}" created successfully.`);
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Unable to create user.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setModalError('');
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const updated = updateUserAccount({
        id: editingUser.id,
        fullName: formName,
        email: formEmail,
        status: editingUser.role === 'admin' ? 'active' : formStatus,
      });
      refreshUsers();
      if (updated.id === currentUser.id) {
        onCurrentUserUpdated(updated);
      }
      setEditingUser(null);
      setNotice(`Account "${updated.fullName}" updated.`);
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Unable to update user.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = (user: AuthUser) => {
    if (user.role === 'admin') return;
    setError('');
    setNotice('');
    try {
      const nextStatus: UserAccountStatus = user.status === 'active' ? 'inactive' : 'active';
      const updated = setUserStatus(user.id, nextStatus);
      refreshUsers();
      setNotice(
        updated.status === 'active'
          ? `Activated "${updated.fullName}".`
          : `Deactivated "${updated.fullName}" and invalidated their active sessions.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update account status.');
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    setModalError('');
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const result = await resetUserPassword({
        id: resetUser.id,
        password: formPassword,
        confirmPassword: formConfirmPassword,
      });
      refreshUsers();
      setResetUser(null);
      if (result.invalidatedCurrentSession) {
        onCurrentSessionInvalidated();
        return;
      }
      setNotice(
        `Password reset for "${result.user.fullName}". Any previous sessions for this user have been invalidated.`,
      );
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[8px] border border-[#ffe58f] bg-[#fffbe6] px-4 py-2.5 text-[12px] text-[#ad6800]">
        Temporary browser-local mode: user accounts created here exist only in this browser and site origin, and do not sync automatically to other devices.
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-[8px] border border-[#ffccc7] bg-[#fff2f0] px-4 py-3 text-[13px] text-[#cf1322]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[#b7eb8f] bg-[#f6ffed] px-4 py-3 text-[13px] text-[#237804]">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="text-[12px] font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <section className="ant-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0f0] px-5 py-3.5">
          <div>
            <h2 className="m-0 text-[15px] font-semibold text-black/[0.88]">User Management</h2>
            <small className="text-[12px] text-black/[0.45]">
              One Admin account is enforced. Create and manage individual Normal User accounts.
            </small>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 text-[13px] font-medium text-white transition-colors hover:border-[#4096ff] hover:bg-[#4096ff]"
          >
            <UserPlus className="h-4 w-4" />
            Create User
          </button>
        </div>

        <div className="audit-scroll overflow-x-auto">
          <table className="w-full min-w-[820px] border-separate border-spacing-0 text-left text-[13px]">
            <thead>
              <tr>
                <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-[12px] font-semibold text-black/[0.88]">
                  Full Name
                </th>
                <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-[12px] font-semibold text-black/[0.88]">
                  Email Address
                </th>
                <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-[12px] font-semibold text-black/[0.88]">
                  Role
                </th>
                <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-[12px] font-semibold text-black/[0.88]">
                  Account Status
                </th>
                <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-[12px] font-semibold text-black/[0.88]">
                  Created At
                </th>
                <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-[12px] font-semibold text-black/[0.88]">
                  Last Login
                </th>
                <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-right text-[12px] font-semibold text-black/[0.88]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[13px] text-black/[0.45]">
                    No accounts found.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-[#fafafa]">
                    <td className="border-b border-[#f0f0f0] px-4 py-3 font-medium text-black/[0.88]">
                      {u.fullName}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-3 text-black/[0.75]">
                      {u.email}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-3">
                      <span
                        className={`inline-flex rounded-[4px] border px-2 py-0.5 text-[11px] font-medium ${
                          u.role === 'admin'
                            ? 'border-[#91caff] bg-[#e6f4ff] text-[#0958d9]'
                            : 'border-[#d9d9d9] bg-[#fafafa] text-black/[0.72]'
                        }`}
                      >
                        {getRoleLabel(u.role)}
                      </span>
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-3">
                      <span
                        className={`inline-flex rounded-[4px] border px-2 py-0.5 text-[11px] font-medium ${
                          u.status === 'active'
                            ? 'border-[#b7eb8f] bg-[#f6ffed] text-[#237804]'
                            : 'border-[#ffccc7] bg-[#fff2f0] text-[#cf1322]'
                        }`}
                      >
                        {u.status === 'active' ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-3 text-[12px] text-black/[0.65]">
                      {formatIstDateTime(u.createdAt)}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-3 text-[12px] text-black/[0.65]">
                      {u.lastLoginAt ? formatIstDateTime(u.lastLoginAt) : 'Never'}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="ant-control !h-7 px-2.5 text-[12px]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => openResetModal(u)}
                          className="ant-control inline-flex !h-7 items-center gap-1 px-2.5 text-[12px]"
                        >
                          <KeyRound className="h-3 w-3" />
                          Reset Password
                        </button>
                        {u.role !== 'admin' && (
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(u)}
                            className={`h-7 rounded-[6px] border px-2.5 text-[12px] font-medium transition-colors ${
                              u.status === 'active'
                                ? 'border-[#ffccc7] bg-white text-[#cf1322] hover:bg-[#fff2f0]'
                                : 'border-[#b7eb8f] bg-white text-[#237804] hover:bg-[#f6ffed]'
                            }`}
                          >
                            {u.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setCreateOpen(false);
          }}
        >
          <form
            onSubmit={(e) => void handleCreate(e)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-user-title"
            className="w-full max-w-md rounded-[8px] border border-[#f0f0f0] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="create-user-title" className="text-[16px] font-semibold text-black/[0.88]">
                  Create User
                </h3>
                <p className="mt-1 text-[12px] text-black/[0.45]">
                  Add an individual Normal User account for this browser workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="flex h-7 w-7 items-center justify-center rounded text-black/[0.45] hover:bg-[#f5f5f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-3 rounded-[6px] border border-[#ffccc7] bg-[#fff2f0] px-3 py-2 text-[12px] text-[#cf1322]"
              >
                {modalError}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Full Name
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Enter full name"
                  className="ant-control h-9 px-3 text-[13px] font-normal"
                />
              </label>

              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Email Address
                <input
                  type="email"
                  required
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="user@company.com"
                  className="ant-control h-9 px-3 text-[13px] font-normal"
                />
              </label>

              <div className="grid gap-1 text-xs font-medium text-black/[0.65]">
                <span>Password</span>
                <div className="relative">
                  <input
                    type={showPwd ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    placeholder="Min 8 chars, letters & numbers"
                    className="ant-control h-9 w-full px-3 pr-9 text-[13px] font-normal"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((p) => !p)}
                    aria-label={showPwd ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-black/[0.45] hover:text-black/[0.78]"
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="grid gap-1 text-xs font-medium text-black/[0.65]">
                <span>Confirm Password</span>
                <div className="relative">
                  <input
                    type={showConfirmPwd ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={formConfirmPassword}
                    onChange={(e) => setFormConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="ant-control h-9 w-full px-3 pr-9 text-[13px] font-normal"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPwd((p) => !p)}
                    aria-label={showConfirmPwd ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-black/[0.45] hover:text-black/[0.78]"
                  >
                    {showConfirmPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                  Role
                  <input
                    type="text"
                    readOnly
                    value="Normal User"
                    className="ant-control h-9 bg-[#fafafa] px-3 text-[13px] font-normal text-black/[0.55]"
                  />
                </label>

                <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                  Account Status
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as UserAccountStatus)}
                    className="ant-control h-9 px-3 text-[13px] font-normal"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setCreateOpen(false)}
                className="ant-control h-9 px-4 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 rounded-[6px] bg-[#1677ff] px-4 text-[13px] font-medium text-white hover:bg-[#4096ff] disabled:opacity-50"
              >
                {submitting ? 'Creating…' : 'Create User'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setEditingUser(null);
          }}
        >
          <form
            onSubmit={handleEdit}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-user-title"
            className="w-full max-w-md rounded-[8px] border border-[#f0f0f0] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 id="edit-user-title" className="text-[16px] font-semibold text-black/[0.88]">
                Edit User
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                aria-label="Close modal"
                className="flex h-7 w-7 items-center justify-center rounded text-black/[0.45] hover:bg-[#f5f5f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-3 rounded-[6px] border border-[#ffccc7] bg-[#fff2f0] px-3 py-2 text-[12px] text-[#cf1322]"
              >
                {modalError}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Full Name
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="ant-control h-9 px-3 text-[13px] font-normal"
                />
              </label>

              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Email Address
                <input
                  type="email"
                  required
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  className="ant-control h-9 px-3 text-[13px] font-normal"
                />
              </label>

              {editingUser.role !== 'admin' && (
                <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                  Account Status
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as UserAccountStatus)}
                    className="ant-control h-9 px-3 text-[13px] font-normal"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </label>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setEditingUser(null)}
                className="ant-control h-9 px-4 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 rounded-[6px] bg-[#1677ff] px-4 text-[13px] font-medium text-white hover:bg-[#4096ff] disabled:opacity-50"
              >
                {submitting ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {resetUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setResetUser(null);
          }}
        >
          <form
            onSubmit={(e) => void handleResetPassword(e)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-pwd-title"
            className="w-full max-w-sm rounded-[8px] border border-[#f0f0f0] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="reset-pwd-title" className="text-[16px] font-semibold text-black/[0.88]">
                  Reset Password
                </h3>
                <p className="mt-1 text-[12px] text-black/[0.45]">
                  Set a new password for {resetUser.fullName}. Existing sessions will be invalidated.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetUser(null)}
                aria-label="Close modal"
                className="flex h-7 w-7 items-center justify-center rounded text-black/[0.45] hover:bg-[#f5f5f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-3 rounded-[6px] border border-[#ffccc7] bg-[#fff2f0] px-3 py-2 text-[12px] text-[#cf1322]"
              >
                {modalError}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div className="grid gap-1 text-xs font-medium text-black/[0.65]">
                <span>New Password</span>
                <div className="relative">
                  <input
                    type={showPwd ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    placeholder="Min 8 chars, letters & numbers"
                    className="ant-control h-9 w-full px-3 pr-9 text-[13px] font-normal"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((p) => !p)}
                    aria-label={showPwd ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-black/[0.45] hover:text-black/[0.78]"
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="grid gap-1 text-xs font-medium text-black/[0.65]">
                <span>Confirm New Password</span>
                <div className="relative">
                  <input
                    type={showConfirmPwd ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={formConfirmPassword}
                    onChange={(e) => setFormConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="ant-control h-9 w-full px-3 pr-9 text-[13px] font-normal"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPwd((p) => !p)}
                    aria-label={showConfirmPwd ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-black/[0.45] hover:text-black/[0.78]"
                  >
                    {showConfirmPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setResetUser(null)}
                className="ant-control h-9 px-4 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 rounded-[6px] bg-[#1677ff] px-4 text-[13px] font-medium text-white hover:bg-[#4096ff] disabled:opacity-50"
              >
                {submitting ? 'Resetting…' : 'Reset Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
