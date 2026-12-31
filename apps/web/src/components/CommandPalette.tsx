import { isLyricsSearchQuery, normalizeMusicText } from '@auramix/shared';
import {
  BarChart3,
  Command,
  Disc3,
  Download,
  Heart,
  Link2,
  ListMusic,
  Music2,
  PanelRight,
  Quote,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';

interface PaletteAction {
  id: string;
  label: string;
  subtitle: string;
  keywords?: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    playlists,
    activePlaylistId,
    selectPlaylist,
    openSearch,
    openRadio,
    performSearch,
    resolveUrlAndAct,
    dsp,
    updateDsp,
    applySmartDjSort,
    createReplayMix,
    setLyricsOpen,
    setWrappedModalOpen,
    setSyncModalOpen,
    setVaultModalOpen,
    setRightPanel,
    openFavoritesView,
    sponsorBlockEnabled,
    setSponsorBlockEnabled,
    setSettingsModalOpen,
    setTiktokModalOpen,
    language,
  } = useAuraStore();

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const t = (vi: string, en: string) => tx(language, vi, en);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      } else if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  const actions = useMemo<PaletteAction[]>(() => {
    const onOff = (flag: boolean) => (flag ? t('BẬT', 'ON') : t('TẮT', 'OFF'));
    const base: PaletteAction[] = [
      {
        id: 'cmd-lyrics-search',
        label: t('Tìm bài hát theo lời (Lyrics Search)', 'Search Songs by Lyrics'),
        subtitle: t(
          'Nhập một câu hát bạn nhớ (hỗ trợ tiếng Việt có dấu hoặc không dấu)',
          'Find songs from any lyric phrase you remember'
        ),
        keywords: 'lyrics search tim loi bai hat cau hat',
        icon: <Quote className="w-4 h-4 text-teal-300" />,
        run: () => openSearch('lyrics-search'),
      },
      {
        id: 'cmd-radio-builder',
        label: t('Mở Tạo Radio tùy chỉnh', 'Open Custom Radio Builder'),
        subtitle: t(
          'Kết hợp tối đa 6 hạt giống bài hát, nghệ sĩ hoặc thể loại',
          'Blend up to 6 song, artist, or genre seeds into a fresh station'
        ),
        keywords: 'radio builder dai phat hat giong',
        icon: <Radio className="w-4 h-4 text-teal-300" />,
        run: () => openRadio(),
      },
      {
        id: 'cmd-queue',
        label: t('Mở Hàng chờ & Lịch sử nghe (Phím Q)', 'Open Queue & Listening History (Q)'),
        subtitle: t(
          'Sắp xếp hài hòa các bài sắp phát, lưu hàng chờ thành playlist',
          'Reorder upcoming tracks, harmonic-sort queue, or save queue as playlist'
        ),
        keywords: 'queue up next history hang cho tiep theo lich su',
        icon: <ListMusic className="w-4 h-4 text-[var(--aura-accent)]" />,
        run: () => setRightPanel('queue'),
      },
      {
        id: 'cmd-now-playing',
        label: t('Mở bảng Đang phát & Bài liên quan', 'Open Now Playing & Related Tracks'),
        subtitle: t(
          'Xem chi tiết BPM, tông Camelot, bài kế tiếp và gợi ý liên quan',
          'Inspect BPM, Camelot key, next track, and related songs'
        ),
        keywords: 'now playing related dang phat bai lien quan',
        icon: <PanelRight className="w-4 h-4 text-sky-300" />,
        run: () => setRightPanel('nowPlaying'),
      },
      {
        id: 'cmd-camelot-sort',
        label: t(
          'Sắp xếp Khóa Nhạc DJ cho Playlist hiện tại (Harmonic Silk Flow)',
          'Craft Signature Mix Set (Harmonic Silk Flow)'
        ),
        subtitle: t(
          'Tự động xếp bài mượt mà theo BPM và vòng tròn tông Camelot',
          'Weave AuraMix Alchemy transitions & Camelot Wheel journey'
        ),
        keywords: 'camelot bpm dj sort sap xep phoi nhac',
        icon: <Wand2 className="w-4 h-4 text-[var(--aura-accent)]" />,
        run: () => {
          if (activePlaylistId) void applySmartDjSort(activePlaylistId);
        },
      },
      {
        id: 'cmd-slowed',
        label: t(
          `Bật/Tắt Slowed + Reverb (${onOff(dsp.slowedReverb)})`,
          `Toggle Slowed + Reverb (${onOff(dsp.slowedReverb)})`
        ),
        subtitle: t(
          'Tốc độ băng từ 0.85x trầm lắng kết hợp tiếng vang phòng thu',
          '0.85x dreamy tape speed + lush studio hall convolution reverb'
        ),
        keywords: 'slowed reverb cham vang',
        icon: <Sliders className="w-4 h-4 text-violet-400" />,
        run: () => updateDsp({ slowedReverb: !dsp.slowedReverb }),
      },
      {
        id: 'cmd-nightcore',
        label: t(
          `Bật/Tắt Nightcore 1.2x (${onOff(dsp.nightcore)})`,
          `Toggle Nightcore 1.2x (${onOff(dsp.nightcore)})`
        ),
        subtitle: t(
          'Tăng tốc độ & cao độ 1.20x sôi động giàu năng lượng',
          'Pitch-unlocked 1.20x high-energy club playback'
        ),
        keywords: 'nightcore sped up nhanh',
        icon: <Sparkles className="w-4 h-4 text-pink-400" />,
        run: () => updateDsp({ nightcore: !dsp.nightcore }),
      },
      {
        id: 'cmd-8d',
        label: t(
          `Bật/Tắt Âm thanh vòm 8D (${onOff(dsp.spatial8D)})`,
          `Toggle 8D Spatial Audio (${onOff(dsp.spatial8D)})`
        ),
        subtitle: t(
          'Hiệu ứng âm thanh xoay vòng 3D quanh tai nghe',
          'Automated LFO binaural 3D orbit panning'
        ),
        keywords: '8d spatial audio am thanh vom',
        icon: <Disc3 className="w-4 h-4 text-cyan-400" />,
        run: () => updateDsp({ spatial8D: !dsp.spatial8D }),
      },
      {
        id: 'cmd-tiktok',
        label: t(
          'Mở TikTok Studio — Nghe & Tải Nhạc / Video',
          'Open TikTok Music Player & Audio/Video Downloader'
        ),
        subtitle: t(
          'Dán link TikTok hoặc tìm nhạc xu hướng để phối DJ & tải .m4a/.mp4',
          'Paste any TikTok URL or search viral TikTok sounds to DJ-mix & download .m4a/.mp4'
        ),
        keywords: 'tiktok download tai nhac video',
        icon: <Music2 className="w-4 h-4 text-pink-400" />,
        run: () => setTiktokModalOpen(true),
      },
      {
        id: 'cmd-favorites',
        label: t('Mở Danh sách Bài hát Yêu thích', 'Open Favorite / Liked Songs'),
        subtitle: t(
          'Nghe và phối DJ toàn bộ các bài hát đã thả tim',
          'View and DJ-mix all your liked tracks'
        ),
        keywords: 'favorites liked yeu thich tha tim',
        icon: <Heart className="w-4 h-4 text-rose-400" />,
        run: () => openFavoritesView(),
      },
      {
        id: 'cmd-sponsorblock',
        label: t(
          `Bật/Tắt SponsorBlock bỏ qua đoạn ngoài nhạc (${onOff(sponsorBlockEnabled)})`,
          `Toggle SponsorBlock Auto-Skip (${onOff(sponsorBlockEnabled)})`
        ),
        subtitle: t(
          'Tự động tua qua phần giới thiệu dài, thoại hoặc quảng cáo trong MV YouTube',
          'Automatically skip non-music intros, skits & sponsor segments in YouTube tracks'
        ),
        keywords: 'sponsorblock skip bo qua quang cao intro',
        icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
        run: () => setSponsorBlockEnabled(!sponsorBlockEnabled),
      },
      {
        id: 'cmd-updater',
        label: t(
          'Mở Cài đặt, Cập nhật & Sao lưu dữ liệu',
          'Open Auto-Update, Smart Plugins & Backup Hub'
        ),
        subtitle: t(
          'Kiểm tra bản cập nhật mới, cấu hình kho phát hành, xuất/nhập bản sao lưu',
          'Check for app updates, configure GitHub/Server feed, backup .auramix.json'
        ),
        keywords: 'settings update backup cai dat cap nhat sao luu',
        icon: <RefreshCw className="w-4 h-4 text-indigo-400" />,
        run: () => setSettingsModalOpen(true, 'updater'),
      },
      {
        id: 'cmd-lyrics',
        label: t(
          'Mở Sân khấu Toàn màn hình & Lời Nhạc Full (Phím F)',
          'Open Full-Screen Stage & Reactive Lyrics (F)'
        ),
        subtitle: t(
          'Đĩa than đôi, lời nhạc chạy theo nhịp và trình chỉnh lời .lrc',
          'Dual-vinyl cover flow, kinetic synced lyrics & Lyric Studio'
        ),
        keywords: 'lyrics fullscreen stage san khau loi nhac lrc',
        icon: <Sparkles className="w-4 h-4 text-amber-300" />,
        run: () => setLyricsOpen(true),
      },
      {
        id: 'cmd-sync',
        label: t(
          'Đồng bộ Playlist từ liên kết Spotify hoặc YouTube Music',
          'Import Spotify or YouTube Music Playlist URL'
        ),
        subtitle: t(
          'Tự động khớp nguồn nhạc chất lượng cao và cập nhật playlist',
          'Live SSE smart track matcher & incremental playlist sync'
        ),
        keywords: 'import sync spotify youtube playlist dong bo nhap',
        icon: <Link2 className="w-4 h-4 text-[#1DB954]" />,
        run: () => setSyncModalOpen(true),
      },
      {
        id: 'cmd-jam',
        label: t('Mở Phòng Nghe Chung Jam Room', 'Open Real-Time Jam Listening Room'),
        subtitle: t(
          'Tạo hoặc tham gia phòng nghe nhạc đồng bộ thời gian thực',
          'Host or join a WebSocket synchronized DJ session'
        ),
        keywords: 'jam room nghe chung phong nghe',
        icon: <Radio className="w-4 h-4 text-emerald-400" />,
        run: () => setRightPanel('jam'),
      },
      {
        id: 'cmd-vault',
        label: t('Mở Kho Ngoại tuyến (Offline Vault)', 'Open Offline Vault & Storage Manager'),
        subtitle: t(
          'Quản lý bài hát, lời nhạc và bộ nhớ đã tải để nghe không cần mạng',
          'Inspect cached offline audio, lyrics & waveforms'
        ),
        keywords: 'offline vault kho ngoai tuyen tai ve',
        icon: <Download className="w-4 h-4 text-sky-400" />,
        run: () => setVaultModalOpen(true),
      },
      {
        id: 'cmd-wrapped',
        label: t('Xem Thống kê Nghe nhạc Wrapped', 'View Your Local Wrapped Analytics'),
        subtitle: t(
          'Top bài hát, nghệ sĩ, biểu đồ khung giờ nghe và tông nhạc chủ đạo',
          'Top tracks, artists, hourly heatmap & Camelot signature'
        ),
        keywords: 'wrapped stats analytics thong ke lich su',
        icon: <BarChart3 className="w-4 h-4 text-[#1DB954]" />,
        run: () => setWrappedModalOpen(true),
      },
      {
        id: 'cmd-replay-mix',
        label: t('Tạo Replay Mix 30 ngày', 'Build 30-Day Replay Mix'),
        subtitle: t(
          'Ghép những bài bạn nghe nhiều nhất 30 ngày qua thành playlist DJ Mix',
          'Turn your most-played tracks from the last 30 days into a DJ-mix playlist'
        ),
        keywords: 'replay mix lich su nghe top playlist tao recap',
        icon: <Wand2 className="w-4 h-4 text-violet-300" />,
        run: () => {
          void (async () => {
            const pl = await createReplayMix();
            if (pl) selectPlaylist(pl.id);
          })();
        },
      },
    ];

    for (const pl of playlists) {
      base.push({
        id: `pl-${pl.id}`,
        label: t(`Mở Playlist: ${pl.name}`, `Jump to Playlist: ${pl.name}`),
        subtitle: t(
          `${pl.tracks.length} bài hát • ${pl.mixMode ? 'Phối DJ Mix' : 'Tiêu chuẩn'}`,
          `${pl.tracks.length} tracks • ${pl.mixMode ? 'Mixed playlist' : 'Standard'}`
        ),
        keywords: `playlist ${pl.name}`,
        icon: <ListMusic className="w-4 h-4 text-zinc-300" />,
        run: () => selectPlaylist(pl.id),
      });
    }

    const rawTrimmed = query.trim();
    if (!rawTrimmed) return base;

    const qFolded = normalizeMusicText(rawTrimmed);
    const qLower = rawTrimmed.toLowerCase();

    const filtered = base.filter((a) => {
      const hayRaw = `${a.label} ${a.subtitle} ${a.keywords ?? ''}`.toLowerCase();
      if (hayRaw.includes(qLower)) return true;
      return Boolean(qFolded && normalizeMusicText(hayRaw).includes(qFolded));
    });

    if (/^https?:\/\/|^spotify:/i.test(rawTrimmed)) {
      filtered.unshift({
        id: 'resolve-url',
        label: t(`Mở / Nhập liên kết nhạc: ${rawTrimmed}`, `Resolve & Play/Import Link: ${rawTrimmed}`),
        subtitle: t(
          'Tự động nhận diện YouTube, YouTube Music, Spotify hoặc TikTok',
          'Universal YouTube / YT Music / Spotify / TikTok resolver'
        ),
        icon: <Link2 className="w-4 h-4 text-[#1DB954]" />,
        run: () => void resolveUrlAndAct(rawTrimmed),
      });
    } else {
      if (isLyricsSearchQuery(rawTrimmed)) {
        filtered.unshift({
          id: 'search-lyrics-direct',
          label: t(`Tìm theo lời bài hát: “${rawTrimmed}”`, `Search by lyrics: “${rawTrimmed}”`),
          subtitle: t(
            'Chuyển tới tab Tìm theo lời bài hát',
            'Switch to the Search by Lyrics tab'
          ),
          icon: <Quote className="w-4 h-4 text-teal-300" />,
          run: () => {
            openSearch('lyrics-search');
            setTimeout(() => {
              const el = document.getElementById('lyrics-search-query') as HTMLInputElement | null;
              if (el) {
                const setter = Object.getOwnPropertyDescriptor(
                  window.HTMLInputElement.prototype,
                  'value'
                )?.set;
                setter?.call(el, rawTrimmed);
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.focus();
              }
            }, 40);
          },
        });
      }
      filtered.unshift({
        id: 'search-universal',
        label: t(`Tìm bài hát hoặc ca sĩ: “${rawTrimmed}”`, `Search Universal Catalog for “${rawTrimmed}”`),
        subtitle: 'YouTube Music + Spotify Smart-Match + YouTube + TikTok',
        icon: <Search className="w-4 h-4 text-[#1DB954]" />,
        run: () => void performSearch(rawTrimmed),
      });
    }

    return filtered;
  }, [
    query,
    playlists,
    activePlaylistId,
    dsp,
    sponsorBlockEnabled,
    language,
    applySmartDjSort,
    createReplayMix,
    updateDsp,
    setLyricsOpen,
    setSyncModalOpen,
    setRightPanel,
    setVaultModalOpen,
    setWrappedModalOpen,
    selectPlaylist,
    openSearch,
    openRadio,
    openFavoritesView,
    setSponsorBlockEnabled,
    setSettingsModalOpen,
    setTiktokModalOpen,
    resolveUrlAndAct,
    performSearch,
  ]);

  if (!commandPaletteOpen) return null;

  const executeItem = (item: PaletteAction | undefined) => {
    if (!item) return;
    setCommandPaletteOpen(false);
    item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Bảng lệnh nhanh', 'Command Palette')}
        className="w-full max-w-xl aura-glass-strong rounded-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
          <Command className="w-4 h-4 text-[var(--aura-accent)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(actions.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                executeItem(actions[selectedIdx]);
              }
            }}
            placeholder={t(
              'Gõ lệnh nhanh (có dấu hoặc không dấu), tìm bài hát hoặc dán link…',
              'Type a command, search any track, or paste a Spotify / YouTube link…'
            )}
            className="flex-1 bg-transparent text-sm text-white placeholder-zinc-400 outline-none"
          />
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(false)}
            aria-label={t('Đóng bảng lệnh', 'Close command palette')}
            className="text-zinc-400 hover:text-white p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {actions.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onMouseEnter={() => setSelectedIdx(idx)}
              onClick={() => executeItem(item)}
              className={`w-full px-4 py-2.5 flex items-center gap-3 text-left transition ${
                idx === selectedIdx ? 'bg-white/10 text-white' : 'text-zinc-300 hover:bg-white/5'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-[#242424] flex items-center justify-center shrink-0">
                {item.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium truncate">{item.label}</div>
                <div className="text-xs text-zinc-400 truncate">{item.subtitle}</div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
