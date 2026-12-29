import type { MachineEnvSummary } from '@auramix/shared';
import { Check, Copy, Download, RefreshCw, ShieldCheck, Smartphone, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { buildQrSvgPath } from '../utils/qrSvg';

type IosBridge = { postMessage: (message: Record<string, unknown>) => void };

function getIosBridge(): IosBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { webkit?: { messageHandlers?: { auramix?: Partial<IosBridge> } } })
    .webkit?.messageHandlers?.auramix;
  return candidate && typeof candidate.postMessage === 'function' ? (candidate as IosBridge) : null;
}

export function MobileConnectModal() {
  const open = useAuraStore((s) => s.mobileConnectOpen);
  const setOpen = useAuraStore((s) => s.setMobileConnectOpen);
  const showToast = useAuraStore((s) => s.showToast);
  const language = useAuraStore((s) => s.language);
  const t = (vi: string, en: string) => tx(language, vi, en);

  const [url, setUrl] = useState<string | null>(null);
  const [machineEnv, setMachineEnv] = useState<MachineEnvSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [rescanning, setRescanning] = useState(false);
  const [copied, setCopied] = useState(false);

  const applyPayload = useCallback(
    (data: { primaryUrl?: string | null; machineEnv?: MachineEnvSummary } | null) => {
      const env = data?.machineEnv ?? null;
      setMachineEnv(env);
      const nextUrl =
        data?.primaryUrl ??
        env?.publicOrigin ??
        env?.endpoints.find((ep) => ep.preferred)?.url ??
        env?.endpoints[0]?.url ??
        null;
      setUrl(nextUrl);
    },
    []
  );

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
      .then((response) =>
        response.ok
          ? (response.json() as Promise<{ primaryUrl: string | null; machineEnv?: MachineEnvSummary }>)
          : null
      )
      .then((data) => {
        if (!controller.signal.aborted) applyPayload(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) applyPayload(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      window.removeEventListener('keydown', onEscape);
    };
  }, [open, setOpen, applyPayload]);

  const handleRescanEnv = async () => {
    if (rescanning) return;
    setRescanning(true);
    try {
      const resp = await fetch('/api/system/auto-env', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rescanOnly: true, forceAutoOrigin: true }),
      });
      if (!resp.ok) throw new Error('Rescan failed');
      const data = (await resp.json()) as { machineEnv?: MachineEnvSummary };
      applyPayload({ primaryUrl: data.machineEnv?.publicOrigin ?? null, machineEnv: data.machineEnv });
      showToast(
        t(
          '✓ Đã tự nhận diện lại mạng & cập nhật biến môi trường (.env) cho máy này!',
          '✓ Re-detected machine network & updated .env automatically!'
        )
      );
    } catch {
      showToast(
        t(
          'Không thể quét lại mạng lúc này',
          'Could not re-detect network right now'
        )
      );
    } finally {
      setRescanning(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!url) return;
    let ok = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok && typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      document.body.removeChild(ta);
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      showToast(url);
    }
  };

  const qr = useMemo(() => (url ? buildQrSvgPath(url) : null), [url]);
  const iosBridge = useMemo(() => getIosBridge(), []);
  if (!open) return null;

  const endpoints = machineEnv?.endpoints ?? [];
  const isLocalLanHttps = machineEnv?.originSource === 'auto-lan-https';

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/75 px-4 backdrop-blur-md"
      onClick={() => setOpen(false)}
    >
      <section
        data-testid="mobile-connect-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-connect-title"
        className="w-full max-w-lg rounded-3xl border border-white/15 bg-[#16151c] p-5 text-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="mb-4 flex items-center gap-3">
          <Smartphone size={20} className="text-teal-200 shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 id="mobile-connect-title" className="font-bold truncate">
              {t('Mở AuraMix trên điện thoại', 'Open AuraMix on your phone')}
            </h2>
            {machineEnv?.hostname && (
              <div className="text-[11px] text-emerald-300/90 truncate">
                {t(
                  `Đã tự nhận diện & ghi .env cho máy ${machineEnv.hostname}`,
                  `Auto-detected & synced .env for ${machineEnv.hostname}`
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleRescanEnv()}
            disabled={rescanning || loading}
            title={t(
              'Quét lại Wi-Fi / IP của máy và tự động ghi vào .env',
              'Re-detect machine IP & update .env automatically'
            )}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-semibold text-zinc-200 hover:bg-white/[0.12] disabled:opacity-45"
          >
            <RefreshCw size={12} className={rescanning ? 'animate-spin' : ''} />
            <span>{t('Dò lại mạng', 'Re-detect')}</span>
          </button>
          <button
            type="button"
            aria-label={t('Đóng', 'Close')}
            onClick={() => setOpen(false)}
            className="rounded-full p-2 hover:bg-white/10"
          >
            <X size={17} />
          </button>
        </header>

        {iosBridge && (
          <div className="mb-4 rounded-2xl border border-emerald-400/25 bg-emerald-400/[0.06] p-3 space-y-2">
            <p className="text-[11px] leading-relaxed text-zinc-200">
              {t(
                'Bạn đang mở AuraMix bằng ứng dụng iOS. Ứng dụng tự tin cậy chứng chỉ HTTPS nội bộ nên không cần Safari hay cài chứng chỉ.',
                'You are using the AuraMix iOS app. It trusts the local HTTPS certificate automatically, so no Safari or certificate install is needed.'
              )}
            </p>
            <button
              type="button"
              onClick={() => iosBridge.postMessage({ type: 'changeServer' })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-white/[0.13]"
            >
              <Smartphone size={12} />
              <span>{t('Đổi địa chỉ máy chủ…', 'Change server address…')}</span>
            </button>
          </div>
        )}

        {loading || !url ? (
          <div className="space-y-3">
            <p role="status" className="text-sm leading-relaxed text-zinc-300">
              {loading
                ? t(
                    'Đang tự nhận diện địa chỉ mạng và cấu hình HTTPS cho máy…',
                    'Auto-detecting network interfaces and configuring HTTPS for this machine…'
                  )
                : t(
                    'Chưa tìm thấy kết nối mạng Wi-Fi / LAN khả dụng. Hãy kết nối cùng mạng Wi-Fi rồi bấm "Dò lại mạng".',
                    'No active Wi-Fi / LAN address detected yet. Connect to Wi-Fi and click "Re-detect".'
                  )}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {endpoints.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {endpoints.map((ep) => {
                  const active = ep.url === url;
                  return (
                    <button
                      key={ep.url}
                      type="button"
                      onClick={() => {
                        setUrl(ep.url);
                        setCopied(false);
                      }}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                        active
                          ? 'border-teal-300/60 bg-teal-300/15 text-teal-100'
                          : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:bg-white/[0.09] hover:text-zinc-200'
                      }`}
                    >
                      {ep.name} ({ep.ip})
                    </button>
                  );
                })}
              </div>
            )}

            {qr && qr.size > 0 && (
              <svg
                viewBox={`0 0 ${qr.size} ${qr.size}`}
                shapeRendering="crispEdges"
                role="img"
                aria-label={t('Mã QR mở AuraMix', 'QR code for AuraMix')}
                className="mx-auto size-44 rounded-2xl bg-white p-3 shadow-lg"
              >
                <path d={qr.pathD} fill="#08080A" />
              </svg>
            )}

            <div className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate rounded-xl border border-white/12 bg-black/30 px-3 py-2 font-mono-dsp text-xs sm:text-sm select-all text-teal-100">
                {url}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/15 shrink-0"
              >
                {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}{' '}
                {copied ? t('Đã chép', 'Copied') : t('Sao chép', 'Copy')}
              </button>
            </div>

            <p className="text-xs leading-relaxed text-zinc-300">
              {t(
                'Quét mã QR bằng điện thoại cùng mạng Wi-Fi để mở trên Safari/Chrome, hoặc dán địa chỉ này vào ứng dụng AuraMix cho iOS rồi đăng nhập cùng tài khoản AuraMix.',
                'Scan the QR code on the same Wi-Fi network to open in Safari/Chrome, or paste this address into the AuraMix iOS app, then sign in with your AuraMix account.'
              )}
            </p>

            {isLocalLanHttps && (
              <div className="rounded-2xl border border-teal-400/20 bg-teal-400/[0.06] p-3 space-y-2">
                <div className="flex items-start gap-2 text-[11px] leading-relaxed text-zinc-300">
                  <ShieldCheck size={15} className="text-teal-300 shrink-0 mt-0.5" />
                  <span>
                    {t(
                      'HTTPS nội bộ tự động theo máy: Lần đầu mở trên điện thoại, nếu trình duyệt hỏi chứng chỉ nội bộ, chọn "Nâng cao (Advanced) → Tiếp tục truy cập", hoặc tải chứng chỉ CA bên dưới để tin cậy lâu dài.',
                      'Built-in per-machine LAN HTTPS: On first visit, choose "Advanced → Proceed" in your mobile browser, or install the Local Root CA below for permanent trust.'
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <a
                    href="/api/system/tls-ca.crt"
                    download="AuraMix-Local-Root-CA.crt"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-white/[0.13]"
                  >
                    <Download size={12} />
                    <span>
                      {t('Tải chứng chỉ CA nội bộ (.crt)', 'Download Local CA (.crt)')}
                    </span>
                  </a>
                  {machineEnv?.envFilePath && (
                    <span className="max-w-60 truncate font-mono-dsp text-[10px] text-zinc-400" title={machineEnv.envFilePath}>
                      {machineEnv.envFilePath}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
