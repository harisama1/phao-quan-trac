# Web theo dõi phao — hướng dẫn

Trang web: `index.html` (một file, tiếng Anh), đặt trên GitHub Pages.
Số liệu nằm trên **ThingSpeak**: board gửi lên, trang web đọc về.

```
Board ESP32-C3 ──gửi số liệu──▶ ThingSpeak kênh "Buoy data"   ──đọc──▶ Trang web (guest + admin)
       ▲                                                                   │
       └──────đọc ngưỡng──── ThingSpeak kênh "Buoy config" ◀──admin lưu────┘
```

## Tài khoản trên trang

| Tài khoản | Mật khẩu | Được làm gì |
|---|---|---|
| guest | 1 | Xem số liệu, biểu đồ, tải CSV |
| admin | 1 | Như guest + mục **Settings**: ngưỡng pH, nhiệt độ, độ đục, chu kỳ gửi, bật/tắt cảnh báo |

Đăng nhập chỉ là màn hình chia quyền cho đề tài, **không phải bảo mật thật**: ai mở mã nguồn trang
cũng thấy mật khẩu và khoá ghi của kênh cấu hình. Kẻ xấu nhiều nhất chỉ đổi được ngưỡng, không sửa được số liệu đo.

## Bước 1. Tạo 2 kênh ThingSpeak (làm 1 lần)

1. Vào https://thingspeak.mathworks.com → Sign Up (miễn phí, dùng email).
2. **Channels → New Channel**, tên `Buoy data`, bật 5 trường:

   | Field | Tên |
   |---|---|
   | 1 | pH |
   | 2 | Temperature |
   | 3 | Turbidity |
   | 4 | Oxygen (simulated) |
   | 5 | Alarm |

   Save → tab **Sharing** → chọn *Share channel view with everyone* (Public).
   Ghi lại **Channel ID** và **Write API Key** (tab *API Keys*).
3. Tạo kênh thứ hai tên `Buoy config`, bật 7 trường:

   | Field | Tên |
   |---|---|
   | 1 | pH min |
   | 2 | pH max |
   | 3 | Temp min |
   | 4 | Temp max |
   | 5 | Turbidity max |
   | 6 | Send interval (min) |
   | 7 | Alarm on |

   Cũng để **Public**. Ghi lại **Channel ID** và **Write API Key**.

## Bước 2. Điền vào trang web và firmware

- `index.html`, đầu phần `<script>`:
  - `DATA_CHANNEL` = Channel ID kênh *Buoy data*
  - `CONFIG_CHANNEL` = Channel ID kênh *Buoy config*
  - `CONFIG_WRITE_KEY` = Write API Key kênh *Buoy config* (**không** dán key của kênh số liệu vào đây)
- `firmware/quantrac_c3/secrets.h`:
  - `TS_WRITE_KEY` = Write API Key kênh *Buoy data*
  - `TS_CONFIG_CHANNEL` = Channel ID kênh *Buoy config*
- Mở `firmware/quantrac_c3/quantrac_c3.ino` bằng Arduino IDE → Upload.

## Bước 3. Kiểm tra

1. Serial Monitor 115200: thấy `[ThingSpeak] Da gui (ma 200, ban ghi 1)`.
2. Mở trang, đăng nhập **admin** → Settings → **Save settings** một lần để tạo cấu hình đầu tiên.
3. Lần gửi sau, Serial Monitor in `[Config] pH 6.5-8.5, ...`: board đã nhận ngưỡng mới.

Khi chưa điền Channel ID, trang tự chạy **dữ liệu mẫu** (có dòng chữ vàng báo). Muốn xem mẫu khi đã điền: thêm `?demo=1` vào địa chỉ.

## Giới hạn của ThingSpeak miễn phí

- Mỗi kênh nhận tối đa 1 lần ghi / 15 giây (trang báo lỗi nếu admin bấm Save quá nhanh).
- Board gửi 5 phút/lần (mặc định) ≈ 288 bản ghi/ngày, trong hạn mức miễn phí.
