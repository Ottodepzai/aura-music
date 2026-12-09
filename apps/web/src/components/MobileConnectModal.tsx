import { Check, Copy, RefreshCw, Smartphone, Wifi, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { buildQrSvgPath } from '../utils/qrSvg';

interface LanEndpoint {
  name: string;
  ip: string;
  url: string;
  preferred?: boolean;
}

interface MobileConnectInfo {
  ok: boolean;
  hostname: string;
  port: number;
  primaryUrl: string;
  urls: LanEndpoint[];
}

export const MobileConnectModal: React.FC = () => {
  const { open, setOpen, language, showToast } = useAuraStore(
    useShallow((s) => ({
      open: s.mobileConnectOpen,
      setOpen: s.setMobileConnectOpen,
      language: s.language,
      showToast: s.showToast,
    }))
  );

  const [info, setInfo] = useState<MobileConnectInfo | null>(null);
  const [selectedUrl, setSelectedUrl] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadInfo = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/system/mobile-connect');
      if (resp.ok) {
        const data = (await resp.json()) as MobileConnectInfo;
        setInfo(data);
        setSelectedUrl((prev) =>
          prev && data.urls.some((u) => u.url === prev) ? prev : data.primaryUrl
        );
        return;
      }
    } catch {
      // fallback to window.location.origin
    } finally {
      setLoading(false);
    }

    if (typeof window !== 'undefined') {
      setSelectedUrl(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadInfo();
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [open, loadInfo, setOpen]);

  const activeUrl =
    selectedUrl ||
    info?.primaryUrl ||
    (typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3001');

  const qr = useMemo(() => buildQrSvgPath(activeUrl), [activeUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopied(true);
      showToast(
        tx(
          language,
          'Đã sao chép đường dẫn kết nối điện thoại!',
          'Copied mobile connection URL!'
        )
      );
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast(activeUrl);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
      onClick={() => setOpen(false)}
    >
      <div
        data-testid="mobile-connect-modal"
        className="w-full max-w-2xl max-h-[90dvh] rounded-3xl aura-glass-strong border border-white/15 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl aura-prism-pill flex items-center justify-center text-[var(--aura-accent)] shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight truncate">
                {tx(
                  language,
                  'AuraMix Mobile — Nghe & Phối Nhạc trên iOS & Android',
                  'AuraMix Mobile — Stream & DJ Mix on iOS & Android'
                )}
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                {tx(
                  language,
                  'Quét mã QR qua cùng mạng Wi-Fi để mở ứng dụng PWA mượt 60fps trên iPhone, iPad & Android',
                  'Scan QR over the same Wi-Fi LAN to launch the 60fps mobile PWA on iPhone, iPad & Android'
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            className="w-8 h-8 rounded-full bg-white/8 hover:bg-white/15 flex items-center justify-center text-zinc-300 hover:text-white transition shrink-0"
            title={tx(language, 'Đóng', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-[210px_1fr] gap-5 items-center">
            {/* Pure-SVG Scannable QR Card */}
            <div className="flex flex-col items-center gap-2.5">
              <div className="p-3 rounded-2xl bg-white shadow-[0_18px_45px_rgba(0,0,0,0.65)] border border-white/80">
                {qr.size > 0 ? (
                  <svg
                    viewBox={`0 0 ${qr.size} ${qr.size}`}
                    className="w-40 h-40 sm:w-42 sm:h-42 block"
                    shapeRendering="crispEdges"
                    role="img"
                    aria-label={`QR Code ${activeUrl}`}
                  >
                    <rect width={qr.size} height={qr.size} fill="#FFFFFF" />
                    <path d={qr.pathD} fill="#08080A" />
                  </svg>
                ) : (
                  <div className="w-40 h-40 flex items-center justify-center text-xs text-zinc-700 font-semibold text-center px-2">
                    {activeUrl}
                  </div>
                )}
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                <Wifi className="w-3.5 h-3.5" />
                {tx(language, 'Sẵn sàng trên mạng Wi-Fi nội bộ', 'Live on Local Wi-Fi LAN')}
              </span>
            </div>

            {/* URL + Network Interface Selector */}
            <div className="space-y-3 min-w-0">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  {tx(language, 'Đường dẫn trực tiếp trên điện thoại', 'Direct Mobile URL')}
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/12 font-mono-dsp text-xs sm:text-sm text-[var(--aura-accent)] font-bold truncate select-all">
                    {activeUrl}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="px-3.5 py-2.5 rounded-xl aura-accent-btn font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? tx(language, 'Đã chép', 'Copied') : tx(language, 'Sao chép', 'Copy')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadInfo()}
                    className="w-9 h-9 rounded-xl bg-white/8 hover:bg-white/15 flex items-center justify-center text-zinc-300 hover:text-white transition shrink-0"
                    title={tx(language, 'Làm mới IP Wi-Fi', 'Refresh Wi-Fi IP')}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {info && info.urls.length > 1 && (
                <div>
                  <div className="text-[11px] font-semibold text-zinc-400 mb-1.5">
                    {tx(language, 'Chọn card mạng Wi-Fi / LAN:', 'Select Wi-Fi / LAN Adapter:')}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {info.urls.map((ep) => {
                      const active = ep.url === activeUrl;
                      return (
                        <button
                          key={ep.url}
                          type="button"
                          onClick={() => setSelectedUrl(ep.url)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                            active
                              ? 'bg-white text-black font-bold'
                              : 'bg-white/8 text-zinc-300 hover:bg-white/14'
                          }`}
                        >
                          {ep.name} • {ep.ip}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <p className="text-xs text-zinc-400 leading-relaxed">
                {tx(
                  language,
                  'Đảm bảo điện thoại và máy tính đang bắt cùng 1 mạng Wi-Fi. Nếu Windows Firewall hỏi quyền truy cập mạng lần đầu, hãy tích chọn Private Network (Mạng riêng) và nhấn Allow.',
                  'Make sure your phone and PC are on the same Wi-Fi network. If Windows Firewall prompts on first connect, allow Private Network access.'
                )}
              </p>
            </div>
          </div>

          {/* Step-by-step iOS & Android PWA Installation Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-1.5">
              <div className="text-xs font-extrabold text-white flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-white/12 text-[10px] font-bold">iOS</span>
                <span>iPhone &amp; iPad (Safari)</span>
              </div>
              <ol className="text-[11px] text-zinc-300 space-y-1 list-decimal list-inside leading-relaxed">
                <li>
                  {tx(
                    language,
                    'Mở Camera iPhone quét mã QR trên để mở trong Safari.',
                    'Open iPhone Camera and scan the QR code to open in Safari.'
                  )}
                </li>
                <li>
                  {tx(
                    language,
                    'Chạm nút Chia sẻ (Share ⬆️) → chọn "Thêm vào MH chính" (Add to Home Screen).',
                    'Tap Share (⬆️) → select "Add to Home Screen".'
                  )}
                </li>
                <li>
                  {tx(
                    language,
                    'Hỗ trợ phát nhạc qua nút gạt im lặng, màn hình khóa, 8D Spatial & Dual-Deck DJ!',
                    'Plays through silent switch, lock screen controls, 8D Spatial & Dual-Deck DJ!'
                  )}
                </li>
              </ol>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-1.5">
              <div className="text-xs font-extrabold text-white flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                  ANDROID
                </span>
                <span>Chrome / Samsung</span>
              </div>
              <ol className="text-[11px] text-zinc-300 space-y-1 list-decimal list-inside leading-relaxed">
                <li>
                  {tx(
                    language,
                    'Quét mã QR bằng Camera / Google Lens / Zalo để mở trên Chrome.',
                    'Scan the QR code with Camera or Google Lens to open in Chrome.'
                  )}
                </li>
                <li>
                  {tx(
                    language,
                    'Chạm biểu tượng ⋮ góc phải → chọn "Cài đặt ứng dụng" (Install App).',
                    'Tap the ⋮ menu → tap "Install App" or "Add to Home screen".'
                  )}
                </li>
                <li>
                  {tx(
                    language,
                    'Chạy toàn màn hình như ứng dụng gốc, hỗ trợ tải nhạc M4A/MP4 & điều khiển nền!',
                    'Runs full-screen like a native app with M4A/MP4 downloads & background controls!'
                  )}
                </li>
              </ol>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
