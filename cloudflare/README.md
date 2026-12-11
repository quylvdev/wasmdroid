# Git → Cloudflare: bản Android thử riêng cho chủ sở hữu

**Build Git chỉ tạo Worker.** Không build lại Android/LineageOS, không đóng gói kernel, EROFS (~0,95 GB) hay dữ liệu điện thoại vào Git. Android dùng CPU/RAM của máy khách. Worker đọc bộ phát hành tĩnh từ R2 riêng trên cùng origin; không có relay, chia sẻ, SSH/ADB, hoặc proxy tùy ý. Không cần bật Mac khi đã nạp xong bản phát hành. **Không sử dụng thư mục `worker/` của upstream để deploy.**

## 1. Build ngay, không cần domain, tài khoản Access hay ảnh Android

Vào thư mục này: `npm ci && npm test && npm run build` (Node 24). Build là Wrangler **dry-run**, không publish. Test dùng chữ ký thật với khóa giả cục bộ và R2 giả, không gọi API bên ngoài. Để CI chỉ build, không chọn deploy thực.

Workers Builds (dashboard): Worker **flamvoi-wasmdroid-preview**, repo/branch **quylvdev/wasmdroid :: flamvoi/cloudflare-preview**, root **cloudflare**, build command **npm test**. Chọn **npm run build** làm *Deploy command* cho lần chỉ kiểm build. Khi muốn tải Worker thật nhưng vẫn chưa mở đường vào, đổi thành **npm run cf:deploy**. Không chọn main, không bật build/preview cho nhánh phụ hoặc PR. Lần đầu phải cho Cloudflare truy cập đúng repo và tạo/bind bucket private **flamvoi-wasmdroid-private** để deploy thật. Giữ R2 public/r2.dev tắt, không gắn domain công khai vào bucket. Đừng dùng token quản trị tài khoản rộng cho build.

## 2. Một lần cho mỗi bản Android mới: chuẩn bị bộ phát hành riêng

Trên builder, dùng **bản static first-party đã biên dịch riêng**, không phải cây mã nguồn, Vite dev server, profile trình duyệt, guest data disk hay bản upstream vẫn bắt Turnstile. Ba input: (1) *thư mục sạch* chỉ chứa launcher đã biên dịch và notice/license; (2) kernel WASM đã đối chiếu; (3) EROFS **factory** đã đối chiếu. Trang cần base `/`, asset cùng origin, URL kernel/image đúng với bundle; không Wisp, captcha bên ngoài, beacon, source map, cookie đăng nhập hay snapshot cá nhân. Nếu launcher còn phụ thuộc dịch vụ bên ngoài, **dừng**; không nới CSP/Access để làm nó chạy. Kiểm tra nghĩa vụ phân phối của từng artifact; quyền dùng source không mặc nhiên cho phép tái phân phối image/APK.

Ví dụ dưới giả sử bộ build dùng hai URL mặc định của `site/build-site.sh`. Đối chiếu asset map/QA từ builder trước; nếu build dùng URL khác thì truyền chính xác `--kernel-url`, `--image-url`. Giữ SHA tin cậy từ lúc build, **không dùng hash vừa tính để tự xác nhận**. Từ `cloudflare/`:

~~~sh
node release.mjs --release android-r1 --site "$CLEAN_STATIC_DIR" \
  --kernel "$KERNEL_WASM" --kernel-url /_android/unkernel.wasm \
  --image "$FACTORY_EROFS" --image-url /files/distros/android.erofs \
  --kernel-sha256 "$EXPECTED_KERNEL_SHA256" --image-sha256 "$EXPECTED_IMAGE_SHA256"
~~~

Mặc định **không tải lên**: in danh sách URL, dung lượng và SHA-256. Duyệt **từng tên** và bộ file nguồn, không đưa file cá nhân/asset chưa được phép vào. `index.html` được ánh xạ sang `/android.html` nếu thiếu tên này. Dùng đúng thư mục input bất biến, không chỉnh trong lúc upload. Khi đã duyệt, chạy lại lệnh trên với **`--upload`**. Cần AWS CLI v2 gần đây hỗ trợ `put-object --if-none-match`, `R2_ACCOUNT_ID` và bộ thông tin xác thực chuẩn của AWS CLI **trên builder**, chỉ quyền ghi/đọc bucket riêng này; không gửi khóa qua chat/không commit. AWS CLI dùng multipart cho image lớn. Công cụ không deploy Worker: tải blob theo hash, rồi mới ghi manifest; marker bản đã tồn tại không được ghi đè. Dùng release ID mới khi đổi file. R2 lưu/truyền tải có thể tính phí theo hạn mức tài khoản.

