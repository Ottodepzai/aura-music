import {
  Check,
  Copy,
  Crown,
  Lock,
  LogOut,
  QrCode,
  Radio,
  RefreshCw,
  Share2,
  Unlock,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  broadcastJamLocalState,
  createJamSession,
  joinJamSession,
  leaveJamSession,
  setJamHostLock,
} from '../services/jamClient';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { buildQrSvgPath } from '../utils/qrSvg';

export const JamRoomDrawer: React.FC = () => {
  const {
    jamRoom,
    jamConnected,
    jamPeerId,
    jamInviteCode,
    setJamInviteCode,
    closeRightPanel,
    showToast,
    language,
  } = useAuraStore();

  const [nickname, setNickname] = useState('DJ Nova');
  const [hostOnlyOnCreate, setHostOnlyOnCreate] = useState(false);
  const [publicOrigin, setPublicOrigin] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);

  // Resolve the machine's LAN HTTPS public origin so QR codes work directly from friends' phones
  useEffect(() => {
    if (!jamConnected || !jamRoom) return;
    let cancelled = false;
    void fetch('/api/system/mobile-connect')
      .then((r) => (r.ok ? (r.json() as Promise<{ primaryUrl?: string | null }>) : null))
      .then((data) => {
        if (!cancelled && data?.primaryUrl) {
          setPublicOrigin(data.primaryUrl);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [jamConnected, jamRoom?.roomId]);

  const shareUrl = useMemo(() => {
    if (!jamRoom) return '';
    const base = publicOrigin || window.location.origin;
    return `${base.replace(/\/$/, '')}/?jam=${jamRoom.roomId}`;
  }, [jamRoom, publicOrigin]);

  const qr = useMemo(() => (shareUrl ? buildQrSvgPath(shareUrl) : null), [shareUrl]);

  const isHost = Boolean(jamRoom && jamPeerId && jamRoom.hostId === jamPeerId);
  const hostLocked = Boolean(jamRoom?.hostOnlyControl);

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jamInviteCode.trim()) return;
    await joinJamSession(jamInviteCode, nickname);
  };

  const copyShareLink = async () => {
    if (!jamRoom || !shareUrl) return;
    let ok = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok && typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = shareUrl;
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
      showToast(
        tx(
          language,
          `✓ Đã sao chép liên kết mời phòng Jam (${jamRoom.roomId})!`,
          `✓ Copied Jam invite link (${jamRoom.roomId})!`
        )
      );
    } else {
      showToast(shareUrl);
    }
  };

  return (
    <aside className="h-full bg-[#121215] rounded-2xl border border-white/[0.06] flex flex-col overflow-hidden select-none">
      <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-sm text-white">
          <Radio className="w-4 h-4 text-[#1DB954]" />
          <span>{tx(language, 'Phòng Nghe Chung Jam', 'Real-Time Jam Room')}</span>
        </div>
        <button
          type="button"
          onClick={closeRightPanel}
          aria-label={tx(language, 'Đóng bảng Jam', 'Close Jam panel')}
          className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {!jamConnected || !jamRoom ? (
          <>
            <div className="p-4 rounded-xl bg-gradient-to-br from-[#1DB954]/20 via-[#18181C] to-emerald-950/30 border border-[#1DB954]/30">
              <h3 className="text-sm font-bold text-white">
                {tx(language, 'Nghe & Phối Nhạc Cùng Nhau Trực Tiếp', 'Listen & Mix Together Live')}
              </h3>
              <p className="text-xs text-zinc-300 mt-1 leading-relaxed">
                {tx(
                  language,
                  'Tự động đồng bộ phát, tạm dừng, tua, hàng chờ & chuyển bài DJ giữa máy tính và điện thoại trong độ trễ ±180ms (vẫn giữ kết nối kể cả khi bạn đóng bảng này).',
                  'Automatically synchronizes play, pause, seek, queue & DJ transitions across all connected devices within ±180ms drift (stays connected even when this drawer is closed).'
                )}
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                {tx(language, 'Tên hiển thị của bạn', 'Your Display Name')}
              </label>
              <input
                type="text"
                value={nickname}
                maxLength={24}
                onChange={(e) => setNickname(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#202026] border border-white/10 text-xs text-white outline-none focus:border-[#1DB954]"
              />
            </div>

            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.07] text-xs text-zinc-300 cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-300" />
                {tx(
                  language,
                  'Chỉ Chủ phòng được đổi bài (Khóa DJ)',
                  'Host-Only Deck Control (DJ Lock)'
                )}
              </span>
              <input
                type="checkbox"
                checked={hostOnlyOnCreate}
                onChange={(e) => setHostOnlyOnCreate(e.target.checked)}
                className="rounded accent-[#1DB954]"
              />
            </label>

            <button
              type="button"
              onClick={() => void createJamSession(nickname, hostOnlyOnCreate)}
              className="w-full h-10 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-[#1DB954]/20 transition"
            >
              <Share2 className="w-4 h-4" />
              <span>{tx(language, 'Mở Phòng Jam Mới', 'Start a New Jam Session')}</span>
            </button>

            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-white/10" />
              <span className="px-3 text-[10px] uppercase tracking-wider text-zinc-500">
                {tx(language, 'hoặc nhập mã phòng', 'or join code')}
              </span>
              <div className="flex-grow border-t border-white/10" />
            </div>

            <form onSubmit={(e) => void handleJoinRoom(e)} className="flex gap-2">
              <input
                type="text"
                value={jamInviteCode}
                onChange={(e) => setJamInviteCode(e.target.value.toUpperCase())}
                placeholder={tx(language, 'Mã 6 ký tự (VD: AURA24)', '6-digit Code (e.g. AURA24)')}
                className="flex-1 h-9 px-3 rounded-lg bg-[#202026] border border-white/10 text-xs font-mono uppercase text-white outline-none focus:border-[#1DB954]"
              />
              <button
                type="submit"
                disabled={!jamInviteCode.trim()}
                className="px-4 h-9 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-45 text-xs font-bold text-white transition"
              >
                {tx(language, 'Vào phòng', 'Join')}
              </button>
            </form>
          </>
        ) : (
          <>
            {/* Active Room Card */}
            <div className="p-3.5 rounded-xl bg-[#16231D] border border-[#1DB954]/40 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5" />
                  {tx(language, 'Đồng bộ trực tiếp (±180ms)', 'Live Drift-Synced (±180ms)')}
                </span>
                <span className="font-mono text-sm font-black tracking-widest text-white">
                  {jamRoom.roomId}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => void copyShareLink()}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#1DB954] hover:brightness-110 text-black font-bold text-xs inline-flex items-center justify-center gap-1.5 transition"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>
                    {copied
                      ? tx(language, 'Đã chép link', 'Copied')
                      : tx(language, 'Chép link mời', 'Copy Invite')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowQr((v) => !v)}
                  title={tx(language, 'Hiện mã QR mời qua Wi-Fi', 'Show Wi-Fi QR invite code')}
                  className={`py-1.5 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 transition ${
                    showQr
                      ? 'bg-white text-black border-white'
                      : 'bg-white/10 hover:bg-white/15 border-white/10 text-white'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>QR</span>
                </button>
                {(!hostLocked || isHost) && (
                  <button
                    type="button"
                    onClick={broadcastJamLocalState}
                    title={tx(language, 'Đồng bộ ngay vị trí phát hiện tại', 'Force sync current position')}
                    className="py-1.5 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold text-xs inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{tx(language, 'Đồng bộ', 'Sync')}</span>
                  </button>
                )}
              </div>

              {showQr && qr && qr.size > 0 && (
                <div className="pt-2 border-t border-white/10 text-center space-y-1.5">
                  <svg
                    viewBox={`0 0 ${qr.size} ${qr.size}`}
                    shapeRendering="crispEdges"
                    role="img"
                    aria-label={tx(language, 'Mã QR mời phòng Jam', 'Jam Room invite QR')}
                    className="mx-auto size-36 rounded-xl bg-white p-2.5 shadow-md"
                  >
                    <path d={qr.pathD} fill="#08080A" />
                  </svg>
                  <p className="text-[10.5px] text-zinc-300 break-all font-mono-dsp">{shareUrl}</p>
                </div>
              )}

              {/* Host Lock Control Banner */}
              <div className="pt-1.5 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-zinc-300">
                  {hostLocked ? (
                    <Lock className="w-3.5 h-3.5 text-amber-300" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5 text-emerald-300" />
                  )}
                  {hostLocked
                    ? tx(language, 'Chế độ: Khóa DJ Chủ phòng', 'Mode: DJ Host Locked')
                    : tx(language, 'Chế độ: Cộng tác mở', 'Mode: Collaborative Jam')}
                </span>
                {isHost && (
                  <button
                    type="button"
                    onClick={() => setJamHostLock(!hostLocked)}
                    className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/18 text-[10.5px] font-semibold text-white transition"
                  >
                    {hostLocked
                      ? tx(language, 'Mở khóa', 'Unlock')
                      : tx(language, 'Khóa DJ', 'Lock DJ')}
                  </button>
                )}
              </div>
            </div>

            {/* Connected Peers */}
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>
                  {tx(
                    language,
                    `Thành viên đang nghe (${jamRoom.peers.length})`,
                    `Connected Listeners (${jamRoom.peers.length})`
                  )}
                </span>
              </div>
              <div className="space-y-1.5">
                {jamRoom.peers.map((peer) => (
                  <div
                    key={peer.id}
                    className="p-2.5 rounded-xl bg-[#1c1c22] border border-white/6 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        style={{ backgroundColor: peer.color }}
                        className="w-7 h-7 rounded-full text-black font-bold text-xs flex items-center justify-center"
                      >
                        {peer.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                          <span>{peer.name}</span>
                          {peer.id === jamPeerId && (
                            <span className="text-[10px] text-zinc-400">
                              {tx(language, '(Bạn)', '(You)')}
                            </span>
                          )}
                          {peer.isHost && <Crown className="w-3 h-3 text-amber-400" />}
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          {peer.isHost
                            ? tx(language, 'DJ Chủ phòng', 'Room DJ Host')
                            : tx(language, 'Đang đồng bộ', 'Synced Listener')}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-[#1DB954]">
                      ~{peer.latencyMs}ms
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={leaveJamSession}
              className="w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{tx(language, 'Rời Phòng Jam', 'Leave Jam Session')}</span>
            </button>
          </>
        )}
      </div>
    </aside>
  );
};
