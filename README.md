# Kho ảnh & video (lưu trên Google Drive)

Web tĩnh chạy trên GitHub Pages. Ảnh, video nằm trong Google Drive của người đăng nhập.
Làm lần đầu mất khoảng 15 phút.

## Bước 1. Đưa lên GitHub
1. Vào https://github.com/new, đặt tên repo `kho-anh-video`, chọn **Public**, bấm **Create repository**.
2. Bấm link **uploading an existing file**, kéo toàn bộ file trong thư mục này vào, bấm **Commit changes**.
   (Kéo các file, không kéo file zip. `index.html` phải nằm ở ngoài cùng.)
3. Vào **Settings → Pages**. Source: **Deploy from a branch**, Branch: **main**, thư mục **/(root)**, bấm **Save**.
4. Đợi 1-2 phút. Địa chỉ web: `https://TEN-GITHUB.github.io/kho-anh-video/`

## Bước 2. Tạo Client ID trên Google
1. Vào https://console.cloud.google.com, tạo project mới.
2. Tìm **Google Drive API**, bấm **Enable**.
3. Vào **Google Auth Platform** (tìm trên thanh tìm kiếm), bấm **Get started**:
   điền tên ứng dụng, email của bạn, chọn Audience là **External**.
4. Mục **Audience → Test users → Add users**: thêm Gmail bạn sẽ dùng để đăng nhập.
5. Mục **Clients → Create client**:
   - Application type: **Web application**
   - **Authorized JavaScript origins**: `https://TEN-GITHUB.github.io`
     (viết thường, không có `/kho-anh-video`, không có dấu `/` cuối)
6. Copy **Client ID** (kết thúc bằng `.apps.googleusercontent.com`). Không cần Client Secret.

## Bước 3. Gắn Client ID vào web
Trên GitHub, mở `config.js`, bấm biểu tượng bút chì, thay `DAN_CLIENT_ID_VAO_DAY.apps.googleusercontent.com`
bằng Client ID của bạn, bấm **Commit changes**. Đợi 1-2 phút rồi mở web.

## Cách dùng
- Lần đầu đăng nhập, Google báo "Google hasn't verified this app": đây là app của chính bạn,
  bấm **Continue**, rồi **tích đủ các quyền Drive**.
- Web tự tạo thư mục **Kho Anh Video** trong Drive. Đừng tự tạo trước, web chỉ nhận thư mục do nó tạo.
- Ảnh/video đã có sẵn trên Drive: chuyển chúng vào thư mục đó, bấm **Làm mới**.
  Thư mục con không được hiển thị.
- Bấm vào ảnh/video để xem đầy đủ (bấm vào ảnh để phóng to, phím ← → để chuyển ảnh), đổi tên hoặc xoá.
- Xoá là xoá vĩnh viễn khỏi Drive (không khôi phục được), dung lượng trống tăng lại ngay.
- Phía trên hiển thị dung lượng Drive còn trống.
- Web dùng quyền Drive đầy đủ để sửa/xoá được mọi file trong thư mục. Nếu đã đăng nhập bản cũ, hãy đăng nhập lại để cấp quyền mới.

## Giao diện
- Máy tính: thanh menu bên trái (tải lên, Tất cả/Ảnh/Video, danh sách album, dung lượng).
- Điện thoại: bấm nút ☰ để mở menu, nút ＋ nổi để tải lên, 📷 để chụp/quay, vuốt trái/phải khi xem ảnh.

## Tính năng
- **Kéo thả** ảnh/video từ máy vào trang để tải lên (vào đúng album đang mở).
- **Album:** bấm **+ Album** để tạo (tạo được album con). Bấm vào album để mở, bấm thanh đường dẫn để quay lại. Chỉ xoá được album đang trống.
- **Chọn nhiều:** bấm **Chọn**, bấm vào các ảnh, rồi Tải về / Chuyển album / Xoá. Tải nhiều file có thể làm trình duyệt hỏi cho phép tải nhiều file.
- **Tìm kiếm** theo tên (tìm theo đầu từ), **sắp xếp** mới nhất, cũ nhất, tên, lớn nhất.
- **Trình chiếu** và toàn màn hình trong khung xem. Trên điện thoại có nút **Chụp / quay** để đẩy thẳng vào kho.
- Dòng "Kho ảnh này" cho biết riêng thư mục của web dùng bao nhiêu dung lượng.

