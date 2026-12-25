import type {
  AuthSession,
  AuthUser,
  LocalUserRecord,
  UserAccountStatus,
} from '../types/audit';

// Intentionally isolated from cancellation/audit localStorage keys so auth actions never affect audit data.
const AUTH_USERS_KEY = 'hoora_auth_users_v1';
const AUTH_SESSION_KEY = 'hoora_auth_session_v1';

const PBKDF2_ITERATIONS = 120_000;
const SALT_BYTES = 16;
const DERIVED_BITS = 256;
const SESSION_TTL_STANDARD_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function randomTokenHex(byteCount = 24): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function assertWebCrypto(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Secure browser cryptography (Web Crypto API) is required in this browser.');
  }
  return globalThis.crypto.subtle;
}

export async function derivePasswordHash(password: string): Promise<string> {
  const subtle = assertWebCrypto();
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const enc = new TextEncoder();
  const keyMaterial = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derived = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    DERIVED_BITS,
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
}

export async function verifyPasswordHash(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations <= 0 || !saltHex || !expectedHex) return false;

  const subtle = assertWebCrypto();
  const salt = hexToBytes(saltHex);
  const expected = hexToBytes(expectedHex);
  const enc = new TextEncoder();
  const keyMaterial = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derived = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    expected.length * 8,
  );
  return timingSafeEqualBytes(new Uint8Array(derived), expected);
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function validatePassword(password: string): string | null {
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include both letters and numbers.';
  }
  return null;
}

function toPublicUser(record: LocalUserRecord): AuthUser {
  return {
    id: record.id,
    fullName: record.fullName,
    email: record.email,
    role: record.role,
    status: record.status,
    createdAt: record.createdAt,
    lastLoginAt: record.lastLoginAt,
  };
}

function readUsers(): LocalUserRecord[] {
  try {
    const raw = localStorage.getItem(AUTH_USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as LocalUserRecord[]) : [];
  } catch {
    return [];
  }
}

function writeUsers(users: LocalUserRecord[]): void {
  localStorage.setItem(AUTH_USERS_KEY, JSON.stringify(users));
}

function readStoredSession(): { session: AuthSession; storage: 'local' | 'session' } | null {
  try {
    const fromSession = sessionStorage.getItem(AUTH_SESSION_KEY);
    if (fromSession) {
      return { session: JSON.parse(fromSession) as AuthSession, storage: 'session' };
    }
    const fromLocal = localStorage.getItem(AUTH_SESSION_KEY);
    if (fromLocal) {
      return { session: JSON.parse(fromLocal) as AuthSession, storage: 'local' };
    }
  } catch {
    return null;
  }
  return null;
}

function writeSession(session: AuthSession): void {
  if (session.rememberMe) {
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    sessionStorage.removeItem(AUTH_SESSION_KEY);
  } else {
    sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    localStorage.removeItem(AUTH_SESSION_KEY);
  }
}

export function clearStoredSession(): void {
  localStorage.removeItem(AUTH_SESSION_KEY);
  sessionStorage.removeItem(AUTH_SESSION_KEY);
}

function createSessionForUser(user: LocalUserRecord, rememberMe: boolean): AuthSession {
  const now = Date.now();
  const ttl = rememberMe ? SESSION_TTL_REMEMBER_MS : SESSION_TTL_STANDARD_MS;
  const session: AuthSession = {
    token: randomTokenHex(24),
    userId: user.id,
    sessionVersion: user.sessionVersion,
    rememberMe,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttl).toISOString(),
  };
  writeSession(session);
  return session;
}

function invalidateSessionIfMatches(userId: string): void {
  const current = readStoredSession();
  if (current && current.session.userId === userId) {
    clearStoredSession();
  }
}

export function hasAdminAccount(): boolean {
  return readUsers().some((u) => u.role === 'admin');
}

export function listUsers(): AuthUser[] {
  return readUsers()
    .sort((a, b) => {
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    })
    .map(toPublicUser);
}

export async function setupInitialAdmin(input: {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  rememberMe?: boolean;
}): Promise<AuthUser> {
  if (hasAdminAccount()) {
    throw new Error('An Admin account already exists in this browser.');
  }

  const fullName = input.fullName.trim();
  const email = normalizeEmail(input.email);
  if (!fullName) throw new Error('Full name is required.');
  if (!isValidEmail(email)) throw new Error('Please enter a valid email address.');

  const pwdErr = validatePassword(input.password);
  if (pwdErr) throw new Error(pwdErr);
  if (input.password !== input.confirmPassword) {
    throw new Error('Password and Confirm Password do not match.');
  }

  const now = new Date().toISOString();
  const passwordHash = await derivePasswordHash(input.password);
  const admin: LocalUserRecord = {
    id: `usr_${randomTokenHex(8)}`,
    fullName,
    email,
    role: 'admin',
    status: 'active',
    passwordHash,
    sessionVersion: 1,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
  };

  writeUsers([admin, ...readUsers().filter((u) => u.email !== email)]);
  createSessionForUser(admin, Boolean(input.rememberMe));
  return toPublicUser(admin);
}

