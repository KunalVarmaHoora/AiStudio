import { KeyRound, UserPlus, X } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatIstDateTime } from '../lib/dateUtils';
import type { UserAccount } from '../types/audit';

export function UserManagementView() {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [resetUser, setResetUser] = useState<UserAccount | null>(null);

  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formActive, setFormActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getUsers();
      setUsers(res.users);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const openCreateModal = () => {
    setFormName('');
    setFormEmail('');
    setFormUsername('');
    setFormPassword('');
    setFormActive(true);
    setCreateOpen(true);
  };

  const openEditModal = (user: UserAccount) => {
    setFormName(user.name);
    setFormEmail(user.email);
    setFormUsername(user.username || '');
    setFormActive(user.isActive);
    setEditingUser(user);
  };

  const openResetModal = (user: UserAccount) => {
    setFormPassword('');
    setResetUser(user);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const res = await api.createUser({
        name: formName.trim(),
        email: formEmail.trim() || undefined,
        username: formUsername.trim() || undefined,
        password: formPassword,
        isActive: formActive,
      });
      setUsers((prev) => [res.user, ...prev]);
      setCreateOpen(false);
      setNotice(`Audit User "${res.user.name}" created.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const res = await api.updateUser(editingUser.id, {
        name: formName.trim(),
        email: formEmail.trim(),
        username: formUsername.trim(),
        isActive: editingUser.role === 'admin' ? true : formActive,
      });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setEditingUser(null);
      setNotice(`Updated account "${res.user.name}".`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update user.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (user: UserAccount) => {
    if (user.role === 'admin') return;
    setError('');
    setNotice('');
    try {
      const res = await api.updateUser(user.id, { isActive: !user.isActive });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setNotice(
        res.user.isActive
          ? `Activated "${res.user.name}".`
          : `Deactivated "${res.user.name}" and revoked active sessions.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to change user status.');
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      await api.resetUserPassword(resetUser.id, formPassword);
      setResetUser(null);
      setFormPassword('');
      setNotice(`Password reset for "${resetUser.name}". Existing sessions were invalidated.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-[8px] border border-[#ffccc7] bg-[#fff2f0] px-4 py-3 text-[13px] text-[#cf1322]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-[8px] border border-[#b7eb8f] bg-[#f6ffed] px-4 py-3 text-[13px] text-[#237804]">
          {notice}
        </div>
      )}

      <section className="ant-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0f0] px-5 py-3.5">
          <div>
            <h2 className="m-0 text-[15px] font-semibold text-black/[0.88]">
              Audit user accounts
            </h2>
            <small className="text-[12px] text-black/[0.45]">
              Create and manage individual Audit Users. One primary Admin account is enforced.
            </small>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 text-[13px] font-medium text-white transition-colors hover:border-[#4096ff] hover:bg-[#4096ff]"
          >
            <UserPlus className="h-4 w-4" />
            Create Audit User
          </button>
        </div>

        <div className="audit-scroll overflow-x-auto">
          <table className="w-full min-w-[780px] border-separate border-spacing-0 text-left text-[13px]">
            <thead>
              <tr>
                <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-[12px] font-semibold text-black/[0.88]">
                  User Name
                </th>
                <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-[12px] font-semibold text-black/[0.88]">
                  Email / Username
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
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[13px] text-black/[0.45]">
                    Loading users…
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[13px] text-black/[0.45]">
                    No users found.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-[#fafafa]">
                    <td className="border-b border-[#f0f0f0] px-4 py-3 font-medium text-black/[0.88]">
                      {u.name}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-3 text-black/[0.75]">
                      <div>{u.email}</div>
                      {u.username && (
                        <div className="font-mono text-[11px] text-black/[0.45]">@{u.username}</div>
                      )}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-3">
                      <span
                        className={`inline-flex rounded-[4px] border px-2 py-0.5 text-[11px] font-medium ${
                          u.role === 'admin'
                            ? 'border-[#91caff] bg-[#e6f4ff] text-[#0958d9]'
                            : 'border-[#d9d9d9] bg-[#fafafa] text-black/[0.72]'
                        }`}
                      >
                        {u.role === 'admin' ? 'Admin' : 'Audit User'}
                      </span>
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-3">
                      <span
                        className={`inline-flex rounded-[4px] border px-2 py-0.5 text-[11px] font-medium ${
                          u.isActive
                            ? 'border-[#b7eb8f] bg-[#f6ffed] text-[#237804]'
                            : 'border-[#ffccc7] bg-[#fff2f0] text-[#cf1322]'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Inactive'}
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
                          Reset password
                        </button>
                        {u.role !== 'admin' && (
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(u)}
                            className={`h-7 rounded-[6px] border px-2.5 text-[12px] font-medium transition-colors ${
                              u.isActive
                                ? 'border-[#ffccc7] bg-white text-[#cf1322] hover:bg-[#fff2f0]'
                                : 'border-[#b7eb8f] bg-white text-[#237804] hover:bg-[#f6ffed]'
                            }`}
                          >
                            {u.isActive ? 'Deactivate' : 'Activate'}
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
            onSubmit={handleCreate}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-[8px] border border-[#f0f0f0] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-semibold text-black/[0.88]">Create Audit User</h3>
                <p className="mt-1 text-[12px] text-black/[0.45]">
                  Audit Users can audit records and create custom columns, but cannot export CSV or access Admin settings.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded text-black/[0.45] hover:bg-[#f5f5f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Full Name *
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Riya Sharma"
                  className="ant-control px-3 text-[13px]"
                />
              </label>
              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Email Address (or provide Username below)
                <input
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="riya@hoora.in"
                  className="ant-control px-3 text-[13px]"
                />
              </label>
              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Username (optional)
                <input
                  type="text"
                  value={formUsername}
                  onChange={(e) => setFormUsername(e.target.value)}
                  placeholder="riya.sharma"
                  className="ant-control px-3 text-[13px]"
                />
              </label>
              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Initial Password (min 8 characters) *
                <input
                  type="password"
                  required
                  minLength={8}
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="ant-control px-3 text-[13px]"
                />
              </label>
              <label className="flex items-center gap-2 pt-1 text-xs font-medium text-black/[0.75]">
                <input
                  type="checkbox"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                  className="h-4 w-4 accent-[#1677ff]"
                />
                Account Active
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="ant-control px-4 text-[13px]"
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
            className="w-full max-w-md rounded-[8px] border border-[#f0f0f0] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-[16px] font-semibold text-black/[0.88]">Edit user</h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="flex h-7 w-7 items-center justify-center rounded text-black/[0.45] hover:bg-[#f5f5f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Full Name *
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="ant-control px-3 text-[13px]"
                />
              </label>
              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Email Address *
                <input
                  type="email"
                  required
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  className="ant-control px-3 text-[13px]"
                />
              </label>
              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Username
                <input
                  type="text"
                  value={formUsername}
                  onChange={(e) => setFormUsername(e.target.value)}
                  className="ant-control px-3 text-[13px]"
                />
              </label>
              {editingUser.role !== 'admin' && (
                <label className="flex items-center gap-2 pt-1 text-xs font-medium text-black/[0.75]">
                  <input
                    type="checkbox"
                    checked={formActive}
                    onChange={(e) => setFormActive(e.target.checked)}
                    className="h-4 w-4 accent-[#1677ff]"
                  />
                  Account Active
                </label>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="ant-control px-4 text-[13px]"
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
            onSubmit={handleResetPassword}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-[8px] border border-[#f0f0f0] bg-white p-6 shadow-xl"
          >
            <h3 className="text-[16px] font-semibold text-black/[0.88]">
              Reset password for {resetUser.name}
            </h3>
            <p className="mt-1 text-[12px] text-black/[0.45]">
              All existing sessions for this user will be invalidated.
            </p>
            <label className="mt-4 grid gap-1 text-xs font-medium text-black/[0.65]">
              New Password (min 8 characters) *
              <input
                type="password"
                required
                minLength={8}
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                placeholder="Enter new password"
                className="ant-control px-3 text-[13px]"
              />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetUser(null)}
                className="ant-control px-4 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || formPassword.length < 8}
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

