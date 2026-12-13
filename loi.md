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

- [x] *(Đã sửa ở v1.1.9)* **Đổi ngôn ngữ dịch lời bài hát không cập nhật bản dịch mới:** Trong màn hình **Lời Nhạc Full**, khi bật song ngữ và đổi ngôn ngữ đích (ví dụ từ Tiếng Việt sang Tiếng Anh/Hàn/Nhật/Trung), ứng dụng giữ nguyên dòng dịch cũ do kiểm tra nhầm cờ `alreadyTranslated` mà không đối chiếu mã ngôn ngữ đích.
- [x] *(Đã sửa ở v1.1.9)* **Phát lại bài từ tab Lịch sử (Hàng chờ) bị lỗi nguồn Spotify/TikTok và sai thời lượng:** Danh sách **Đã phát gần đây** trong bảng Hàng chờ tự cắt tiền tố ID làm hỏng `streamId` của các bài khớp từ Spotify, bài TikTok và bản sao trong playlist, đồng thời gán cứng thời lượng tối thiểu 120 giây khiến thanh tua và điểm chuyển bài DJ bị lệch.
- [x] *(Đã sửa ở v1.1.9)* **Không nhập được tệp `.lrc` dùng dấu phẩy hoặc hai chấm cho mili-giây & lỗi gõ tiếng Việt tổ hợp (NFD) khi tìm lời:** Bộ đọc LRC trước đây bỏ qua các mốc `[mm:ss,xx]` và `[mm:ss:xx]` phổ biến, đồng thời truy vấn tìm theo lời dán từ bộ nhớ tạm dạng Unicode NFD chưa được chuẩn hóa NFC trước khi dò gợi ý tiếng Việt.
- [x] *(Đã sửa ở v1.1.9)* **Bộ lọc thư viện "Bộ Mix" ở thanh bên trái không lọc:** Chọn tab **Bộ Mix (Sets)** hiển thị giống hệt tab **Tất cả (All)** thay vì lọc đúng các danh sách phối nhạc DJ (`mixMode`).
- [x] *(Đã sửa ở v1.1.9)* **Độ lệch thời gian lời bài hát (`±0.25s`) bị đặt lại về `0` khi chuyển giữa các bản sao cùng bài và ghi thừa khóa `"0"` vào bộ nhớ:** Đã khôi phục chính xác độ lệch đã lưu theo từng bản thu ngay khi chuyển bài/tự động qua bài mới và tự dọn khóa lưu trữ khi độ lệch trở về `0`.
