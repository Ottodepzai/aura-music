import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { getProfile, refreshAccountPage } from '../storage/profile';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';

export function AccountButton() {
  const [busy, setBusy] = useState(false);
  const language = useAuraStore((s) => s.language);
  const showToast = useAuraStore((s) => s.showToast);
  const account = getProfile();
  if (!account) return null;
  const label = tx(language, `Đăng xuất ${account.username}`, `Sign out ${account.username}`);

  async function signOut() {
    setBusy(true);
    try {
      const response = await fetch('/api/account/logout', {
        method: 'POST',
        headers: { 'X-AuraMix-Account': account!.id },
      });
      if (!response.ok && response.status !== 409) throw new Error('Could not sign out');
      refreshAccountPage();
    } catch {
      showToast(tx(language, 'Chưa đăng xuất được. Vui lòng thử lại.', 'Sign-out failed. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" onClick={() => void signOut()} disabled={busy} title={label} aria-label={label}
      className="flex h-7 items-center gap-1.5 rounded-full border border-white/10 bg-[#17171C] px-2 text-xs text-zinc-200 hover:bg-white/10 disabled:opacity-50">
      <span className="hidden xl:inline max-w-24 truncate">{account.username}</span><LogOut size={13} />
    </button>
  );
}
