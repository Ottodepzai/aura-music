import { ArrowRight, Eye, EyeOff, LoaderCircle, LockKeyhole, UserRound } from 'lucide-react';
import React, { useState } from 'react';
import { refreshAccountPage } from '../storage/profile';
import { getInitialLanguage, tx } from '../utils/i18n';
import './AccountGate.css';

export function AccountGate({ canAuthenticate, unavailable }: { canAuthenticate: boolean; unavailable?: boolean }) {
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
    <main className="account-screen">
      <section className="account-shell">
        <aside className="account-art" aria-label="AuraMix">
          <div className="account-wordmark">
            <img src="/icon.svg" alt="" width="34" height="34" />
            <span>AuraMix</span>
          </div>
          <div className="account-record-stage" aria-hidden="true">
            <div className="account-record">
              <div className="account-record-glint" />
              <div className="account-record-label"><span>A</span><i /></div>
            </div>
            <div className="account-needle"><i /></div>
            <div className="account-meter"><i /><i /><i /><i /><i /><i /><i /><i /></div>
          </div>
          <div className="account-art-caption">
            <p>{t('Nhạc của bạn, theo cách của bạn.', 'Your music, your way.')}</p>
            <span>{t('Khám phá nhạc mới và phối những playlist bạn yêu thích.', 'Discover fresh music and mix the playlists you love.')}</span>
          </div>
        </aside>

        <div className="account-form-panel">
          <div className="account-wordmark account-wordmark-mobile">
            <img src="/icon.svg" alt="" width="34" height="34" />
            <span>AuraMix</span>
          </div>
          <div className="account-form-body">
            <h1>{creating ? t('Tạo tài khoản AuraMix', 'Create an AuraMix account') : t('Đăng nhập AuraMix', 'Sign in to AuraMix')}</h1>
            {!canAuthenticate ? (
              <p className="account-intro" role="status">
                {unavailable
                  ? t('Máy chủ AuraMix chưa phản hồi. Tải lại trang để thử lại.', 'AuraMix did not respond. Reload this page to try again.')
                  : t('Mở AuraMix trên máy chủ hoặc dùng địa chỉ HTTPS để đăng nhập.', 'Open AuraMix on the host or use an HTTPS address to sign in.')}
              </p>
            ) : (
              <>
                <p className="account-intro">
                  {creating
                    ? t('Tạo thư viện riêng để lưu playlist và các bài yêu thích.', 'Create a library for your playlists and favorites.')
                    : t('Mở lại thư viện, playlist và lịch sử nghe của bạn.', 'Return to your library, playlists and listening history.')}
                </p>
                <form onSubmit={submit} className="account-form">
                  <div className="account-field">
                    <label htmlFor="account-username">{t('Tên người dùng', 'Username')}</label>
                    <div className="account-input">
                      <UserRound size={17} aria-hidden />
                      <input id="account-username" name="username" autoComplete="username" required minLength={3} maxLength={30}
                        autoCapitalize="none" spellCheck={false} pattern={'[A-Za-z0-9][A-Za-z0-9_.\\-]{2,29}'}
                        placeholder={t('Nhập tên người dùng', 'Enter username')} />
                    </div>
                  </div>
                  <div className="account-field">
                    <label htmlFor="account-password">{t('Mật khẩu', 'Password')}</label>
                    <div className="account-input">
                      <LockKeyhole size={16} aria-hidden />
                      <input id="account-password" name="password" type={showPassword ? 'text' : 'password'}
                        autoComplete={creating ? 'new-password' : 'current-password'}
                        required minLength={10} maxLength={128}
                        placeholder={creating ? t('Ít nhất 10 ký tự', 'At least 10 characters') : t('Nhập mật khẩu', 'Enter password')} />
                      <button type="button" className="account-show-password" aria-pressed={showPassword}
                        aria-label={showPassword ? t('Ẩn mật khẩu', 'Hide password') : t('Hiện mật khẩu', 'Show password')}
                        onClick={() => setShowPassword(!showPassword)}>
                        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </div>
                  {error && <p role="alert" className="account-error">{error}</p>}
                  <button type="submit" disabled={busy} className="account-submit">
                    <span>{busy ? t('Đang xử lý…', 'Please wait…') : creating ? t('Tạo tài khoản', 'Create account') : t('Đăng nhập', 'Sign in')}</span>
                    {busy ? <LoaderCircle size={18} className="motion-safe:animate-spin" aria-hidden /> : <ArrowRight size={18} aria-hidden />}
                  </button>
                </form>
                <div className="account-mode">
                  {creating ? t('Đã có tài khoản?', 'Already have an account?') : t('Chưa có tài khoản?', 'New to AuraMix?')}
                  <button type="button" disabled={busy} onClick={() => { setCreating(!creating); setError(''); setShowPassword(false); }}>
                    {creating ? t('Đăng nhập', 'Sign in') : t('Đăng ký', 'Create an account')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
