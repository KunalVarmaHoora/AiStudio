import { ChevronDown, LogOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getRoleLabel } from '../lib/permissions';
import type { AuthUser } from '../types/audit';

interface UserProfileMenuProps {
  user: AuthUser;
  onLogout: () => void;
}

export function UserProfileMenu({ user, onLogout }: UserProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const initial = (user.fullName.trim()[0] || user.email[0] || 'U').toUpperCase();
  const roleLabel = getRoleLabel(user.role);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-9 items-center gap-2 rounded-[6px] border border-[#d9d9d9] bg-white px-2.5 text-[13px] transition-colors hover:border-[#4096ff]"
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#001529] text-[11px] font-semibold text-white">
          {initial}
        </span>
        <span className="hidden max-w-[140px] truncate font-medium text-black/[0.88] sm:inline">
          {user.fullName}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-black/[0.45]" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 w-60 overflow-hidden rounded-[8px] border border-[#f0f0f0] bg-white shadow-[0_6px_16px_0_rgba(0,0,0,0.08),0_3px_6px_-4px_rgba(0,0,0,0.12)]"
        >
          <div className="border-b border-[#f0f0f0] px-4 py-3">
            <div className="truncate text-[13px] font-semibold text-black/[0.88]">
              {user.fullName}
            </div>
            <div className="mt-0.5 truncate text-[12px] text-black/[0.45]">{user.email}</div>
            <span
              className={`mt-2 inline-flex rounded-[4px] border px-2 py-0.5 text-[11px] font-medium ${
                user.role === 'admin'
                  ? 'border-[#91caff] bg-[#e6f4ff] text-[#0958d9]'
                  : 'border-[#d9d9d9] bg-[#fafafa] text-black/[0.72]'
              }`}
            >
              {roleLabel}
            </span>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-[13px] font-medium text-[#cf1322] transition-colors hover:bg-[#fff2f0]"
          >
            <LogOut className="h-4 w-4" />
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
