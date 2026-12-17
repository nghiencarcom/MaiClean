# Clean 0.3.1 · QA, sửa lỗi và kiểm thử trên Mac Studio

**Cập nhật:** 17/12/2026  
**Thiết bị:** Mac Studio M4 Max · macOS 26.6.2 · màn hình 1920 × 1080, 100 Hz  
**Bản build:** giao diện tối, tiếng Việt · cửa sổ mặc định 1440 × 900  
**Kết quả:** Ba lỗi P0 đã được xử lý. Đã chạy lại test, build ứng dụng macOS và kiểm tra các luồng trọng yếu trên bản build thật. Không xác nhận gỡ ứng dụng hoặc dọn file trong lượt kiểm thử này.

## Tóm tắt

| Hạng mục | Kết quả | Bằng chứng |
|---|---|---|
| Không tự gỡ Clean | Đã sửa | Backend nhận diện app đang chạy; Clean bị khóa trong danh sách. Tìm “Clean” trên bản build trả về checkbox bị khóa và lý do bảo vệ |
| Gỡ hàng loạt đúng phạm vi | Đã sửa | Kế hoạch của trang chỉ chứa app đã chọn; nút xem trước vô hiệu khi chưa chọn app |
| App bị ẩn bởi bộ lọc | Đã sửa | Chọn CapCut, tìm `qa-zzz`; giao diện báo 1 app bị ẩn. Bản xem trước vẫn liệt kê CapCut và ghi “Đang ẩn bởi bộ lọc” |
| Tính toán dung lượng | Đã sửa | Tổng quan chỉ ước tính ứng viên rủi ro thấp, loại trùng theo đường dẫn và giải thích giới hạn của số liệu |
| Hộp thoại xem trước | Đã sửa | Chạy theo snapshot đã duyệt; trạng thái cũ bị xóa, yêu cầu xem trước hợp lệ trước khi thực thi |
| Trợ năng và điều hướng bàn phím | Đã cải thiện | Nhãn app cho checkbox, dialog có ngữ nghĩa truy cập, giữ focus trong hộp thoại, Esc đóng và trả focus |
| Bố cục Mac | Đã chỉnh | Cửa sổ mở mặc định 1440 × 900, sidebar 224 px, danh sách gỡ có vùng cuộn và thanh thao tác cố định |
| Kiểm thử tự động | Đạt | 10/10 Vitest, 24/24 Rust; TypeScript không báo lỗi |
| Build macOS | Đạt | Tạo được bundle Clean 0.3.1, mã bundle `app.clean.desktop` |

## Kết quả xử lý lỗi P0

### 01 · Clean xuất hiện trong danh sách gỡ của chính nó — Đã sửa

Backend macOS xác định ứng dụng đang chạy từ đường dẫn thực của executable và bundle ID `app.clean.desktop`. Clean được đánh dấu là ứng dụng được bảo vệ; thao tác đóng app chính nó cũng bị chặn. Giao diện vẫn cho tìm thấy Clean để giải thích trạng thái nhưng vô hiệu hóa checkbox, hiện nhãn “Clean đang chạy” và bỏ nút thoát.

**Kiểm tra trên máy:** Trong bản build, tìm “Clean” cho thấy dòng Clean có checkbox disabled, mô tả “Không thể gỡ Clean khi ứng dụng đang chạy”, đường dẫn `/Applications/Clean.app`. Chọn tất cả không chọn Clean. Có test Rust cho nhận diện đường dẫn app đang chạy.

### 02 · Nút gỡ lấy nhầm số mục từ kế hoạch dọn chung — Đã sửa

Trang Gỡ hàng loạt dựng action plan chỉ từ các app được chọn. Thanh hành động hiển thị số app và dung lượng của các app đó, không dùng tổng số file/cache trong kế hoạch dọn máy. Khi chưa chọn app, nút xem trước bị khóa. Số mục đã chọn chung vẫn hiển thị ở thanh bên với nhãn riêng.

### 03 · Lựa chọn bị ẩn sau khi lọc — Đã sửa

Bộ đếm trang gỡ phân biệt số app đang thấy với app đã chọn đang bị bộ lọc ẩn. Hộp thoại xem trước nhận trạng thái ẩn này. Khi lựa chọn bị bỏ khỏi hộp thoại, trạng thái chọn nguồn được đồng bộ rồi bản xem trước được tính lại.

**Kiểm tra trên máy:** Chọn CapCut, nhập truy vấn không khớp `qa-zzz`; giao diện báo không có kết quả và 1 app đã chọn đang bị ẩn. Bản xem trước chỉ có CapCut, đánh dấu “Đang ẩn bởi bộ lọc”, với thao tác gỡ ứng dụng rõ ràng. Đã đóng hộp thoại mà không xác nhận gỡ.

## P1 · Kết quả xử lý

