# AuraMix Web Auto-Update Server & Visual Release Admin Portal (`update-server/`)

Bộ mã nguồn Web độc lập (0 phụ thuộc ngoài, chạy ngay với Node.js >= 18) cung cấp:
1. **Trang Web tải ứng dụng chính thức** (`/`): Giao diện tải bộ cài Windows `AuraMix-Setup-<version>.exe`, ghi chú phát hành, dung lượng & mã kiểm tra SHA-512.
2. **Trang Quản Trị & Chỉnh Sửa Bản Cập Nhật trực tiếp trên trình duyệt** (`/#admin`):
   - Sửa đổi số phiên bản (`1.0.1`, `1.1.0`...), tiêu đề, ghi chú cập nhật (`releaseNotes`) hoặc sửa trực tiếp `latest.yml`.
   - Kéo thả upload file `.exe` + `.blockmap` trực tiếp qua trình duyệt (tự tính mã băm SHA-512 Base64 & tạo `latest.yml` chuẩn `electron-updater`).
   - Đồng bộ 1 chạm từ thư mục `./release` và gắn URL nguồn cập nhật mặc định vào `apps/desktop/extra/update-config.json`.
3. **Kênh phân phối chuẩn Delta Blockmap** (`/releases/latest.yml`, `/releases/*.exe`, `/releases/*.blockmap`): Hỗ trợ đầy đủ HTTP `206 Partial Content` (`Accept-Ranges: bytes`) giúp mọi máy tính cài AuraMix chỉ tải phần dữ liệu thay đổi ở chế độ nền.

## Cách chạy ngay trên máy
Nhấp đúp **`Khởi động Web Update Server.cmd`** ở thư mục gốc (hoặc chạy `npm run update-server`), sau đó mở:
- Trang Web & Quản trị: `http://localhost:4010`
- Nguồn Auto-Update Feed: `http://localhost:4010/releases/`

## Cách đưa lên mạng (Cloud / VPS / Render / Railway)
- Upload thư mục `update-server/` lên Render (`render.yaml`), Railway, Fly.io hoặc VPS Docker (`Dockerfile`).
- Đặt biến môi trường `ADMIN_TOKEN` để bảo mật trang quản trị khi chạy công khai trên Internet.
- Gắn địa chỉ `https://<ten-mien-cua-ban>/releases/` vào `apps/desktop/extra/update-config.json` (hoặc bấm nút **📌 Gắn vào cấu hình App** trên giao diện Web) để mọi máy tính tải bộ cài `.exe` tự động cập nhật theo!
