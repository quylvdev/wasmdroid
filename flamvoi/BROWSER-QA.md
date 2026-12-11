# Preflight trình duyệt WasmDroid (chỉ local)

**Dành cho ai:** người chuẩn bị chạy bản Android của nhánh `flamvoi/android-baseline`. Preflight là một trang độc lập, không gắn vào site, không tải kernel/image, không dùng tài khoản, không tự chạy guest. Chọn **Kiểm tra trên máy này** để thử các API ngay trong trình duyệt đang mở.

**Dùng trên máy phát triển**, từ gốc repo:

```sh
node flamvoi/browser-preflight-server.mjs
```

Mở đúng địa chỉ 127.0.0.1 mà lệnh in. Cổng được chọn tự động, chỉ lắng nghe loopback; chỉ phục vụ chính trang preflight. Không phục vụ repo, không dùng tunnel. Nhấn Ctrl+C để dừng. Mở HTML bằng file:// vẫn thử được một số API nhưng không tạo được các header cách ly của máy chủ. localhost trên điện thoại là chính điện thoại, không phải Mac. Chỉ kiểm tra trên Xiaomi khi có đường dẫn **cục bộ trên chính máy thử** hoặc origin thử nghiệm riêng đã được phê duyệt. Không thay đổi cờ an toàn của trình duyệt để được kết quả đạt.

**Trang đo gì:** WebAssembly/BigInt; JSPI thực sự gọi hàm bất đồng bộ và tiếp tục trả kết quả; WebGL2 qua OffscreenCanvas; isolation/SAB, Worker và Atomics.waitAsync mà trang Android upstream dùng trước khi boot. Đây là điều kiện của launcher Android hiện tại, không nhất thiết của mọi chế độ unkernel. Không suy đoán GPU qua model/UA; không truy vấn tên driver. "Có OPFS" chỉ là API tồn tại. Hạn mức là ước tính làm tròn của origin/port hiện tại (có thể khác origin chạy Android), không phải dung lượng thật hoặc cam kết khôi phục. Không thử xin dung lượng lâu dài hay mở/ghi file. Không tự nhận diện chính sách thiết bị/iOS, worker lồng nhau, GPU capset của snapshot hoặc đủ RAM; kết quả đạt **không bảo đảm boot**.

**Đối chiếu khi nâng upstream** (unkernel `b93d314`): `js/core/support.ts` (Wasm + BigInt + JSPI); `js/core/gl.ts:probeWebGl2` (OffscreenCanvas); `js/web/cpu.ts:webCpuBlocker` và `web/src/android.ts` (launcher kiểm tra worker/chia sẻ bộ nhớ).

**Kiểm tra tự động**: `node --test flamvoi/browser-preflight.test.mjs`. Test DOM mô phỏng giao diện, nhánh thiếu API, lỗi WebGL, JSPI hỏng/treo, hạn mức không biết và điểm truy cập HTTP cục bộ. Nếu Node có JSPI, test còn chạy module Wasm thật; Node không có JSPI sẽ skip riêng test đó. Không tính các kết quả này là smoke test Android.

## Các gate phải chạy bằng bản Android thật trước khi phát hành

| Gate | Thao tác / bằng chứng chấp nhận |
| --- | --- |
| Tải có chủ ý | Dùng profile kiểm thử sạch. Mở trang đầu: trước khi bấm tải không được có request kernel/image; ghi URL logic, kích thước và SHA-256 của artifact sau khi tải. |
| Cold và warm | Cố định cùng build, máy, origin, phiên bản trình duyệt, số CPU. Ghi thời gian tải riêng; đo từ bấm khởi động đến Home rồi mở Calculator và xác nhận nhận thao tác. Tách cold (không cache/dữ liệu, profile test mới) và warm (mở lại); ghi từng lần, không chỉ lần tốt nhất. |
| APK | Cài APK demo tự xây được phép, không có tài khoản hay quyền nhạy cảm; mở, xác nhận UI, ghi package/version, đóng/mở lại. Đây không phải kiểm chứng kết nối ADB từ PC. |
| Lưu và mở offline | Chỉ trong profile thử, giữ cùng origin/port và xác nhận đủ chỗ. Lưu một dấu mốc không nhạy cảm trong guest, đóng hết tab, ngắt mạng ngoài, mở lại từ origin đó khi localhost nếu cần vẫn hoạt động. Xác nhận dấu mốc và app còn, không phải boot lại từ đầu. Ghi riêng trường hợp trình duyệt không giữ dữ liệu. |
| Xiaomi và desktop | Trên từng máy: Home, input, Calculator, khung hình đúng; chuyển nền, trở lại; theo dõi crash/mất context/tab bị hệ điều hành thu hồi. Không dùng kết quả Mac đại diện cho Xiaomi. |
| Phạm vi | Không bật relay, ADB/SSH qua mạng, không deploy domain. APK, persistence, cold/warm và hiệu năng trên từng máy cần bằng chứng riêng. Bộ chẩn đoán không biến các gate này thành đã đạt. |