| Hạng mục | Kết quả |
|---|---|
| Ước tính dung lượng an toàn | Tổng quan giới hạn số ước tính ở ứng viên rủi ro thấp, phân loại Developer và file còn sót theo rủi ro, loại trùng đường dẫn. Nhãn và chú thích giải thích Thùng rác cần được làm trống mới giải phóng dung lượng; không tính build đang dùng |
| Kết quả xem trước cũ và phản hồi bất đồng bộ | Mỗi lần mở/xem trước có request ID; phản hồi cũ bị bỏ. Xóa summary khi mở hoặc xem lại. Không cho chạy khi chưa có summary hợp lệ, đang tải hoặc có lỗi. Thao tác bỏ mục đồng bộ lại lựa chọn nguồn |
| Phạm vi quét và quyền FDA | Làm rõ quét các thư mục được phép. Giải thích quyền “Full Disk Access” bằng nhãn dễ hiểu. Thông tin chi tiết về quyền được thu gọn |
| Checkbox và nội dung app | Checkbox có nhãn theo tên ứng dụng, các nút dung lượng/ghim/thoát có tên trợ năng; tương phản chữ phụ được tăng |
| Hộp thoại xem trước | Có role dialog, tiêu đề và aria-modal; giữ Tab trong hộp thoại, Esc để hủy và trả focus về nút đã mở |
| Bố cục thao tác | Nhóm lựa chọn nhanh được đưa lên trước banner quyền; chi tiết kỹ thuật lần quét được thu gọn |

## P2 · Kết quả xử lý

- Cảnh báo dung lượng hiển thị phần trăm đã dùng, dung lượng còn trống và ngưỡng kích hoạt.
- Trạng thái danh sách trống có lời giải thích; nút xóa điều kiện lọc có nhãn riêng.
- Thời gian sử dụng app hiển thị “Hôm nay” thay cho “0 ngày”.
- Phạm vi/quyền macOS được thu gọn để dành chỗ cho danh sách.
- Khu vực lọc và thanh thao tác được tổ chức gọn hơn; danh sách app có vùng cuộn riêng và toolbar bám khi cuộn.
- Đổi kích thước mặc định từ 1240 × 820 thành 1440 × 900; sidebar từ 256 px xuống 224 px. Cách đặt này phù hợp hơn với cửa sổ trên màn hình Mac Studio đã dùng trong phiên kiểm thử.

## Kiểm thử và build

- `npm test -- --run`: 10/10 bài Vitest đạt.
- `node_modules/.bin/tsc --noEmit`: hoàn tất, không có lỗi kiểu dữ liệu.
- `cargo test --workspace --locked --quiet`: 24/24 bài Rust đạt — clean-core 6, jobs 5, platform 4, scanner 9.
- `npm run tauri build -- --bundles app`: build thành công.
- Bundle được tạo tại [Clean.app](target/release/bundle/macos/Clean.app), phiên bản 0.3.1, bundle ID `app.clean.desktop` (kích thước xấp xỉ 15,67 MiB).

## Kiểm thử giao diện trực tiếp và giới hạn

Bản build trong thư mục `target/release/bundle/macos` đã được mở trên Mac Studio. Đã kiểm tra tự bảo vệ Clean, trạng thái lựa chọn, tìm kiếm không có kết quả, bộ đếm app ẩn và nội dung bản xem trước.

Trong lúc mở app, giao diện cũng có một bản ghi hàng đợi đã hoàn tất và mục file còn sót của Blender. Không rõ bản ghi này có từ dữ liệu cục bộ trước phiên kiểm thử hay từ lần dùng app trước; lượt kiểm thử này không khởi chạy hàng đợi, không xác nhận gỡ app, không dọn file, không đổi quyền hệ thống và không xóa dữ liệu ứng dụng. Bản `/Applications/Clean.app` không bị ghi đè bởi build kiểm thử.

Chưa kiểm tra thủ công VoiceOver, cỡ chữ macOS 200%, giao diện sáng, mọi kích thước cửa sổ nhỏ, từ chối quyền, hoặc từng nhánh lỗi/phản hồi chậm ngoài các test tự động. Vì vậy các sửa đổi trợ năng đã được kiểm tra qua cấu trúc giao diện và kiểm thử bàn phím, chưa phải chứng nhận WCAG đầy đủ.

## Đề xuất bước tiếp theo

1. Kiểm tra lại trên màn hình sáng, cửa sổ 960 × 640, cỡ chữ lớn và VoiceOver.
2. Bổ sung test mô phỏng phản hồi preview chậm/lỗi và lựa chọn thay đổi liên tục giữa hai lần xem trước.
3. Kiểm tra trên máy sạch hoặc profile thử nghiệm tách biệt để đối chiếu dữ liệu hàng đợi và file còn sót mà không đụng vào dữ liệu người dùng.
4. Trước khi phát hành, build lại từ commit phát hành và kiểm tra chữ ký/notarization theo quy trình phân phối macOS của dự án.
