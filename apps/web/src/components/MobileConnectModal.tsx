import { Check, Copy, Smartphone, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { buildQrSvgPath } from '../utils/qrSvg';

export function MobileConnectModal() {
  const open = useAuraStore((s) => s.mobileConnectOpen);
  const setOpen = useAuraStore((s) => s.setMobileConnectOpen);
  const language = useAuraStore((s) => s.language);
  const t = (vi: string, en: string) => tx(language, vi, en);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setCopied(false);
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onEscape);
    void fetch('/api/system/mobile-connect', { signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<{ primaryUrl: string | null }> : null)
      .then((data) => { if (!controller.signal.aborted) setUrl(data?.primaryUrl ?? null); })
      .catch(() => { if (!controller.signal.aborted) setUrl(null); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => {
      controller.abort();
      window.removeEventListener('keydown', onEscape);
    };
  }, [open, setOpen]);

  const qr = useMemo(() => url ? buildQrSvgPath(url) : null, [url]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 px-4 backdrop-blur-md" onClick={() => setOpen(false)}>
      <section data-testid="mobile-connect-modal" role="dialog" aria-modal="true" aria-labelledby="mobile-connect-title"
        className="w-full max-w-lg rounded-3xl border border-white/15 bg-[#16151c] p-5 text-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <header className="mb-4 flex items-center gap-3">
          <Smartphone size={20} className="text-teal-200" />
          <h2 id="mobile-connect-title" className="flex-1 font-bold">{t('Mở AuraMix trên điện thoại', 'Open AuraMix on your phone')}</h2>
          <button type="button" aria-label={t('Đóng', 'Close')} onClick={() => setOpen(false)} className="rounded-full p-2 hover:bg-white/10"><X size={17} /></button>
        </header>
        {loading || !url ? (
          <p role="status" className="text-sm leading-relaxed text-zinc-300">
            {loading ? t('Đang kiểm tra địa chỉ máy chủ…', 'Checking the server address…')
              : t('Cần địa chỉ HTTPS trên máy chủ AuraMix để đăng nhập từ điện thoại.', 'An HTTPS address for this AuraMix host is required to sign in from your phone.')}
          </p>
        ) : (
          <div className="space-y-4">
            {qr && qr.size > 0 && (
              <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img"
                aria-label={t('Mã QR mở AuraMix', 'QR code for AuraMix')} className="mx-auto size-40 rounded-2xl bg-white p-3">
                <path d={qr.pathD} fill="#08080A" />
              </svg>
            )}
            <div className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate rounded-xl border border-white/12 bg-black/25 px-3 py-2 text-sm select-all">{url}</span>
              <button type="button" onClick={async () => {
                try { await navigator.clipboard.writeText(url); setCopied(true); }
                catch { useAuraStore.getState().showToast(url); }
              }} className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-xs hover:bg-white/15">
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t('Đã chép', 'Copied') : t('Sao chép', 'Copy')}
              </button>
            </div>
            <p className="text-xs leading-relaxed text-zinc-300">
              {t('Quét mã, mở liên kết trên Safari hoặc Chrome rồi đăng nhập cùng tài khoản AuraMix.',
                'Scan the code, open the link in Safari or Chrome, then sign in with the same AuraMix account.')}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