## 3. Mở thử riêng sau khi được phép

1. Chọn **một** hostname. **Không cần DNS riêng:** dùng đúng hostname cố định `flamvoi-wasmdroid-preview.<account>.workers.dev` (không phải Version URL); trong Worker → Settings → Domains & Routes bật Cloudflare Access cho **workers.dev** hoặc tạo app Access cho chính hostname/path đầy đủ. Nếu dashboard cần bật route trước mới hiện nút Access, giữ nguyên Worker chưa cấu hình secrets để trả **503, không phục vụ file**; bật Access và xác nhận policy, rồi mới điền cấu hình runtime. **Dùng domain riêng** (tùy chọn): tạo Zero Trust **Access self-hosted app** cho toàn bộ hostname thử `android-preview.flamvoi.com`. Cả hai cách chỉ **Allow email của chủ**, không Bypass. Lấy team host và Application Audience (AUD). Đừng chỉ dựa vào một header tên người dùng: Worker xác minh chữ ký từ JWKS của team, issuer, audience, hạn dùng và email trước mỗi request.
2. Trên Worker, đặt **runtime secrets/bindings** `ACCESS_TEAM_HOST` (ví dụ `your-team.cloudflareaccess.com`, không https://), `ACCESS_AUD`, `OWNER_EMAIL`, `PREVIEW_HOST` (đúng hostname đã bảo vệ), `RELEASE_ID` (ví dụ `android-r1`). Không dùng build-time vars thay runtime secrets. Không có cấu hình hợp lệ: **503**, không truy cập R2. Có cấu hình nhưng không đúng owner/JWT: **403** (Access ngoài cùng có thể chuyển đến đăng nhập trước).
3. `wrangler.jsonc` mặc định **không route, workers_dev:false, preview_urls:false**. Chỉ sau khi có quyền mở preview: với **workers.dev**, đặt **`workers_dev:true`**, giữ **`routes:[]`** (không cần sửa DNS); kiểm tra Access đúng **Worker** mỗi lần deploy. Với **domain riêng**, giữ **`workers_dev:false`** và thêm đúng **một route/custom domain** đã bảo vệ. Cả hai luôn giữ **`preview_urls:false`** và tắt preview PR; không dùng URL của một phiên bản thay cho hostname đã bảo vệ. Không nối menu hay hostname production ở bước này. Tính năng Preview Builds tắt ở dashboard, khác với Version URL.
4. Kiểm tra từ phiên đăng xuất: HTML, kernel, asset JS, image đều không được đọc. Đăng nhập bằng chính tài khoản chủ: trang đầu nhẹ, chưa tải OS; bấm **Bắt đầu tải và chạy Android**. Kiểm tra ở DevTools: HTTP 200 HTML/JS/Wasm đúng MIME; HEAD image đúng chiều dài theo manifest; hai yêu cầu Range 1 KiB ở xa nhau đều 206 + Content-Range/độ dài/bytes khớp bản gốc; COOP/COEP đúng; không gọi Wisp/share, không lỗi CSP/đường dẫn/404 quan trọng. Cuối cùng chờ Home và bấm Calculator trên desktop rồi trên Xiaomi thật. **Build Worker thành công không chứng minh các bước này đã đạt.**

Trở lui: chuyển `RELEASE_ID` về bản đã QA. Muốn tắt hẳn, gỡ route được bảo vệ và giữ workers.dev, version URLs, PR previews, r2.dev tắt; không xóa dữ liệu người dùng. Nguồn: [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/), [Version URLs](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/), [Access JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/), [R2 multipart/S3](https://developers.cloudflare.com/r2/api/s3/api/).

Cấu hình URL không cần DNS riêng: [workers.dev và Cloudflare Access](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/).
