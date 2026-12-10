import { Disc3, LockKeyhole } from 'lucide-react';
import React, { useState } from 'react';
import { refreshAccountPage } from '../storage/profile';
import { getInitialLanguage, tx } from '../utils/i18n';

export function AccountGate({ canAuthenticate, unavailable }: { canAuthenticate: boolean; unavailable?: boolean }) {
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const language = getInitialLanguage();
  const t = (vi: string, en: string) => tx(language, vi, en);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/account/${creating ? 'register' : 'login'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: data.get('username'), password: data.get('password') }),
      });
      if (response.ok) {
        refreshAccountPage();
        return;
      }
      const result = await response.json();
      setError(result.error === 'username_unavailable'
        ? t('Tên người dùng này đã tồn tại.', 'That username is already taken.')
        : result.error === 'too_many_attempts'
          ? t('Thử lại sau một phút.', 'Try again in a minute.')
          : result.error === 'incorrect_credentials'
            ? t('Tên người dùng hoặc mật khẩu chưa đúng.', 'Incorrect username or password.')
            : t('Kiểm tra lại thông tin rồi thử lại.', 'Check your details and try again.'));
    } catch {
      setError(t('Không kết nối được với AuraMix.', 'Cannot reach AuraMix.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh overflow-y-auto grid place-items-center bg-[#0c0c11] px-5 py-10 text-white"
      style={{ backgroundImage: 'radial-gradient(ellipse at 50% 24%, #302338 0, transparent 62%)' }}>
      <section className="w-full max-w-sm rounded-3xl border border-white/12 bg-[#14141a] p-6 sm:p-8 shadow-2xl">
        <Disc3 aria-hidden className="mb-5 size-10 text-amber-200" />
        <h1 className="text-2xl font-bold tracking-tight">
          {creating ? t('Tạo tài khoản AuraMix', 'Create an AuraMix account') : t('Đăng nhập AuraMix', 'Sign in to AuraMix')}
        </h1>
        {!canAuthenticate ? (
          <p className="mt-4 text-sm text-zinc-300" role="status">
            {unavailable
              ? t('Máy chủ AuraMix chưa phản hồi. Tải lại trang để thử lại.', 'AuraMix did not respond. Reload this page to try again.')
              : t('Mở AuraMix trên máy chủ hoặc dùng địa chỉ HTTPS để đăng nhập.', 'Open AuraMix on the host or use an HTTPS address to sign in.')}
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-zinc-400">
              {t('Playlist, bài yêu thích và lịch sử được lưu theo tài khoản trên máy chủ AuraMix này.', 'Playlists, favorites and history stay with your account on this AuraMix host.')}
            </p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <label className="block text-sm">
                {t('Tên người dùng', 'Username')}
                <input name="username" autoComplete="username" required minLength={3} maxLength={30}
                  pattern={'[A-Za-z0-9][A-Za-z0-9_.\\-]{2,29}'}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#202027] px-3 py-2 outline-none focus:border-amber-300" />
              </label>
              <label className="block text-sm">
                {t('Mật khẩu (ít nhất 10 ký tự)', 'Password (at least 10 characters)')}
                <input name="password" type="password" autoComplete={creating ? 'new-password' : 'current-password'}
                  required minLength={10} maxLength={128}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#202027] px-3 py-2 outline-none focus:border-amber-300" />
              </label>
              {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
              <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-200 px-3 py-2.5 font-bold text-black disabled:opacity-60">
                <LockKeyhole size={15} /> {busy ? t('Đang xử lý…', 'Please wait…') : creating ? t('Tạo tài khoản', 'Create account') : t('Đăng nhập', 'Sign in')}
              </button>
            </form>
            <button type="button" disabled={busy} onClick={() => { setCreating(!creating); setError(''); }}
              className="mt-4 text-sm font-semibold text-amber-200 hover:underline">
              {creating ? t('Đã có tài khoản? Đăng nhập', 'Already registered? Sign in') : t('Chưa có tài khoản? Đăng ký', 'New here? Create an account')}
            </button>
          </>
        )}
      </section>
    </main>
  );
}