export async function loginWithCredentials(input: {
  email: string;
  password: string;
  rememberMe: boolean;
}): Promise<AuthUser> {
  const email = normalizeEmail(input.email);
  const password = input.password;

  if (!email || !password) {
    throw new Error('Please enter both email address and password.');
  }

  const users = readUsers();
  const idx = users.findIndex((u) => normalizeEmail(u.email) === email);
  if (idx < 0) {
    throw new Error('Invalid email address or password.');
  }

  const user = users[idx];
  const valid = await verifyPasswordHash(password, user.passwordHash);
  if (!valid) {
    throw new Error('Invalid email address or password.');
  }

  if (user.status !== 'active') {
    throw new Error('Your account is deactivated. Please contact the Admin.');
  }

  const now = new Date().toISOString();
  const updated: LocalUserRecord = {
    ...user,
    lastLoginAt: now,
    updatedAt: now,
  };
  users[idx] = updated;
  writeUsers(users);
  createSessionForUser(updated, input.rememberMe);
  return toPublicUser(updated);
}

export function restoreSession(): AuthUser | null {
  const stored = readStoredSession();
  if (!stored) return null;

  const { session } = stored;
  const expiresMs = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    clearStoredSession();
    return null;
  }

  const user = readUsers().find((u) => u.id === session.userId);
  if (!user || user.status !== 'active' || user.sessionVersion !== session.sessionVersion) {
    clearStoredSession();
    return null;
  }

  return toPublicUser(user);
}

export function logoutCurrentUser(): void {
  clearStoredSession();
}

export async function createNormalUser(input: {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  status: UserAccountStatus;
}): Promise<AuthUser> {
  const fullName = input.fullName.trim();
  const email = normalizeEmail(input.email);
  if (!fullName) throw new Error('Full name is required.');
  if (!isValidEmail(email)) throw new Error('Please enter a valid email address.');

  const pwdErr = validatePassword(input.password);
  if (pwdErr) throw new Error(pwdErr);
  if (input.password !== input.confirmPassword) {
    throw new Error('Password and Confirm Password do not match.');
  }

  const users = readUsers();
  if (users.some((u) => normalizeEmail(u.email) === email)) {
    throw new Error('An account with this email address already exists.');
  }

  const now = new Date().toISOString();
  const passwordHash = await derivePasswordHash(input.password);
  const record: LocalUserRecord = {
    id: `usr_${randomTokenHex(8)}`,
    fullName,
    email,
    role: 'user', // Strictly Normal User; additional Admins are never allowed
    status: input.status === 'inactive' ? 'inactive' : 'active',
    passwordHash,
    sessionVersion: 1,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };

  writeUsers([record, ...users]);
  return toPublicUser(record);
}

export function updateUserAccount(input: {
  id: string;
  fullName: string;
  email: string;
  status: UserAccountStatus;
}): AuthUser {
  const fullName = input.fullName.trim();
  const email = normalizeEmail(input.email);
  if (!fullName) throw new Error('Full name is required.');
  if (!isValidEmail(email)) throw new Error('Please enter a valid email address.');

  const users = readUsers();
  const idx = users.findIndex((u) => u.id === input.id);
  if (idx < 0) throw new Error('User account not found.');

  const existing = users[idx];
  if (users.some((u) => u.id !== input.id && normalizeEmail(u.email) === email)) {
    throw new Error('Another account already uses this email address.');
  }

  if (existing.role === 'admin' && input.status !== 'active') {
    throw new Error('The single Admin account cannot be deactivated.');
  }

  const nextStatus: UserAccountStatus = existing.role === 'admin' ? 'active' : input.status;
  const statusBecameInactive = existing.status === 'active' && nextStatus === 'inactive';

  const updated: LocalUserRecord = {
    ...existing,
    fullName,
    email,
    status: nextStatus,
    sessionVersion: statusBecameInactive ? existing.sessionVersion + 1 : existing.sessionVersion,
    updatedAt: new Date().toISOString(),
  };

  users[idx] = updated;
  writeUsers(users);

  if (statusBecameInactive) {
    invalidateSessionIfMatches(updated.id);
  }
  return toPublicUser(updated);
}

export function setUserStatus(id: string, status: UserAccountStatus): AuthUser {
  const users = readUsers();
  const user = users.find((u) => u.id === id);
  if (!user) throw new Error('User account not found.');
  return updateUserAccount({
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    status,
  });
}

export async function resetUserPassword(input: {
  id: string;
  password: string;
  confirmPassword: string;
}): Promise<{ user: AuthUser; invalidatedCurrentSession: boolean }> {
  const pwdErr = validatePassword(input.password);
  if (pwdErr) throw new Error(pwdErr);
  if (input.password !== input.confirmPassword) {
    throw new Error('New password and Confirm Password do not match.');
  }

  const users = readUsers();
  const idx = users.findIndex((u) => u.id === input.id);
  if (idx < 0) throw new Error('User account not found.');

  const existing = users[idx];
  const passwordHash = await derivePasswordHash(input.password);
  const updated: LocalUserRecord = {
    ...existing,
    passwordHash,
    sessionVersion: existing.sessionVersion + 1,
    updatedAt: new Date().toISOString(),
  };
  users[idx] = updated;
  writeUsers(users);

  const current = readStoredSession();
  const invalidatedCurrentSession = Boolean(current && current.session.userId === updated.id);
  if (invalidatedCurrentSession) {
    clearStoredSession();
  }

  return { user: toPublicUser(updated), invalidatedCurrentSession };
}