## Lưu ý
- Mỗi file tối đa 500MB (đổi ở `MAX_MB` trong `config.js`). Tổng dung lượng tính vào Drive của bạn.
- Web nhớ email của bạn. Lần sau mở web, nó tự đăng nhập lại nếu trình duyệt vẫn đang đăng nhập Gmail đó; nếu bị trình duyệt chặn thì bấm nút "Tiếp tục với email" (1 cú bấm). Bấm **Đăng xuất** để web quên tài khoản.
- Mỗi người đăng nhập chỉ thấy kho trong Drive của chính họ, và phải được thêm ở Test users.
  Người khác không xem được ảnh của bạn qua web này.
- Một số định dạng (HEIC, AVI, MKV, video HEVC) có thể không phát được trên trình duyệt; hãy bấm **Tải về**.
- Không dùng chế độ ẩn danh nếu trình duyệt chặn service worker.

## Lỗi thường gặp
| Lỗi | Cách sửa |
|---|---|
| `origin_mismatch` | Origin ở Bước 2.5 chưa đúng; sửa rồi đợi vài phút |
| `access_denied` | Gmail chưa nằm trong Test users |
| `Google Drive API has not been used` | Chưa Enable Drive API ở Bước 2.2 |

---

## Dành cho người sửa code

Web chỉ gồm file tĩnh, không cần cài đặt hay build. Chạy thử: `python -m http.server 5500`, mở `http://localhost:5500`.

| File | Việc của nó |
|---|---|
| `config.js` | Client ID, tên thư mục gốc trên Drive, dung lượng tối đa mỗi file. **Sửa cái này khi đổi tài khoản Google Cloud.** |
| `index.html` | Khung trang: màn đăng nhập, thanh bên, lưới ảnh, khung xem, hộp thoại. |
| `style.css` | Toàn bộ giao diện. Màu nằm ở khối `:root` đầu file; phần cuối file là bản cho điện thoại (`@media(max-width:860px)`). |
| `app.js` | Toàn bộ logic. Đầu file có bản đồ các phần. |
| `sw.js` | Service worker: gắn token Google vào yêu cầu ảnh/video để phát trực tiếp và tua được. |

**Muốn sửa gì thì xem đâu**
- Đổi màu: biến `--accent`, `--bg`, `--card`... ở đầu `style.css`.
- Đổi quyền truy cập Drive: hằng `SCOPE` ở đầu `app.js` (đổi quyền thì phải đăng nhập lại để cấp quyền mới).
- Đổi số ảnh mỗi lần tải: `pageSize: "60"` trong hàm `load()`.
- Đổi kích thước phần tải lên: hằng `CHUNK` (phải là bội số của 256KB).
- Đổi thời gian trình chiếu: số `4000` trong hàm `armSlide()`.
- Thêm kiểu sắp xếp: thêm `<option>` trong `index.html` (giá trị là tên trường Drive API `orderBy`).

**Ghi chú kỹ thuật**
- Dữ liệu nằm hoàn toàn trên Google Drive. Trình duyệt chỉ lưu email (`hint`) và token tạm (`auth3`) trong `localStorage`.
- Thư mục gốc được tìm bằng thuộc tính `appProperties.khoMedia = "1"`, nên đổi tên thư mục trên Drive vẫn không làm mất liên kết.
- Sau mỗi lần sửa `sw.js`, nhấn `Ctrl+Shift+R` (hoặc Unregister trong DevTools → Application → Service Workers) để trình duyệt nhận bản mới.
- Cập nhật web trên GitHub: sửa file, **Commit changes**, đợi 1-2 phút rồi `Ctrl+Shift+R`.
