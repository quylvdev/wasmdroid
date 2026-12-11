# FlamVoi Android — mốc khởi đầu local

Nhánh `flamvoi/android-baseline`. Giữ nguyên WasmDroid và lõi unkernel; xem `upstream.lock`.
Chỉ thử cục bộ. Không thay website FlamVoi, DNS hay Cloudflare. Không dùng snapshot đã
đăng công khai của bên khác làm bằng chứng tự build. Baseline là image upstream,
không phải Android Lite và chưa có ADB được nghiệm thu.

## Kiểm tra và build

1. Chạy `git submodule update --init` và đối chiếu `git submodule status` với lock.
2. `node --test worker/*.test.mjs flamvoi/*.test.mjs` (không cần image).
3. `unkernel/setup.sh --check` chỉ kiểm công cụ. Dùng Linux build VM riêng:
   toolchain Zig/LLVM và pnpm theo commit upstream; Android image builder cần
   quyền loop-mount, đọc EROFS và giữ SELinux xattrs. Không cấp quyền cho web runtime
   hoặc cài gói ở máy chính chỉ để chạy demo.
4. Làm theo `unkernel/guest/README.md`, mục **The android image**, để tự tạo
   kernel, image và GL runtime. Ghi lại commit, SHA-256 và phiên bản build host.
   Dùng khóa test chỉ trên builder, không đưa khóa, image hoặc snapshot vào Git.
5. Chạy `node flamvoi/cold-boot.mjs KERNEL IMAGE KERNEL_SHA256 IMAGE_SHA256`,
   lấy hash kỳ vọng từ biên bản build độc lập. Gate đòi cả `sys.boot_completed`
   và image nguyên vẹn, không chấp nhận SKIP. Đây là boot mới trong Node,
   chưa xác nhận giao diện hay tốc độ trong browser.
6. Browser: bật WebGL2 + JSPI thực, Chrome desktop rồi Xiaomi 13; xác nhận màn
   hình Home, nhập liệu, install APK thử nghiệm và lưu/mở lại. Không cấu hình
   `KW_WISP` hay đưa tài khoản thật vào lab. Nếu cold boot đạt mới thử snapshot
   tự sinh, rồi profile Lite và ADB có xác thực.

Không phát hành Android image trước khi kiểm kê giấy phép/nguồn tương ứng.
Thời gian khởi động và RAM từ README upstream không phải kết quả của nhánh này.
