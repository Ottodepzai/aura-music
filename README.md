<div align="center">

# 🎧 AuraMix

**Trình nghe nhạc, phối playlist hai deck & phòng thu lời nhạc đồng bộ dành cho Windows**

[![Phiên bản mới nhất](https://img.shields.io/github/v/release/Ottodepzai/aura-music?label=Release&style=for-the-badge&color=7c3aed)](https://github.com/Ottodepzai/aura-music/releases/latest)
[![Nền tảng](https://img.shields.io/badge/Windows-x64-0078D4?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/Ottodepzai/aura-music/releases/latest)
[![Electron](https://img.shields.io/badge/Electron-35-47848F?style=for-the-badge&logo=electron&logoColor=white)](#công-nghệ-sử-dụng)
[![React](https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](#công-nghệ-sử-dụng)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](#công-nghệ-sử-dụng)
[![Node.js](https://img.shields.io/badge/Node.js-22.13%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](#chạy-từ-mã-nguồn)

<br />

[**⬇️ Tải AuraMix cho Windows x64**](https://github.com/Ottodepzai/aura-music/releases/latest) · [**📱 Cài trên iPhone & iPad**](#-cài-trên-iphone--ipad) · [**📜 Lịch sử phiên bản**](https://github.com/Ottodepzai/aura-music/releases) · [**⚡ Bắt đầu nhanh**](#bắt-đầu-nghe) · [**🛠️ Chạy từ mã nguồn**](#chạy-từ-mã-nguồn)

</div>

---

**AuraMix** kết hợp trải nghiệm nghe nhạc hiện đại với khả năng **phối playlist mượt mà trên hai deck**. Bạn có thể để các bài hát nối tiếp nhau tự nhiên, hoặc mở **Transition Studio** để nghe thử đoạn chuyển, tinh chỉnh điểm vào bài theo BPM/Camelot và thêm hiệu ứng không gian Web Audio ngay theo thời gian thực.

---

## 📑 Mục lục

- [✨ Điểm nổi bật](#-điểm-nổi-bật)
- [🚀 Bắt đầu nghe](#-bắt-đầu-nghe)
- [🎛️ Tính năng chi tiết](#️-tính-năng-chi-tiết)
  - [Phối nhạc & Hiệu ứng âm thanh](#phối-nhạc--hiệu-ứng-âm-thanh)
  - [Khám phá nhạc thịnh hành](#khám-phá-nhạc-thịnh-hành)
  - [Tìm nhạc, Tạo Radio & Chỉnh lời](#tìm-nhạc-tạo-radio--chỉnh-lời)
  - [Tài khoản, Ngoại tuyến & Cập nhật](#tài-khoản-ngoại-tuyến--cập-nhật)
- [⌨️ Phím tắt nhanh](#️-phím-tắt-nhanh)
- [🧱 Công nghệ sử dụng](#-công-nghệ-sử-dụng)
- [🛠️ Chạy từ mã nguồn](#️-chạy-từ-mã-nguồn)
- [📦 Phát hành & Đóng gói Windows](#-phát-hành--đóng-gói-windows)
- [📱 Cài trên iPhone & iPad](#-cài-trên-iphone--ipad)

---

## ✨ Điểm nổi bật

| Khi bạn muốn | Trong AuraMix |
| --- | --- |
| 🎚️ **Phối một playlist liền mạch** | Xếp bài theo **BPM** và tông **Camelot**, nghe thử cách deck thứ hai vào nhạc trước khi phát. |
| 🌌 **Thay đổi không gian âm thanh** | Chọn preset **Room**, **Hall**, **Plate** hoặc **Cathedral** rồi kéo thanh **Mix** để chỉnh độ vang. |
| 🎤 **Hát theo lời đồng bộ** | Mở lời toàn màn hình theo nhịp, tự nhập tệp `.lrc` hoặc canh nhịp trực tiếp trên bản thu. |
| 📡 **Nghe nhạc khi mất mạng** | Lưu playlist vào **Offline Vault** lúc còn mạng và thưởng thức trọn vẹn khi ngoại tuyến. |
| 💾 **Chuyển dữ liệu sang máy mới** | Vào **Cài đặt → Sao lưu & Bộ nhớ** để xuất toàn bộ playlist, mục yêu thích, lời `.lrc` tự chỉnh và cài đặt DSP ra tệp `.auramix.json`. |
| 📱 **Nghe & đồng bộ đa thiết bị** | Ứng dụng iPhone/iPad **chạy độc lập, không cần máy tính hay HTTPS** — tự gọi YouTube / YouTube Music từ thiết bị — bên cạnh PWA, quét mã QR qua Wi-Fi và tách riêng dữ liệu từng tài khoản. |

---

## 🚀 Bắt đầu nghe

1. Mở trang **[Phát hành mới nhất](https://github.com/Ottodepzai/aura-music/releases/latest)**, cuộn xuống mục **Assets** và tải tệp `AuraMix-Setup-….exe`. *(Các tệp `.blockmap` và `latest.yml` chỉ dùng cho cơ chế tự động cập nhật.)*
2. Cài đặt và khởi chạy **AuraMix**. Tìm bài hát đầu tiên, thêm vài bài vào playlist rồi nhấn phát.
3. Mở **Transition Studio** để nghe thử và tinh chỉnh thời lượng **crossfade** giữa hai bài, hoặc mở bảng hiệu ứng để điều chỉnh thanh **Mix** của **Reverb**.

> [!TIP]
> Nhấn **`Ctrl + K`** ở bất kỳ đâu trong ứng dụng để mở **Bảng lệnh nhanh**.

> [!WARNING]
> Bộ cài GitHub chưa có chữ ký nhà phát hành, nên **Windows SmartScreen** có thể hiển thị cảnh báo khi mở tệp lần đầu.

---

## 🎛️ Tính năng chi tiết

### Phối nhạc & Hiệu ứng âm thanh

- **Bàn mix hai deck & Hiệu chỉnh `Tap BPM` trực tiếp (nâng cấp ở v1.2.2):** Chuyển bài tự nhiên hoặc chủ động nghe trước đoạn chuyển trong **Transition Studio**, gõ nhịp trực tiếp bằng **`Tap BPM`** hoặc bấm **`½×` / `2×`** để chuẩn hóa bài hát bị nhận diện gấp đôi/một nửa tốc độ, và bấm **Áp toàn bộ** để phủ nhanh cấu hình chuyển bài cho toàn bộ playlist.
- **Phối nhạc hài hòa & Hàng chờ thông minh:** Hỗ trợ sắp xếp playlist và **Xếp hài hòa** trực tiếp hàng chờ dựa trên **BPM** & **vòng tròn tông Camelot**, chọn **Phát tiếp theo**, đổi thứ tự bài sắp phát, **lọc nhanh không dấu** ngay trong playlist hoặc **Lưu hàng chờ thành Playlist** mới.
- **Bộ công cụ Playlist DJ & Nhập/Xuất `.M3U8` (nâng cấp ở v1.2.2):** Phát hiện và **Dọn bài trùng** *(lọc trùng cả mã stream lẫn tên/ca sĩ tiếng Việt có dấu hoặc không dấu)* chỉ bằng một cú nhấp, **Nhân bản** playlist kèm đầy đủ cấu hình chuyển bài, **Chép Setlist** kèm mốc giờ `MM:SS`, **Xuất `.M3U8`** chuẩn UTF-8 cho Rekordbox/VirtualDJ/VLC, hoặc dán bất kỳ bình luận tracklist YouTube / tệp `.m3u8` nào vào hộp thoại **Nhập Playlist** để tự động ghép nguồn âm thanh và chuyển bài DJ.
- **Phòng nghe chung Jam Room & Trình phát nổi PiP (nâng cấp ở v1.2.2):** Duy trì kết nối **Jam Room** bền vững ngay cả khi chuyển ngăn giao diện, mời bạn bè quét **mã QR HTTPS** qua Wi-Fi hoặc mở liên kết `/?jam=CODE`, bật **Khóa điều khiển DJ** để giữ quyền điều phối cho chủ phòng, và hát theo lời nhạc đồng bộ kèm thanh tua trực tiếp trên cửa sổ nổi **Picture-in-Picture**.
- **Tốc độ phát tùy chỉnh & Khóa tông giọng Pitch Lock (từ v1.2.0):** Tinh chỉnh tốc độ phát từ **`0.75×` đến `1.50×`** trong bảng DSP với chế độ **Giữ tông giọng (`Pitch Lock`)** hoặc tắt khóa tông để tạo chất âm băng từ/đĩa than, bên cạnh hai chế độ **Slowed + Reverb** và **Nightcore**.
- **Bộ xử lý Web Audio:** Tùy biến màu âm trực tiếp với EQ 10 dải, AutoEq tai nghe, âm thanh xoay 8D, 4 không gian vang (**Room**, **Hall**, **Plate**, **Cathedral**) và thanh trộn **Mix**.

### Khám phá nhạc thịnh hành

- **Bảng xếp hạng đa khu vực:** Mở **Trang chủ → Thịnh hành** để theo dõi bảng xếp hạng tuần tại **Việt Nam**, **Thế giới** và các **MV YouTube**.
- **Xu hướng TikTok:** Mục **TikTok** tổng hợp gợi ý theo xu hướng phát từ YouTube. Hỗ trợ thanh trượt, nút mũi tên và thao tác **vuốt ngang** trên điện thoại.
- **Nhạc đang hot:** Lọc bài hát và MV theo **Việt Nam** hoặc **Thế giới** trong **7** hay **30 ngày** gần nhất. Mỗi bài cần vào Top 25 YouTube Charts hoặc đạt ngưỡng lượt xem cao theo thời gian đăng. Trang chủ kiểm tra lại mỗi 5 phút khi đang mở và có nút **Làm mới**.
- **Nghe theo tâm trạng:** Chọn **Ngủ ngon**, **Thư giãn** hoặc các tâm trạng khác để nghe nhạc cùng phong cách, sau đó bấm **Lưu playlist** để giữ lại bản phối.
- **Trải nghiệm Trang chủ & Thống kê Wrapped:**
  - Ô mở nhanh dẫn thẳng tới playlist trong thư viện và nút **Xem tất cả** cho từng hàng playlist/MV.
  - **Nghe gần đây** hiển thị lịch sử theo đúng tài khoản đang đăng nhập; **Radio từ bảng xếp hạng** bỏ qua các bài vừa nghe.
  - **AuraMix Wrapped tương tác (từ v1.2.0):** Xem biểu đồ khung giờ nghe 24h, nhịp BPM đặc trưng, nhấn phát trực tiếp bất kỳ bài nào trong Top Bài Hát hoặc bấm **Lưu Top Wrapped thành Mix Set** để tạo ngay playlist phối DJ tự động.
  - **Replay Mix 30 ngày (mới ở v1.2.5):** Trong **Hàng chờ → Lịch sử** hoặc **Bảng lệnh `Ctrl + K`**, bấm **Replay Mix** để tự động ghép những bài bạn nghe nhiều nhất 30 ngày qua *(ưu tiên bài vừa nghe gần đây)* thành playlist DJ Mix kèm chuyển bài tự động.
  - **Hẹn giờ ngủ & Pomodoro nâng cao (từ v1.2.0):** Hỗ trợ đếm ngược trực tiếp, cộng nhanh **`+5m` / `+10m`**, đặt số phút tùy chỉnh (`1–240` phút) hoặc tự giảm âm lượng êm 3.5 giây khi hết bài.

### Tìm nhạc, Tạo Radio & Chỉnh lời

- **Bảng lệnh nhanh `Ctrl + K` song ngữ:** Tìm lệnh Tiếng Việt *(có dấu hoặc không dấu)* và Tiếng Anh, chuyển nhanh tới playlist, bật/tắt hiệu ứng âm thanh hoặc nhảy thẳng sang tìm bài theo lời.
- **Tìm theo lời bài hát:** Trong **Tìm kiếm**, chọn **Theo lời bài hát** và nhập một đoạn bạn nhớ. AuraMix tô sáng phần lời khớp, hỗ trợ tiếng Việt có dấu hoặc không dấu. Dùng **Theo tên bài** để tìm theo tên, nghệ sĩ hoặc liên kết.
- **Tìm kiếm tức thì (từ v1.1.0):** Gợi ý bài hát ngay khi bạn gõ. Dùng **`↑` / `↓`** + **`Enter`** để phát ngay bài gợi ý, hoặc nhấn **`Enter`** khi chưa chọn để xem đầy đủ kết quả và bài liên quan.
- **Tìm kiếm gần đây & Chia sẻ từ điện thoại (mới ở v1.2.5):** Nhấp vào ô tìm kiếm để chọn lại nhanh tối đa **8** từ khóa gần đây (có thể xóa từng mục hoặc xóa hết). Trên điện thoại (PWA), dùng **Chia sẻ → AuraMix** với liên kết Spotify / YouTube Music / TikTok để mở ngay hộp thoại nhập playlist.
- **Menu thao tác nhanh:** Tại trang tìm kiếm, **nhấp chuột phải** hoặc bấm **`⋯`** để mở các tùy chọn: **Phát tiếp theo**, **Thêm vào cuối hàng chờ**, **Lưu vào playlist** *(tự cảnh báo nếu bài đã tồn tại trong playlist)* hoặc **Đổi nguồn âm thanh**.
- **Tạo Radio tùy chỉnh:** Nhận tối đa **6** hạt giống *(bài hát đang phát, gợi ý nhanh từ Yêu thích, nghệ sĩ hoặc thể loại)* — hiển thị BPM & tông Camelot từng bài, hỗ trợ **Phát tiếp theo** hoặc **Lưu Playlist Mix** kèm chuyển bài DJ hòa âm tự động.
- **Trình canh nhịp & Chỉnh lời:** Vào **Sân khấu → Lời Nhạc Full → Chỉnh lời**.
  - Hỗ trợ dán lời, nhập/xuất tệp `.lrc` *(hỗ trợ cả mốc `.`, `,` và `:`)*, hoặc nghe nhạc và nhấn **`Ctrl + Enter`** ở đầu mỗi câu để đồng bộ nhịp.
  - Dịch đồng loạt toàn bộ mốc thời gian bằng **`−0.5s` / `+0.5s`**, hoặc tinh chỉnh độ lệch riêng cho từng bản thu bằng hai nút **`−0.25s`** và **`+0.25s`**.
  - Khi nguồn chỉ có văn bản thuần, AuraMix tự chuyển sang chế độ hiển thị lời để đọc.

### Tài khoản, Ngoại tuyến & Cập nhật

- **Tài khoản AuraMix & Sao lưu v2:** Lưu tách biệt playlist, bài yêu thích, lịch sử nghe và lời tự chỉnh trên máy chủ đang chạy AuraMix. Tính năng **Sao lưu & Khôi phục (`.auramix.json`)** xuất và phục hồi trọn vẹn playlist, bài yêu thích, lời `.lrc` tự canh nhịp, ánh xạ nguồn nhạc và toàn bộ cấu hình giao diện/DSP (hỗ trợ tệp sao lưu tới 25 MB).
- **Kho ngoại tuyến độc lập:** **Offline Vault** và các tùy chọn cá nhân được tách riêng theo từng tài khoản trên mỗi thiết bị. Hãy đảm bảo playlist đã tải xong trước khi ngắt mạng.
- **Scrobbling lên ListenBrainz (mới ở v1.2.5):** Bật trong **Cài đặt → Plugin → ListenBrainz Scrobbling**, dán **User Token** lấy từ listenbrainz.org/settings rồi bấm **Kiểm tra** để xác thực. AuraMix tự gửi trạng thái "now playing" và scrobble khi bạn nghe đủ ngưỡng; bài lỡ khi mất mạng sẽ được xếp hàng gửi bù khi có mạng trở lại.
- **Ứng dụng iPhone/iPad chạy độc lập (mới ở v1.2.6):** Ứng dụng `.ipa` mang sẵn giao diện web và một máy chủ nội bộ ngay trên thiết bị: phần giao diện và dữ liệu chạy tại `127.0.0.1` trên máy, còn tìm kiếm, lời nhạc, phát nhạc và ảnh bìa gọi thẳng YouTube / YouTube Music qua HTTPS bằng kết nối gốc của iPhone. Không cần laptop, không cần máy chủ AuraMix, không cần HTTPS hay chứng chỉ — playlist, bài yêu thích và lịch sử nghe lưu ngay trên máy.
- **Nebula mượt hơn & đẹp hơn (mới ở v1.2.7):** Giảm lag hiệu ứng particles bằng sprite nhớ cache, làm mờ nhẹ lớp backdrop và blobs, thêm cài đặt **Chất lượng hiệu ứng** (Thấp / Trung bình / Cao), thêm thanh **biểu tần âm thanh** trực tiếp trong cả hai bố cục Nebula và nút **−/+** để canh chỉnh đồng bộ lời (±5 giây).
- **Sửa lỗi mở ứng dụng trên iPhone & kiểm tra cập nhật (mới ở v1.2.8):** Ứng dụng `.ipa` không còn báo **Network.NWError 22** khi khởi động — máy chủ nội bộ giờ tự chọn cổng trống trên thiết bị thay vì ép buộc cổng cố định. Nút **Kiểm tra cập nhật** hoạt động cả khi đồng bộ với máy tính qua Wi-Fi: điện thoại được nhận diện là thiết bị di động (**Web / Mobile PWA**) và tải trực tiếp bản `.ipa` mới từ GitHub Releases thay vì bị từ chối.
- **Sửa lỗi đổi bài & animation chuyển bài mượt hơn (mới ở v1.2.9):** bấm sang bài khác khi đang phát không còn bị lần chuyển trước hủy nhầm; nếu bài mới lỗi, ứng dụng báo rõ và bài đang phát vẫn tiếp tục chạy. Animation chuyển bài không còn giật/khựng do đĩa than không bị reset góc quay khi màu bìa tải xong và màn hình lời nhạc không còn vẽ lại liên tục. Trên iPhone, bài sắp tới được tải trước link phát (prefetch) nên đổi bài nhanh và ổn định hơn.
- **Sắp xếp, kéo thả & chọn nhiều trong playlist (mới ở v1.3.0):** nắm tay nắm **⋮⋮** ở đầu mỗi bài để **kéo thả đổi thứ tự**; mở menu **Sắp xếp** để xếp nhanh theo tên bài, ca sĩ, BPM, thời lượng, khóa Camelot, ngày thêm hoặc đảo ngược thứ tự. Bấm **Chọn nhiều** để tích chọn rồi **Xóa hàng loạt**, **Thêm vào hàng chờ**, **Lưu ngoại tuyến**, hoặc dùng nút **Lên / Xuống** khi chọn đúng 1 bài. Chuyển bài DJ (transition) tự động được tạo lại cho các cặp bài đứng cạnh nhau mới.
- **Thống kê Wrapped theo thời gian (mới ở v1.3.0):** chuyển nhanh **7 ngày / 30 ngày / 1 năm / Tất cả** trong **Most Played (Wrapped)** để xem top bài hát, nghệ sĩ, khung giờ nghe và vùng BPM theo từng khoảng thời gian.
- **Tiện ích nhỏ mới ở v1.3.0:** nút **Chia sẻ** bài đang phát ngay trên thanh phát nhạc (dùng bảng chia sẻ hệ thống trên điện thoại, hoặc sao chép liên kết YouTube/Spotify khi dùng máy tính); ô **Tìm bài trong hàng chờ** để lọc nhanh hàng chờ dài; phím tắt mới **`S`** (bật/tắt ngẫu nhiên), **`R`** (đổi chế độ lặp), **`[` / `]`** (giảm/tăng tốc độ phát 0.05×) và **`0`** (về tốc độ 1.00×).
- **Chế độ Nebula mượt & đẹp lại từ đầu (mới ở v1.4.0):** bỏ toàn bộ làm mờ thời gian thực (nguyên nhân lag nặng) — nền ảnh bìa được làm mờ sẵn một lần, sao và quầng sáng vẽ bằng canvas theo từng mức chất lượng (Thấp / Trung bình / Cao, iPhone mặc định **Trung bình**), vòng đồng bộ lời chạy ~30 hình/giây và tự hạ xuống chế độ nhẹ khi máy đuối. Giao diện mới gồm nút quay lại tròn, đồng hồ lớn, thẻ **HÀNG CHỜ | LỜI BÀI HÁT**, ảnh bìa vuông có quầng sáng và viền xếp chồng nghiêng theo con trỏ, thanh điều khiển dạng viên nang nổi với thẻ bài đang phát kéo tua được, đĩa than quay và linh vật orb; thêm nút **Chia sẻ lời** xuất ảnh thẻ lời 1080×1080.
- **Hiệu ứng âm thanh Studio & Vibe Presets (mới ở v1.4.0):** thêm **Chorus**, **Flanger**, **Crossfeed** (mỗi hiệu ứng có công tắc + nút trộn 0–100%) hòa cùng Reverb, Delay, EQ 10 dải và 8D hiện có; kèm 6 **Vibe Presets** một chạm: **Studio khô**, **Mơ màng**, **Vũ trụ 8D**, **Lo-fi chill**, **Sân khấu rộng**, **Retro Flange**.
- **Sửa lỗi phát nhạc & bảng Thịnh hành trên iPhone (mới ở v1.4.0):** lỗi **"The operation is not supported"** khi đổi bài được khắc phục bằng cách chỉ trả luồng MP4/AAC và tự thử lại với đường dẫn mới; bảng **Thịnh hành** không còn bị coi là lỗi khi YouTube trả tên bảng theo ngôn ngữ địa phương và chờ tải lâu hơn trên mạng chậm.
- **Cập nhật trực tiếp trên iPhone/iPad — không cần Sideloadly (mới ở v1.4.0):** trong **Cài đặt → Cập nhật & Ngôn ngữ**, nút **Cập nhật ngay trên máy** tải gói web mới, giải nén vào bộ nhớ ứng dụng rồi tự khởi động lại với phiên bản mới (có thanh tiến trình). Lần đầu lên v1.4.0 vẫn cần cài file `.ipa` bằng Sideloadly một lần để có lớp nền mới; sau đó mọi bản cập nhật cài trực tiếp trên máy. File `.ipa` đầy đủ vẫn phát hành kèm.
- **Sửa lỗi phát nhạc trên iPhone — bấm bài là phát, không cần "Đổi nguồn âm thanh" (mới ở v1.4.1):** máy chủ nội bộ tự lấy `visitorData` + giữ cookie phiên để vượt kiểm tra bot của YouTube, gửi đủ ngữ cảnh máy khách và tự thử lại khi bị chặn tạm thời, tự làm mới đường dẫn hết hạn (403/401/410), rồi nếu vẫn không phát được thì tự tìm bản đăng khác **cùng bài hát** theo tên bài + ca sĩ. Không cần HTTPS hay Spotify, không phải chọn lại nguồn YTB.
- **Sửa màn hình toàn màn hình bị vỡ trên iPhone (mới ở v1.4.1):** vùng an toàn tai thỏ / thanh vuốt được chừa đúng, thanh nút phía trên không xuống dòng, thanh điều khiển viên nang vừa khít màn hình 360–430px, xoay ngang không còn cắt ảnh bìa / đồng hồ / dải thẻ bài hát.
- **Lời nhạc bên cạnh ảnh bìa theo phong cách Nebula (mới ở v1.4.1):** nền ảnh bìa làm mờ tràn màn hình, ảnh bìa vuông có quầng sáng theo màu bài hát, phần lời bỏ khung thẻ cũ — tiêu đề dạng thẻ có gạch chân phát sáng, cột lời chữ lớn căn thoáng mờ dần ở mép, câu đang hát sáng trắng có quầng nhẹ, tô màu từng từ theo nhịp cùng vạch tiến trình mảnh.
- **Song ngữ & Tự động cập nhật:**
  - Hỗ trợ đầy đủ giao diện **Tiếng Việt** và **Tiếng Anh**.
  - Bản Windows từ GitHub kiểm tra cập nhật khi mở ứng dụng và định kỳ **mỗi 30 phút**.
  - Tùy chỉnh kiểm tra ngay, tự tải hoặc cài khi khởi động lại tại **Cài đặt → Cập nhật & Ngôn ngữ**. Nếu ứng dụng đang thu nhỏ ở khay hệ thống, chọn **Thoát hẳn AuraMix** để áp dụng tùy chọn cài khi thoát.

> [!NOTE]
> Từ **v1.1.4**, khi chọn **Khởi động lại & cài đặt**, trình cập nhật sẽ giữ nguyên thư mục và phạm vi cài đặt hiện tại rồi tự khởi động lại AuraMix.

---

## ⌨️ Phím tắt nhanh

| Phím tắt / Thao tác | Chức năng |
| --- | --- |
| **`Ctrl + K`** | Mở bảng lệnh nhanh |
| **`↑` / `↓`** | Di chuyển qua các bài gợi ý khi tìm kiếm |
| **`Enter`** | Phát bài gợi ý đang chọn, hoặc mở trang kết quả đầy đủ |
| **`Ctrl + Enter`** | Đánh dấu đầu câu khi canh nhịp trong trình **Chỉnh lời** |
| **`−0.25s` / `+0.25s`** | Tinh chỉnh độ lệch thời gian lời cho riêng bản thu |
| **Nhấp chuột phải / `⋯`** | Mở menu thao tác bài hát trên trang tìm kiếm |
| **`S`** | Bật / tắt phát ngẫu nhiên (Shuffle) |
| **`R`** | Đổi chế độ lặp: Tắt → Tất cả → Một bài |
| **`[` / `]`** | Giảm / tăng tốc độ phát 0.05× |
| **`0`** | Đặt tốc độ phát về 1.00× |

---

## 🧱 Công nghệ sử dụng

| Lớp | Công nghệ chính |
| --- | --- |
| **Frontend (`apps/web`)** | React 19, TypeScript, Vite 6, Tailwind CSS 4, Framer Motion, Zustand, Lucide React, IndexedDB (`idb`), PWA (`vite-plugin-pwa`), Web Audio API |
| **Backend (`apps/api`)** | Node.js 22+, Hono 4, WebSocket (`ws`), SQLite (`better-sqlite3`), `youtubei.js` |
| **Desktop (`apps/desktop`)** | Electron 35, `electron-builder`, `electron-updater`, `esbuild` |
| **Dùng chung (`packages/shared`)** | TypeScript strict types & shared utilities |

---

## 🛠️ Chạy từ mã nguồn

### Yêu cầu hệ thống

- **Node.js `22.13+`** *(thuộc nhánh 22)*
- Chạy tất cả lệnh từ **thư mục gốc** của kho mã nguồn.

### Cài đặt & Khởi chạy

```sh
npm ci
npm run dev
```

Mở giao diện web tại **[http://localhost:5173](http://localhost:5173)**. Vite phục vụ giao diện trên cổng `5173` và tự động chuyển tiếp yêu cầu API sang cổng `3001`.

### Danh sách lệnh (Scripts)

| Lệnh | Mô tả |
| --- | --- |
| `npm run dev` | Chạy đồng thời API (`:3001`) và Web (`:5173`) ở chế độ phát triển |
| `npm run dev:api` | Chỉ chạy máy chủ API (`@auramix/api`) |
| `npm run dev:web` | Chỉ chạy giao diện web (`@auramix/web`) |
| `npm run build` | Build lần lượt `shared`, `api` và `web` |
| `npm run typecheck` | Kiểm tra kiểu TypeScript trên toàn bộ workspace |
| `npm run desktop:start` | Build và khởi chạy ứng dụng Electron trên Windows |
| `npm run desktop:build` | Đóng gói bộ cài Windows x64 vào thư mục `release/` |
| `npm run desktop:store` | Đóng gói gói `.appx` cho Microsoft Store |
| `npm run release:new -- X.Y.Z` | Tạo bản phát hành mới cục bộ |
| `npm run desktop:publish` | Tạo và đẩy bản phát hành tự động cập nhật |

### Cấu hình biến môi trường tự động theo máy (`.env`)

**Không cần chỉnh sửa thủ công:** Ngay khi khởi động, **AuraMix** sẽ tự động nhận diện địa chỉ mạng Wi-Fi/LAN thực tế của máy, cổng khả dụng, hầm HTTPS *(nếu máy đang bật Tailscale/ngrok)* và **tự động ghi đầy đủ tệp `.env`** phù hợp cho từng máy:
- **Bản cài đặt Windows Desktop:** tự động lưu tại `%APPDATA%\AuraMix\.env` *(đồng bộ kèm biến người dùng `AURAMIX_PUBLIC_ORIGIN` trên Windows)*.
- **Chạy từ mã nguồn (`npm run dev`):** tự động tạo và cập nhật `.env` ngay tại thư mục gốc dự án.

Bạn cũng có thể xem, quét lại mạng hoặc tùy chỉnh trực tiếp trong ứng dụng tại **Cài đặt → Sao lưu & Bộ nhớ → Biến môi trường tự động theo máy (`.env`)**.

```env
PORT=3001
AURAMIX_HTTPS_PORT=3443
AURAMIX_HOST=0.0.0.0
AURAMIX_PUBLIC_ORIGIN=https://<ip-máy-tự-nhận-diện>:3443
AURAMIX_AUTO_ORIGIN=1
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
```

| Biến môi trường | Mặc định | Mô tả |
| --- | --- | --- |
| `PORT` | `3001` | Cổng HTTP cục bộ của máy chủ API *(tự chuyển sang cổng trống nếu đang bận)* |
| `AURAMIX_HTTPS_PORT` | `3443` | Cổng HTTPS + WSS nội bộ đi kèm chứng chỉ X.509 SAN tự sinh riêng cho từng máy |
| `AURAMIX_PUBLIC_ORIGIN` | *(Tự động dò theo máy)* | Mã **QR** đăng nhập điện thoại dùng `http://<IP-LAN-của-máy>:3001` (không cần HTTPS); có thể điền địa chỉ `https://...` hoặc địa chỉ tunnel nếu bạn muốn dùng HTTPS |
| `AURAMIX_AUTO_ORIGIN` | `1` | `1`: tự động cập nhật `AURAMIX_PUBLIC_ORIGIN` khi máy đổi mạng Wi-Fi; `0`: khóa cố định tên miền Reverse Proxy riêng |
| `SPOTIFY_CLIENT_ID` | *(trống)* | Tùy chọn — Spotify Web API Client ID *(bỏ trống vẫn tự hoạt động qua bộ đọc công khai)* |
| `SPOTIFY_CLIENT_SECRET` | *(trống)* | Tùy chọn — Spotify Web API Client Secret |

> [!TIP]
> **Mở AuraMix trên điện thoại không cần cấu hình:** Bấm biểu tượng **Điện thoại** trên thanh trên cùng để quét mã QR `http://<IP-LAN>:3001` ngay trong cùng mạng Wi-Fi (không cần HTTPS, không cần chứng chỉ); ứng dụng iOS còn tự tìm máy chủ qua Bonjour. Nếu bạn dùng tên miền Reverse Proxy riêng từ Internet hoặc server công khai, chỉ cần điền địa chỉ `https://...` hoặc `http://...` vào mục **Biến môi trường tự động theo máy** trong **Cài đặt** (hoặc đặt `AURAMIX_AUTO_ORIGIN=0` trong `.env`).

### Cấu trúc Monorepo

```text
aura-music/
├── apps/
│   ├── web/         # Giao diện React, bộ phát hai deck & hiệu ứng Web Audio
│   ├── api/         # API phát nhạc, tìm kiếm & thư viện SQLite
│   ├── desktop/     # Ứng dụng Electron, khay hệ thống & bộ cài Windows
│   └── ios/         # Ứng dụng iOS/iPadOS (WKWebView) & file .ipa cài bằng Sideloadly
└── packages/
    └── shared/      # Kiểu dữ liệu & các hàm tiện ích dùng chung
```

---

## 📱 Cài trên iPhone & iPad

Có hai cách dùng AuraMix trên iPhone/iPad:

- **Ứng dụng `.ipa` qua Sideloadly (khuyến nghị — không cần Safari):** tải `AuraMix-iOS-1.4.1.ipa` trong [Phát hành mới nhất](https://github.com/Ottodepzai/aura-music/releases/latest) rồi cài bằng [Sideloadly](https://sideloadly.io) với Apple ID của bạn. Cần iPhone/iPad chạy **iOS/iPadOS 16 trở lên**, một máy tính Windows/Mac và dây cáp.
- **PWA qua Safari (không cần Apple ID hay dây cáp):** quét mã QR trong AuraMix bằng Camera rồi **Thêm vào Màn hình chính** — xem **Cách 2** ở dưới.

> [!NOTE]
> **Chạy độc lập ngay trên iPhone — không cần laptop, không cần HTTPS:** từ v1.2.6 ứng dụng `.ipa` mang sẵn toàn bộ giao diện và tự gọi trực tiếp YouTube / YouTube Music từ iPhone/iPad qua kết nối HTTPS bình thường của máy, không cần máy chủ AuraMix hay chứng chỉ. Mở ứng dụng là nghe được ngay; playlist, bài yêu thích và lịch sử nghe được lưu ngay trên thiết bị.
> **Vẫn dùng được máy chủ AuraMix trên máy tính nếu muốn:** máy tính đang mở AuraMix tự hiện trong mục **"Tìm thấy trên mạng Wi-Fi"** (tự động kết nối) hoặc nhập IP và cổng — ví dụ `192.168.1.10:3001` — qua `http://` bình thường, không cần HTTPS hay chứng chỉ.

### Cách 1: Cài file `.ipa` bằng Sideloadly (không cần Safari)

1. Trên máy tính, tải **`AuraMix-iOS-1.4.1.ipa`** trong [Phát hành mới nhất](https://github.com/Ottodepzai/aura-music/releases/latest) và cài **[Sideloadly](https://sideloadly.io)**.
2. Cắm iPhone/iPad vào máy tính bằng cáp, mở khóa máy rồi bấm **Trust** (Tin cậy).
3. Mở Sideloadly, kéo file `.ipa` vào cửa sổ, nhập **Apple ID** của bạn rồi bấm **Start**. Chờ Sideloadly ký và cài ứng dụng xong.
4. Trên iPhone/iPad, vào **Cài đặt → Cài đặt chung → VPN & Quản lý thiết bị**, bấm vào Apple ID của bạn rồi bấm **Tin cậy**.
5. Nếu ứng dụng đòi **Chế độ nhà phát triển**, bật trong **Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển**. Máy sẽ khởi động lại một lần.
6. Mở ứng dụng **AuraMix** trên iPhone/iPad: ứng dụng chạy **độc lập ngay trên thiết bị** — không cần máy tính, không cần HTTPS hay chứng chỉ. Tìm bài hát, tạo playlist và nghe nhạc ngay; playlist, bài yêu thích và lịch sử nghe được lưu ngay trên iPhone/iPad.
7. *(Tùy chọn)* Muốn dùng chung thư viện với máy tính? Trên máy tính mở AuraMix → nhấn biểu tượng **Điện thoại** (Smartphone) để xem địa chỉ `http://192.168.x.x:3001`; trong ứng dụng mở màn hình đổi chế độ (hộp thoại **Điện thoại** → **Đổi địa chỉ máy chủ…**, hoặc nút **Chọn máy chủ / chế độ khác** ở màn hình lỗi), máy chủ trên cùng Wi-Fi sẽ **tự hiện** trong mục **"Tìm thấy trên mạng Wi-Fi"**. Nếu không thấy, nhập IP và cổng — ví dụ `192.168.1.10:3001` — ứng dụng tự thêm `http://`, **không cần gõ `https://`**.
8. Nút **Tải tệp nhạc về máy** lưu bài vào **Tệp → AuraMix → Downloads** và mở bảng chia sẻ để lưu/chia sẻ; tải playlist vào **Kho Ngoại tuyến** khi còn mạng để nghe khi mất internet.

Với Apple ID miễn phí, ứng dụng hết hạn sau **7 ngày**: ký lại bằng Sideloadly y như trên là dùng tiếp, thư viện ngay trên máy vẫn còn. Khi có bản mới, mở **Cài đặt → Cập nhật & Ngôn ngữ** rồi bấm **Cập nhật ngay trên máy** — ứng dụng tự tải, cài và khởi động lại, **không cần Sideloadly** (riêng lần đầu lên v1.4.0 từ bản cũ hơn vẫn cần cài file `.ipa` bằng Sideloadly một lần để có lớp nền hỗ trợ tự cập nhật). Nếu muốn cài lại từ đầu, bấm **Bản IPA (Sideloadly)** hoặc kéo file `.ipa` mới vào Sideloadly — **đừng xóa ứng dụng trước** vì dữ liệu sẽ mất theo. Khi dùng chế độ máy chủ mà máy chủ đổi địa chỉ IP (đổi Wi-Fi), trong ứng dụng mở hộp thoại **Điện thoại** → **Đổi địa chỉ máy chủ…**, hoặc bấm **Chọn máy chủ / chế độ khác** ở màn hình báo lỗi kết nối; muốn quay lại chế độ độc lập chỉ cần chọn **Dùng AuraMix ngay trên iPhone**.

### Cách 2: PWA qua Safari (không cần Apple ID)

1. Trên máy tính, mở AuraMix → nhấn biểu tượng **Điện thoại** để hiện mã QR.
2. Trên iPhone/iPad, mở **Camera** quét mã QR rồi mở liên kết bằng **Safari**. Địa chỉ mặc định là `http://192.168.x.x:3001` — không cần HTTPS, không có cảnh báo chứng chỉ.
3. Trong Safari, nhấn **Chia sẻ** (Share) → **"Thêm vào Màn hình chính"** → đặt tên **AuraMix** → **Thêm**. Mở AuraMix từ biểu tượng trên Màn hình chính để chạy toàn màn hình như ứng dụng riêng.
4. Đăng nhập tài khoản AuraMix và nghe nhạc như bình thường.

Bản PWA tự lấy bản mới mỗi khi máy chủ cập nhật AuraMix và không có giới hạn 7 ngày.

<details>
<summary><b>🇬🇧 How to install on iPhone and iPad (English)</b></summary>
<br />

There are two ways to use AuraMix on iPhone/iPad:

- **The `.ipa` app via Sideloadly (recommended — no Safari needed):** download `AuraMix-iOS-1.4.1.ipa` from the [latest release](https://github.com/Ottodepzai/aura-music/releases/latest) and install it with [Sideloadly](https://sideloadly.io) using your own Apple ID. Requires **iOS/iPadOS 16 or later**, a Windows PC or Mac, and a cable.
- **PWA in Safari (no Apple ID or cable):** scan the QR code in AuraMix with the Camera app and **Add to Home Screen** — see **Method 2** below.

> [!NOTE]
> **Runs standalone on iPhone — no laptop and no HTTPS required:** since v1.2.6 the `.ipa` app ships the full interface and talks directly to YouTube / YouTube Music over the device's regular HTTPS connection; no AuraMix server or certificate is needed. Open the app and listen; playlists, favorites and history stay on the device.
> **The AuraMix server on your computer still works if you prefer:** the computer running AuraMix shows up automatically under **"Found on Wi-Fi"**, or type its IP and port — for example `192.168.1.10:3001` — over plain `http://`, with no HTTPS or certificate.

**Method 1: Install the `.ipa` with Sideloadly (no Safari needed)**

1. On the computer, download **`AuraMix-iOS-1.4.1.ipa`** from the [latest release](https://github.com/Ottodepzai/aura-music/releases/latest) and install **[Sideloadly](https://sideloadly.io)**.
2. Connect your iPhone/iPad with the cable, unlock it and tap **Trust**.
3. Open Sideloadly, drag the `.ipa` into the window, enter your **Apple ID** and click **Start**. Wait for Sideloadly to sign and install the app.
4. On the iPhone/iPad, go to **Settings → General → VPN & Device Management**, tap your Apple ID and tap **Trust**.
5. If the app asks for **Developer Mode**, turn it on in **Settings → Privacy & Security → Developer Mode**. The device restarts once.
6. Open the **AuraMix** app on the iPhone/iPad: it runs **standalone on the device** — no computer, no HTTPS and no certificate needed. Search, build playlists and listen right away; playlists, favorites and listening history are stored on the iPhone/iPad itself.
7. *(Optional)* Want to share the library with your computer? On the computer open AuraMix → click the **Phone** (Smartphone) icon to see the `http://192.168.x.x:3001` address; in the app open the mode switcher (the **Phone** dialog → **Change server address…**, or **Choose server / mode** on the error screen) and the host on the same Wi-Fi **appears automatically** under **"Found on Wi-Fi"**. If it doesn't show up, enter the IP and port — for example `192.168.1.10:3001` — the app adds `http://` itself.
8. The **Download track file** button saves the song to **Files → AuraMix → Downloads** and opens the share sheet; save playlists to the **Offline Vault** while online to listen without a connection.

With a free Apple ID the app stops opening after **7 days**: sign it again with Sideloadly the same way and the library on the device stays. When a new version is out, open **Settings → Updates & Language** and tap **Update on device** — the app downloads, installs and restarts by itself, **no Sideloadly needed** (only the very first move to v1.4.0 from an older build needs the `.ipa` installed once via Sideloadly to get the new native shell). To reinstall from scratch, tap **IPA (Sideloadly)** or drag the newer `.ipa` into Sideloadly — **don't delete the app first**, or its data goes with it. In server mode, if the server's IP address changes (new Wi-Fi), open the **Phone** dialog in the app → **Change server address…**, or tap **Choose server / mode** on the connection error screen; to go back to standalone just pick **Use AuraMix right on this iPhone**.

**Method 2: PWA in Safari (no Apple ID needed)**

1. On the computer, open AuraMix → click the **Phone** icon to show the QR code.
2. On the iPhone/iPad, scan the QR code with the **Camera** app and open the link in **Safari**. The default address is `http://192.168.x.x:3001` — no HTTPS and no certificate warning.
3. In Safari, tap **Share** → **Add to Home Screen** → name it **AuraMix** → **Add**. Launch AuraMix from that icon to run full screen like a standalone app.
4. Sign in with your AuraMix account and listen as usual.

The PWA picks up newer AuraMix builds the next time it opens and has no 7-day limit.

</details>

<details>
<summary><b>🇻🇳 Cách cài trên iPhone và iPad bằng tiếng Việt</b></summary>
<br />

Có hai cách dùng AuraMix trên iPhone/iPad:

- **Ứng dụng `.ipa` qua Sideloadly (khuyến nghị — không cần Safari):** tải `AuraMix-iOS-1.4.1.ipa` trong [Phát hành mới nhất](https://github.com/Ottodepzai/aura-music/releases/latest) rồi cài bằng [Sideloadly](https://sideloadly.io) với Apple ID của bạn. Cần iPhone/iPad chạy **iOS/iPadOS 16 trở lên**, một máy tính Windows/Mac và dây cáp.
- **PWA qua Safari (không cần Apple ID hay dây cáp):** quét mã QR trong AuraMix bằng Camera rồi **Thêm vào Màn hình chính** — xem **Cách 2** ở dưới.

> [!NOTE]
> **Chạy độc lập ngay trên iPhone — không cần laptop, không cần HTTPS:** từ v1.2.6 ứng dụng `.ipa` mang sẵn toàn bộ giao diện và tự gọi trực tiếp YouTube / YouTube Music từ iPhone/iPad qua kết nối HTTPS bình thường của máy, không cần máy chủ AuraMix hay chứng chỉ. Mở ứng dụng là nghe được ngay; playlist, bài yêu thích và lịch sử nghe được lưu ngay trên thiết bị.
> **Vẫn dùng được máy chủ AuraMix trên máy tính nếu muốn:** máy tính đang mở AuraMix tự hiện trong mục **"Tìm thấy trên mạng Wi-Fi"** (tự động kết nối) hoặc nhập IP và cổng — ví dụ `192.168.1.10:3001` — qua `http://` bình thường, không cần HTTPS hay chứng chỉ.

**Cách 1: Cài file `.ipa` bằng Sideloadly (không cần Safari)**

1. Trên máy tính, tải **`AuraMix-iOS-1.4.1.ipa`** trong [Phát hành mới nhất](https://github.com/Ottodepzai/aura-music/releases/latest) và cài **[Sideloadly](https://sideloadly.io)**.
2. Cắm iPhone/iPad vào máy tính bằng cáp, mở khóa máy rồi bấm **Trust** (Tin cậy).
3. Mở Sideloadly, kéo file `.ipa` vào cửa sổ, nhập **Apple ID** của bạn rồi bấm **Start**. Chờ Sideloadly ký và cài ứng dụng xong.
4. Trên iPhone/iPad, vào **Cài đặt → Cài đặt chung → VPN & Quản lý thiết bị**, bấm vào Apple ID của bạn rồi bấm **Tin cậy**.
5. Nếu ứng dụng đòi **Chế độ nhà phát triển**, bật trong **Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển**. Máy sẽ khởi động lại một lần.
6. Mở ứng dụng **AuraMix** trên iPhone/iPad: ứng dụng chạy **độc lập ngay trên thiết bị** — không cần máy tính, không cần HTTPS hay chứng chỉ. Tìm bài hát, tạo playlist và nghe nhạc ngay; playlist, bài yêu thích và lịch sử nghe được lưu ngay trên iPhone/iPad.
7. *(Tùy chọn)* Muốn dùng chung thư viện với máy tính? Trên máy tính mở AuraMix → nhấn biểu tượng **Điện thoại** (Smartphone) để xem địa chỉ `http://192.168.x.x:3001`; trong ứng dụng mở màn hình đổi chế độ (hộp thoại **Điện thoại** → **Đổi địa chỉ máy chủ…**, hoặc nút **Chọn máy chủ / chế độ khác** ở màn hình lỗi), máy chủ trên cùng Wi-Fi sẽ **tự hiện** trong mục **"Tìm thấy trên mạng Wi-Fi"**. Nếu không thấy, nhập IP và cổng — ví dụ `192.168.1.10:3001` — ứng dụng tự thêm `http://`, **không cần gõ `https://`**.
8. Nút **Tải tệp nhạc về máy** lưu bài vào **Tệp → AuraMix → Downloads** và mở bảng chia sẻ để lưu/chia sẻ; tải playlist vào **Kho Ngoại tuyến** khi còn mạng để nghe khi mất internet.

Với Apple ID miễn phí, ứng dụng hết hạn sau **7 ngày**: ký lại bằng Sideloadly y như trên là dùng tiếp, thư viện ngay trên máy vẫn còn. Khi có bản mới, mở **Cài đặt → Cập nhật & Ngôn ngữ** rồi bấm **Cập nhật ngay trên máy** — ứng dụng tự tải, cài và khởi động lại, **không cần Sideloadly** (riêng lần đầu lên v1.4.0 từ bản cũ hơn vẫn cần cài file `.ipa` bằng Sideloadly một lần để có lớp nền hỗ trợ tự cập nhật). Nếu muốn cài lại từ đầu, bấm **Bản IPA (Sideloadly)** hoặc kéo file `.ipa` mới vào Sideloadly — **đừng xóa ứng dụng trước** vì dữ liệu sẽ mất theo. Khi dùng chế độ máy chủ mà máy chủ đổi địa chỉ IP (đổi Wi-Fi), trong ứng dụng mở hộp thoại **Điện thoại** → **Đổi địa chỉ máy chủ…**, hoặc bấm **Chọn máy chủ / chế độ khác** ở màn hình báo lỗi kết nối; muốn quay lại chế độ độc lập chỉ cần chọn **Dùng AuraMix ngay trên iPhone**.

**Cách 2: PWA qua Safari (không cần Apple ID)**

1. Trên máy tính, mở AuraMix → nhấn biểu tượng **Điện thoại** để hiện mã QR.
2. Trên iPhone/iPad, mở **Camera** quét mã QR rồi mở liên kết bằng **Safari**. Địa chỉ mặc định là `http://192.168.x.x:3001` — không cần HTTPS, không có cảnh báo chứng chỉ.
3. Trong Safari, nhấn **Chia sẻ** (Share) → **"Thêm vào Màn hình chính"** → đặt tên **AuraMix** → **Thêm**. Mở AuraMix từ biểu tượng trên Màn hình chính để chạy toàn màn hình như ứng dụng riêng.
4. Đăng nhập tài khoản AuraMix và nghe nhạc như bình thường.

Bản PWA tự lấy bản mới mỗi khi máy chủ cập nhật AuraMix và không có giới hạn 7 ngày.

</details>


---

<div align="center">

Made with Muahahakiana for smooth mixes · **[⬆️ Lên đầu trang](#-auramix)**

</div>
