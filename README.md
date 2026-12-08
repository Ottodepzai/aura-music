# AuraMix Ultimate

An all-in-one **Progressive Web App (PWA)** music streaming, Dual-Deck DJ mixing, and audio-reactive WebGL2 lyrics studio built as a strict TypeScript monorepo.

## Quick Start

```bash
# Install workspace dependencies
npm install

# Launch both Backend Media/Sync/Jam API (:3001) & Frontend Vite PWA (:5173) together
npm run dev
```

Open **http://localhost:5173** in your browser.

> **PowerShell Execution Policy Tip (Windows):** If PowerShell blocks `npm.ps1`, run `npm.cmd run dev` or run inside Command Prompt / Git Bash.

## Cập nhật AuraMix qua GitHub Releases

Bản Windows x64 kiểm tra bản mới khi mở và sau mỗi 30 phút. Trong **Cài đặt → Cập nhật tự động** bạn có thể kiểm tra ngay, chọn tự tải nền và chọn tự cài khi thoát hẳn. Nếu AuraMix đang thu nhỏ ở khay hệ thống, chọn **Thoát hẳn AuraMix** hoặc **Cài đặt & Khởi động lại** để áp dụng bản đã tải.

### Dùng kho chỉ chứa bộ cài

1. Kho phát hành mặc định đã được gắn sẵn: **[Ottodepzai/aura-music](https://github.com/Ottodepzai/aura-music)**.
2. Trên Windows có Node.js 22 và các phụ thuộc đã cài (`npm ci` ở thư mục gốc), đóng gói phiên bản:
   ```powershell
   node scripts/release-update.mjs 1.0.2 --repo Ottodepzai/aura-music
   ```
3. Trong GitHub **Releases → Draft a new release**, chọn hoặc tạo tag `v1.0.2`. Đính kèm đúng ba tệp trong `release/` rồi chọn **Publish release**. Bản ổn định cần được đánh dấu **Latest**. Giữ các release trước để ứng dụng có thể tải phần chênh lệch giữa hai bộ cài.
   - `AuraMix-Setup-1.0.2.exe`
   - `AuraMix-Setup-1.0.2.exe.blockmap`
   - `latest.yml`
4. Cài bộ `.exe` lần đầu. Bộ cài đã gắn sẵn kho `Ottodepzai/aura-music` cho mọi máy. Nếu dùng bộ cài tạo trước khi có kho, vào **Cài đặt → Cập nhật tự động → GitHub Releases**, nhập `Ottodepzai/aura-music` rồi chọn **Lưu nguồn cập nhật**.
5. Lần sau, dùng số lớn hơn (ví dụ `1.0.3`) và tag tương ứng. Để đăng tự động từ máy build, đặt `GH_TOKEN` có quyền **Contents: write** trên kho phát hành và thêm `--publish` vào lệnh. Máy người nghe chỉ cần truy cập mạng.

### Tự phát hành khi mã nguồn ở trên GitHub

Đưa mã nguồn cùng `.github/workflows/release.yml` lên kho công khai. Vào **Actions → Build & Publish AuraMix Auto-Update Release → Run workflow**, nhập phiên bản, hoặc đẩy tag dạng `v1.0.3`. Workflow lấy phiên bản từ đầu vào hoặc tag, nhúng đúng tên kho, kiểm tra SHA-512 rồi tải cả ba tệp lên một bản nháp trước khi công bố. Workflow dùng `GITHUB_TOKEN` do GitHub cấp với quyền ghi nội dung kho. Khi một lần tải bị gián đoạn, chạy lại cùng phiên bản để hoàn tất bản nháp.

Trong bản build tại máy, có thể đặt nguồn chung trong `apps/desktop/extra/update-config.json` hoặc truyền `AURAMIX_GH_REPO`. Các cài đặt GitHub đã lưu dùng được sau khi khởi động lại. Cấu hình Web Portal riêng vẫn dùng được qua `--url` hoặc **Custom Server URL**.

## Highlights

1. **Spotify Desktop 3-Column UI & Mix Mode**
   - Resizable Left (`Your Library`), Center (`Mix Playlist` / `Universal Search`), and Right (`Edit Transition Studio` / `Queue` / `Jam Room`) panels.
   - Color-coded **Camelot Wheel (`1A`–`12B`)** & **BPM** pills, **`Smart DJ Sort`** harmonic path optimizer, inline transition connector pills (`Auto`, `Fade`, `Rise`, `Blend`, `Custom`), and **`Ctrl+K` Command Palette**.
2. **Sample-Accurate Dual-Deck DJ Web Audio Engine (`Deck A` + `Deck B`)**
   - 20-second ahead pre-buffering on inactive deck, `setValueCurveAtTime` volume crossfades, **45%–55% `Center bass swap`** EQ automation, resonant filter sweeps, tempo-synced echo & hall reverb washes, `±8%` pitch-locked Beatmatching, and real-time **Audition** preview over an interactive Dual-Waveform `<canvas>`.
3. **Liner-Style Full-Screen WebGL2 Shader, Kinetic Lyrics & Floating PiP**
   - 60fps custom **WebGL2 GLSL** fluid mesh shader interpolating 4 dominant colors extracted from CORS-proxied album art and pulsing with FFT bass energy (auto-pauses when `document.hidden`).
   - Zero-React-re-render `requestAnimationFrame` word/syllable kinetic lyrics, Romanization/Translation toggle, real-time Mid-Side Karaoke vocal attenuation, PNG **Share Lyric Card** exporter, and **Document Picture-in-Picture** mini-player.
4. **Audiophile DSP Lab, Offline Vault, Multi-Platform Sync, Jam Rooms & Wrapped**
   - 10-band Parametric EQ, Loudness Normalizer, `Slowed + Reverb`, `Nightcore`, `8D Spatial Audio`, and 4-channel procedural Ambient Soundscape Mixer (*Soft Rain*, *Vinyl Crackle*, *Late-Night Cafe*, *Focus Air*).
   - **OPFS + IndexedDB Offline Vault**, drag-and-drop local audio BPM/Camelot analyzer, `.m4a`/`.wav`/`.mp3` file export, live **SSE** Spotify & YouTube Music playlist importer + mismatch swapper, **WebSocket Jam Rooms** (`±150ms` drift tolerance), Focus/Sleep timers, and local SQLite **Your Wrapped** analytics.
