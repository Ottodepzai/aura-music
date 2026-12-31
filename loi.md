# Theo dõi & Sửa lỗi AuraMix (`loi.md`)

Tệp này là nơi ghi nhận các lỗi phát sinh trong quá trình sử dụng **AuraMix**. Hệ thống tự động hằng tuần sẽ đọc tệp này, tái hiện và khắc phục triệt để từng lỗi chưa được đánh dấu `[x]`, sau đó kiểm thử lại và phát hành bản cập nhật mới lên GitHub Releases.

---

## 🛠️ Lỗi cần sửa (Ghi thêm lỗi mới bên dưới)

<!-- Ví dụ cách ghi:
- [ ] Lỗi không phát được bài hát khi chuyển nhanh giữa hai tab...
-->

*(Hiện không còn lỗi tồn đọng chưa xử lý.)*

---

## ✅ Lịch sử lỗi đã tự động phát hiện & khắc phục

- [x] *(Đã sửa ở v1.2.4)* **Điện thoại bắt buộc nhập `https://` và cần chung mạng với laptop:** Máy chủ chấp nhận đăng nhập và tài khoản qua `http://` trên mạng LAN (IP riêng, `.local`, hostname nội bộ) thay vì trả `https_required`/chuyển hướng HTTPS; máy chủ tự quảng bá qua Bonjour `_auramix._tcp` để ứng dụng iOS tự tìm và tự kết nối; nhập tay chỉ cần IP:cổng (`192.168.1.10:3001`) vì ứng dụng tự thêm `http://`; hộp thoại Điện thoại/QR ưu tiên địa chỉ `http://<IP-LAN>:3001`.
- [x] *(Đã sửa ở v1.2.4)* **Không xóa được playlist:** Nút xóa chỉ hiện khi rê chuột nên trên điện thoại/màn hình cảm ứng không bấm được — nay luôn hiển thị; khi xóa lỗi mạng/máy chủ, danh sách playlist và playlist đang chọn được khôi phục kèm thông báo lỗi thay vì xóa tạm rồi mất dữ liệu.
- [x] *(Đã sửa ở v1.2.4)* **Không cập nhật được khi GitHub ra bản mới:** Bộ cập nhật Windows gọi `quitAndInstall(true, true)` để cài im lặng rồi tự mở lại ứng dụng (trước đây chỉ thoát); API kiểm tra cập nhật trả kèm danh sách `releaseAssets` của bản phát hành và hộp thoại Cập nhật trên iPhone/iPad có nút **Tải bản iOS (.ipa)** mở trực tiếp file `.ipa` mới nhất.
- [x] *(Đã sửa ở v1.2.4)* **Màn hình khóa iPhone chỉ hiện ô trắng, không có ảnh bìa:** MediaSession dùng ảnh SVG/đường dẫn tương đối iOS không hiển thị — nay dùng ảnh JPEG/PNG tuyệt đối từ ytimg/Spotify với các kích thước `1280x720`, `640x640`, `480x360`, `320x180`… kèm mime type chuẩn.
- [x] *(Đã sửa ở v1.2.4)* **Nhập link Spotify chậm:** Hộp thoại Nhập/Đồng bộ tự đọc clipboard khi mở, có nút **Dán/Paste** và tự bắt đầu ngay khi dán link hợp lệ; máy chủ ánh xạ bài hát song song (tối đa 6 luồng) thay vì tuần tự nên playlist dài nhập nhanh hơn nhiều.
- [x] *(Đã sửa ở v1.2.4)* **Không tải được nhạc xuống trên iPhone/iPad:** WKWebView bổ sung `WKDownloadDelegate` xử lý tải file, lưu vào **Tệp → AuraMix → Downloads** và mở bảng chia sẻ; nút tải nhạc trên iOS gửi tệp blob/base64 qua cầu nối `saveFile` thay vì thẻ `<a download>` không hoạt động trong WKWebView.
- [x] *(Đã sửa ở v1.2.2)* **Đổi nguồn âm thanh (`Swap Audio Stream`) bị mất sau khi khởi động lại ứng dụng:** Trước đây `saveStreamMapping` chỉ ghi bảng ánh xạ `stream_mappings` mà không cập nhật `tracks_json` của các playlist và mục Yêu thích đã lưu trong SQLite; nay đã cập nhật đồng bộ toàn bộ playlist & Yêu thích trong cùng một giao dịch.
- [x] *(Đã sửa ở v1.2.2)* **Phòng nghe chung Jam Room bị ngắt kết nối khi đóng ngăn bên phải, hỏng liên kết mời `/?jam=CODE` lúc mới tải trang & không tự đồng bộ khi đổi bài:** Tách kết nối WebSocket Jam sang dịch vụ chạy nền bền vững (`jamClient.ts`) để giữ kết nối xuyên suốt ứng dụng, tự bắt mã mời `/?jam=CODE` ngay khi khởi động và tự động phát sóng đổi bài/tạm dừng/tua/hàng chờ theo thời gian thực.
- [x] *(Đã sửa ở v1.2.2)* **Rò rỉ luồng SSE `EventSource` khi đóng bảng Nhập/Đồng bộ Playlist & thiếu chuyển bài DJ hòa âm trên playlist mới nhập:** Quản lý vòng đời `EventSource` an toàn khi đóng hộp thoại, tự lọc bài trùng khi đồng bộ lại và tự động khởi tạo chuyển bài DJ hòa âm cho playlist nhập từ Spotify / YouTube Music / TikTok / `.m3u8`.
- [x] *(Đã sửa ở v1.2.2)* **Trình phát nổi thu nhỏ (`PipMiniPlayer`) bỏ qua độ lệch lời `lyricsOffsetSec`, thiếu lời ngoại tuyến và nhảy ngược về câu đầu tiên ở đoạn dạo nhạc:** Đồng bộ chính xác công thức `findActiveLyricLine` kèm độ lệch `±0.25s`, hỗ trợ đọc lời từ Kho Ngoại tuyến và hiển thị xem trước câu hát kế tiếp.
- [x] *(Đã sửa ở v1.2.2)* **Nghe thử chuyển bài (`Audition`) trong `TransitionStudio` vẫn kêu nền khi chuyển sang bảng khác & phát từ `OfflineVaultModal` bị dừng sau 1 bài:** Tự động dừng `stopAudition()` khi rời `TransitionStudio` và truyền đầy đủ danh sách phát nối tiếp cho Kho Ngoại tuyến.
- [x] *(Đã sửa ở v1.2.1)* **Cấu hình biến môi trường (`.env`) & Mở AuraMix trên điện thoại yêu cầu thiết lập HTTPS thủ công:** Bổ sung bộ tự động nhận diện theo từng máy (`envAutoConfig` + `localTls`) tự dò địa chỉ IP Wi-Fi/LAN thực tế, cổng trống, hầm HTTPS (Tailscale/ngrok), tự khởi chạy máy chủ HTTPS + WSS nội bộ kèm chứng chỉ X.509 v3 SAN riêng cho máy và tự động ghi đầy đủ tệp `.env` (`%APPDATA%\AuraMix\.env` hoặc `.env` gốc dự án) để quét mã QR điện thoại ngay lập tức không cần chỉnh tay.
- [x] *(Đã sửa ở v1.2.1)* **Biểu đồ Khung Giờ Nghe Nhạc (24h) trong AuraMix Wrapped không hiển thị cột chiều cao:** Sửa lỗi co chiều cao phần tử con Flexbox (`h-full` + khung cột cố định) trong `WrappedModal` giúp 24 cột mật độ giờ nghe hiển thị đúng tỷ lệ phần trăm.
- [x] *(Đã sửa ở v1.2.0)* **Lỗi không tạo được Radio khi truy cập từ điện thoại/mạng LAN qua HTTP:** Trong `RadioBuilder`, lời gọi trực tiếp `crypto.randomUUID()` gây ngoại lệ `TypeError` trên trình duyệt truy cập qua HTTP không phải Secure Context (`http://192.168.x.x`), khiến nút **Tạo danh sách radio** báo lỗi dù API vẫn trả dữ liệu bình thường.
- [x] *(Đã sửa ở v1.2.0)* **Xung đột âm lượng khi bấm Phát lại trong lúc Hẹn giờ ngủ đang giảm dần (3.5 giây):** Bộ đếm `setTimeout` trong `DualDeckAudioEngine.fadeOutAndPause` trước đây không bị hủy khi người dùng bấm phát tiếp hoặc đổi bài mới trong lúc nhạc đang nhỏ dần, làm cả hai deck bị tự động tạm dừng đột ngột sau 3.5 giây.
- [x] *(Đã sửa ở v1.2.0)* **Sao lưu & Khôi phục thư viện (`.auramix.json`) bỏ sót lời bài hát tự chỉnh (`.lrc`), ánh xạ đổi nguồn âm thanh và tùy chọn giao diện:** Đã nâng cấp cấu trúc sao lưu `schemaVersion: 2` để xuất/nhập trọn vẹn lời nhạc tự đồng bộ, nguồn âm thanh thay thế và khôi phục đầy đủ chủ đề, kiểu Click-Mix, SponsorBlock, Auto-Radio.
- [x] *(Đã sửa ở v1.2.0)* **Bảng Hẹn giờ ngủ & Pomodoro không tự đóng khi bấm ra ngoài và chưa Việt hóa:** Bổ sung xử lý đóng khi nhấp chuột bên ngoài, đồng bộ cờ `sleepEndOfTrack` khi hết giờ và hoàn thiện giao diện song ngữ Tiếng Việt / Tiếng Anh.
- [x] *(Đã sửa ở v1.2.0)* **Thống kê Wrapped hiển thị tiếng Anh cứng và khung trống khi tài khoản chưa có lịch sử nghe:** Đã song ngữ hóa toàn bộ bảng **AuraMix Wrapped**, thêm trạng thái hướng dẫn thân thiện khi chưa có lượt nghe và cho phép phát trực tiếp Top bài hát.
- [x] *(Đã sửa ở v1.1.9)* **Đổi ngôn ngữ dịch lời bài hát không cập nhật bản dịch mới:** Trong màn hình **Lời Nhạc Full**, khi bật song ngữ và đổi ngôn ngữ đích (ví dụ từ Tiếng Việt sang Tiếng Anh/Hàn/Nhật/Trung), ứng dụng giữ nguyên dòng dịch cũ do kiểm tra nhầm cờ `alreadyTranslated` mà không đối chiếu mã ngôn ngữ đích.
- [x] *(Đã sửa ở v1.1.9)* **Phát lại bài từ tab Lịch sử (Hàng chờ) bị lỗi nguồn Spotify/TikTok và sai thời lượng:** Danh sách **Đã phát gần đây** trong bảng Hàng chờ tự cắt tiền tố ID làm hỏng `streamId` của các bài khớp từ Spotify, bài TikTok và bản sao trong playlist, đồng thời gán cứng thời lượng tối thiểu 120 giây khiến thanh tua và điểm chuyển bài DJ bị lệch.
- [x] *(Đã sửa ở v1.1.9)* **Không nhập được tệp `.lrc` dùng dấu phẩy hoặc hai chấm cho mili-giây & lỗi gõ tiếng Việt tổ hợp (NFD) khi tìm lời:** Bộ đọc LRC trước đây bỏ qua các mốc `[mm:ss,xx]` và `[mm:ss:xx]` phổ biến, đồng thời truy vấn tìm theo lời dán từ bộ nhớ tạm dạng Unicode NFD chưa được chuẩn hóa NFC trước khi dò gợi ý tiếng Việt.
- [x] *(Đã sửa ở v1.1.9)* **Bộ lọc thư viện "Bộ Mix" ở thanh bên trái không lọc:** Chọn tab **Bộ Mix (Sets)** hiển thị giống hệt tab **Tất cả (All)** thay vì lọc đúng các danh sách phối nhạc DJ (`mixMode`).
- [x] *(Đã sửa ở v1.1.9)* **Độ lệch thời gian lời bài hát (`±0.25s`) bị đặt lại về `0` khi chuyển giữa các bản sao cùng bài và ghi thừa khóa `"0"` vào bộ nhớ:** Đã khôi phục chính xác độ lệch đã lưu theo từng bản thu ngay khi chuyển bài/tự động qua bài mới và tự dọn khóa lưu trữ khi độ lệch trở về `0`.
