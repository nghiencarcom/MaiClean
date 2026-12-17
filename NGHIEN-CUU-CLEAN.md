# Clean • Nghiên cứu đối thủ và đề xuất sản phẩm

16/12/2026 · Phạm vi là máy tính và điện thoại cá nhân, không yêu cầu root, jailbreak hay quyền quản trị thiết bị doanh nghiệp. Nghiên cứu dựa trên tài liệu công khai và mô tả của nhà phát triển. Chưa đo hiệu năng hay tỷ lệ gỡ thành công trên máy thật.

## Quyết định đề xuất

Bắt đầu trên Windows với người dùng thường xuyên cài thử phần mềm, game hoặc cần giải phóng dung lượng để cập nhật máy. Làm bản thử nghiệm Android sớm để kiểm tra quyền truy cập. Nếu nhóm thử nghiệm đầu tiên chủ yếu dùng Mac, có thể đảo thứ tự Windows và macOS.

Lời hứa sản phẩm là cho người dùng biết thứ gì đang chiếm dung lượng, chọn một lần nhiều mục, biết trước việc nào cần xác nhận và xem dung lượng thực tế sau khi dọn.

## Đối thủ và lựa chọn có sẵn

| Sản phẩm | Năng lực được công bố | Ý nghĩa cho Clean |
|---|---|---|
| [Windows Storage Sense và Cleanup recommendations](https://support.microsoft.com/en-us/windows/experience/storage-filemanagement/free-up-drive-space-in-windows) | Có sẵn trong Windows, gợi ý file tạm, file lớn, app ít dùng | Đo số bước tiết kiệm được so với công cụ có sẵn |
| [Bulk Crap Uninstaller](https://www.bcuninstaller.com/) | Miễn phí, mã nguồn mở, gỡ nhiều app, ưu tiên trình gỡ gốc, tìm phần còn sót | Đối thủ trực tiếp. Phải làm tốt khâu giải thích và xử lý khi gỡ bị gián đoạn |
| [Revo Uninstaller Pro](https://www.revouninstaller.com/products/revo-uninstaller-pro/) | Quick Uninstall cho nhiều chương trình và quét phần còn sót | Cho xem chi tiết từng mục còn sót, kể cả khi gỡ nhiều app |
| [CleanMyMac](https://cms-static.macpaw.com/support/cleanmymac/knowledgebase/uninstaller) | Gỡ app và các thành phần nằm ngoài Applications | Cho người dùng xem các file liên quan theo app và lý do liên kết |
| [Czkawka](https://github.com/qarmin/czkawka) | Rust, có thư viện lõi, tìm file lớn, trùng, ảnh và video tương tự, có bản Android | Thử tích hợp hoặc đối chiếu kết quả trước khi tự viết toàn bộ bộ quét. Kiểm tra giấy phép từng thành phần khi phân phối |
| [SD Maid SE](https://play.google.com/store/apps/details?id=eu.darken.sdmse) | Đối chiếu file trên Android với ứng dụng đã cài | Chỉ đánh dấu thư mục nghi còn sót khi có bằng chứng, mặc định bỏ chọn |
| [Batch Uninstaller](https://play.google.com/store/apps/details?id=com.kkbouu.appuninstall) | Chọn nhiều app, Android hiển thị xác nhận trước mỗi lượt gỡ | Hiển thị rõ tiến độ, cho bỏ qua và tiếp tục khi quay lại app |
| [Cleaner Kit](https://apps.apple.com/us/app/cleaner-kit-clean-up-storage/id1194582243) | Xử lý ảnh và video trên iPhone, tìm bản trùng | Chỉ đầu tư iOS nếu người dùng có nhu cầu riêng về quản lý ảnh và video |

Các tính năng gỡ hàng loạt, dò file trùng và xử lý cục bộ đã có đối thủ. Giả thuyết cần kiểm chứng là người dùng thấy dễ quyết định hơn khi có một kế hoạch chung cho cả app và file, kèm mức rủi ro và số lần phải can thiệp.

## Phạm vi theo hệ điều hành

| Nền tảng | Cách triển khai | Giới hạn cần hiển thị |
|---|---|---|
| Windows | Dùng [WinGet](https://learn.microsoft.com/en-us/windows/package-manager/winget/uninstall) với mã gói chính xác khi nhận diện chắc chắn. Ưu tiên trình gỡ chính thức của nhà phát hành cho các trường hợp khác | Có thể cần quyền quản trị, tương tác hoặc khởi động lại. Không đảm bảo gỡ im lặng mọi gói |
| macOS | [Ưu tiên trình gỡ đi kèm](https://support.apple.com/en-ie/102610). Với app độc lập, chuyển gói .app vào Thùng rác nếu được phép | Cần phân biệt app độc lập với app cài dịch vụ nền. Không tự xóa thư mục dùng chung của nhà phát hành |
| Android | Dùng [PackageInstaller](https://developer.android.com/reference/android/content/pm/PackageInstaller) theo hàng đợi, nhận kết quả trước khi chuyển mục | Thường phải xác nhận từng app. Google Play hạn chế [quyền xem toàn bộ danh sách app](https://support.google.com/googleplay/android-developer/answer/10158779?hl=en-GB) và [quyền truy cập mọi file](https://support.google.com/googleplay/android-developer/answer/10467955?hl=en). Hỗ trợ chế độ chỉ quét thư mục được cấp quyền |
| iOS | Dọn ảnh, video và file được cấp quyền. Hướng dẫn dùng [Dung lượng iPhone](https://support.apple.com/en-la/108429) | Do [cơ chế cách ly ứng dụng](https://support.apple.com/en-ie/guide/security-pdf/sec15bfe098e/1/web/1), không cung cấp gỡ app khác hay quét bộ nhớ riêng của chúng trên iPhone cá nhân |

## Luồng sử dụng mẫu

Người dùng cần thêm 10 GB trên ổ C. Clean quét và nhóm kết quả theo app, file lớn, bản trùng và file tạm. Người dùng đánh dấu một số app, lọc tiếp theo nhà phát hành rồi chọn thêm file. Màn hình duyệt giữ nguyên mọi lựa chọn và cho xem cả mục đang bị bộ lọc ẩn.

Trước khi chạy, hiển thị dung lượng ước tính theo ổ, số app có thể cần tương tác và các mục chưa biết kích thước. Tách phần chuyển vào Thùng rác vì dung lượng có thể chỉ được giải phóng khi làm trống. Nếu mục tiêu vượt lượng có thể thu hồi, báo phần còn thiếu và giữ nguyên lựa chọn an toàn.

Sau khi chạy, báo số app đã xác minh gỡ thành công, bị từ chối, cần khởi động lại hoặc chưa xác định. Đo thay đổi dung lượng trống theo ổ và ghi rõ tác vụ khác cũng có thể làm thay đổi con số này.

## Backlog

### P0 • Bản thử nghiệm Windows

1. Danh sách ứng dụng có tìm kiếm, lọc theo nhà phát hành, kích thước và ngày cài khi có dữ liệu. Chọn tất cả kết quả đang lọc, bỏ chọn riêng, ghim app cần giữ. Ẩn thành phần hệ thống, driver và runtime dùng chung khỏi thao tác chọn tất cả.
2. Hàng đợi gỡ tuần tự. Hiển thị mục đang chạy, chờ xác nhận, đã gỡ, bỏ qua, lỗi và chờ khởi động lại. Nút dừng ngăn bắt đầu mục tiếp theo. Lưu tiến độ và kiểm tra lại trạng thái cài đặt trước khi thử lại.
3. Quét thư mục người dùng chọn, liệt kê file lớn, bản trùng tuyệt đối và file tạm theo quy tắc đã kiểm thử. File lớn hoặc cũ chỉ là gợi ý. So kích thước, băm nội dung rồi so từng byte trước khi tự đề xuất bản trùng. Luôn giữ một bản.
4. Duyệt trước thao tác. Hiện đường dẫn, lý do, kích thước, khả năng khôi phục. Ưu tiên Thùng rác. Nếu không hỗ trợ, bỏ qua và yêu cầu quyết định riêng. Không hứa hoàn tác việc gỡ phần mềm.
5. Lịch sử cục bộ, báo cáo theo ổ, không tải danh sách app hoặc tên file lên máy chủ. Cho phép xóa lịch sử.

### P1 • Sau khi xác minh độ an toàn

- Chế độ nhập mục tiêu dung lượng và gợi ý ít mục nhất trong nhóm rủi ro thấp. Người dùng duyệt trước khi thực hiện.
- Quét lại sau gỡ. Phân biệt cache có thể tạo lại, cấu hình, dữ liệu cá nhân và thành phần dùng chung. Không tự chọn dữ liệu cá nhân, bản lưu game hoặc thư mục chỉ trùng tên.
- Bản đồ dung lượng theo thư mục, so sánh với lần quét trước. Nhắc khi ổ đĩa sắp đầy nếu người dùng bật.
- Android và macOS theo kết quả thử nghiệm. Android cần kiểm chứng khả năng liệt kê và gỡ app trên bản phân phối thực tế trước khi quảng bá.

### P2 • Mở rộng theo nhu cầu

- Tìm ảnh tương tự, video lớn, ảnh chụp màn hình. So sánh cạnh nhau, giữ lựa chọn thủ công cho ảnh chỉ tương tự.
- Chế độ lập trình viên cho thư mục build và cache công cụ. Tách khỏi mã nguồn, môi trường và dữ liệu dự án.
- Cân nhắc Linux theo từng trình quản lý gói khi có nhóm người dùng thử.

## Kiến trúc Rust

Dùng Cargo workspace. Lõi Rust nhận danh sách mục và khả năng do từng hệ điều hành cung cấp. Giao diện [Tauri 2](https://v2.tauri.app/develop/plugins/) có thể dùng chung nhiều màn hình. [Plugin di động](https://v2.tauri.app/develop/plugins/develop-mobile/) dùng Kotlin và Swift để gọi API hệ thống nếu cần.

| Module đề xuất | Trách nhiệm |
|---|---|
| clean-core | Mô hình app, file, bằng chứng liên kết, quy tắc bảo vệ và kế hoạch đã duyệt |
| scanner | Quét có thể hủy, giới hạn I/O, nhận diện bản trùng, tránh đếm lặp hard link |
| platform-* | Liệt kê app, kiểm tra quyền, gọi trình gỡ, chuyển file vào Thùng rác và xác minh kết quả |
| jobs | Hàng đợi tuần tự, lưu SQLite, phục hồi sau gián đoạn và báo cáo |
| ui | Duyệt kế hoạch, tiến độ, lịch sử và thông báo giới hạn theo nền tảng |

Không chạy cả ứng dụng với quyền quản trị. Chỉ yêu cầu quyền bổ sung khi tác vụ cần. Kiểm tra lại định danh và trạng thái file ngay trước thao tác. Bỏ qua file đã thay đổi, liên kết dẫn ra ngoài phạm vi, file chỉ có trên đám mây và vùng không có quyền. Không tự chạy chuỗi lệnh tùy ý từ giao diện.

## Cách kiểm chứng trước khi mở rộng

- So sánh cùng một tác vụ chọn và gỡ 10 app trên máy ảo Windows có thể khôi phục với Settings và BCUninstaller. Đo thời gian người dùng phải thao tác, số lần xác nhận, số gói còn cài và lỗi báo thành công sai.
- Tạo bộ file kiểm thử có bản trùng, hard link, liên kết vòng, thư mục đồng bộ, file đang mở và file đổi nội dung sau quét. Chặn phát hành nếu xóa ngoài phạm vi đã duyệt hoặc làm mất bản cuối.
- Mô phỏng từ chối quyền, hủy một app giữa hàng đợi, khởi động lại và thiếu trình gỡ. Kiểm tra không gỡ lại app đã hoàn tất.
- Cho người dùng thử hai màn hình, một bản theo danh mục và một bản theo mục tiêu dung lượng. Hỏi họ dự đoán thứ gì sẽ mất, thứ gì khôi phục được và còn phải xác nhận bao nhiêu lần.
- Nếu thương mại hóa, thử bản miễn phí có gỡ hàng loạt, dọn cơ bản và toàn bộ cơ chế an toàn. Thử bán giấy phép desktop một lần cho bộ lọc nâng cao, lịch quét và so sánh lịch sử. Đây là giả thuyết, chưa có dữ liệu sẵn lòng chi trả.

---

## Phụ lục • Toàn bộ cuộc trao đổi về sản phẩm

Phần trên là bản nghiên cứu tổng hợp. Phần dưới giữ lại nội dung trao đổi theo thứ tự, gồm cả ví dụ giao diện, ước tính và đề xuất ban đầu. Sáu tính năng ở phần kết luận là định hướng cho phiên bản đầu. Mục Backlog phía trên chia chúng thành các đợt triển khai P0 và P1.

**Người dùng**

Tôi muốn làm ứng dụng/app dọn rác/file trên máy tính, điện thoại bằng ngôn ngữ Rust. Đồng thời ứng dụng/app cần có tính năng chọn hàng loạt để gỡ app đã cài cho nhanh. Research đối thủ và Đề xuất tính năng giúp tôi

**Trợ lý · Cập nhật trong lúc nghiên cứu**

Mình sẽ đối chiếu các ứng dụng dọn máy và gỡ app trên từng hệ điều hành, rồi kiểm tra tài liệu nền tảng để xem Rust có thể hỗ trợ chọn và gỡ hàng loạt đến đâu.

Mình đã xác minh một giới hạn quan trọng cho thiết kế. Android cho phép chọn nhiều app nhưng thường yêu cầu xác nhận từng lần gỡ. Trên iPhone cá nhân, app bên thứ ba không có quyền gỡ app khác. Mình sẽ tách đề xuất theo nền tảng và lưu bản nghiên cứu vào thư mục dự án.

**Trợ lý · Bản tư vấn**

Mình đề xuất xây dựng **Clean – ứng dụng quản lý dung lượng, dọn file rác và gỡ cài đặt hàng loạt**, sử dụng Rust làm lõi xử lý chung cho máy tính và điện thoại.

Điểm đáng đầu tư nhất là giúp người dùng **dọn máy nhanh, biết rõ mình đang xóa gì và hạn chế xóa nhầm dữ liệu quan trọng**.

Mình đã lưu bản nghiên cứu chi tiết tại [NGHIEN-CUU-CLEAN.md](./NGHIEN-CUU-CLEAN.md).

### 1. Nghiên cứu đối thủ

| Đối thủ | Nền tảng | Điểm mạnh | Cơ hội cho Clean |
|---|---|---|---|
| [Bulk Crap Uninstaller](https://www.bcuninstaller.com/) | Windows | Miễn phí, mã nguồn mở, gỡ hàng loạt, tìm file còn sót | Đơn giản hóa trải nghiệm cho người phổ thông |
| [Revo Uninstaller Pro](https://www.revouninstaller.com/products/revo-uninstaller-pro/) | Windows | Gỡ nhiều app, quét dữ liệu còn sót | Kết hợp quản lý dung lượng và gỡ app |
| [CleanMyMac](https://cms-static.macpaw.com/support/cleanmymac/knowledgebase/uninstaller) | macOS | Dọn máy, gỡ app và thành phần liên quan | Xây dựng trải nghiệm tương tự trên nhiều nền tảng |
| [Czkawka](https://github.com/qarmin/czkawka) | Desktop, Android | Viết bằng Rust, tìm file trùng, ảnh tương tự, file lớn | Tham khảo kiến trúc và thư viện xử lý |
| [SD Maid SE](https://play.google.com/store/apps/details?id=eu.darken.sdmse) | Android | Phát hiện file rác và dữ liệu app còn sót | Làm rõ nguồn gốc và mức độ an toàn của file |
| [Batch Uninstaller](https://play.google.com/store/apps/details?id=com.kkbouu.appuninstall) | Android | Chọn nhiều app để gỡ | Tích hợp vào quy trình dọn máy tổng thể |
| [Cleaner Kit](https://apps.apple.com/us/app/cleaner-kit-clean-up-storage/id1194582243) | iOS | Dọn ảnh trùng, video, xử lý cục bộ | Tập trung vào quản lý thư viện ảnh riêng tư |

Ngoài ra, ứng dụng còn phải cạnh tranh với các công cụ có sẵn như [Windows Storage Sense](https://support.microsoft.com/en-us/windows/experience/storage-filemanagement/free-up-drive-space-in-windows) và [iPhone Storage](https://support.apple.com/en-la/108429).

#### Nhận định thị trường

Tính năng gỡ hàng loạt và tìm file trùng đã có nhiều đối thủ. Mình đề xuất tập trung vào bốn lợi thế cạnh tranh cần kiểm chứng với người dùng.

- **Nhanh và nhẹ** — Rust, xử lý song song, quét lại những phần đã thay đổi.
- **An toàn** — giải thích lý do đề xuất xóa từng file.
- **Riêng tư** — hoạt động offline, không tải dữ liệu cá nhân lên server.
- **Tiện lợi** — chọn app và file trong cùng một kế hoạch dọn máy.

### 2. Khả năng triển khai trên từng nền tảng

Đây là phần quan trọng nhất trước khi quyết định kiến trúc.

| Tính năng | Windows | macOS | Android | iOS |
|---|:---:|:---:|:---:|:---:|
| Quét file lớn | ✅ | ✅ | ✅* | ⚠️ |
| Tìm file trùng | ✅ | ✅ | ✅* | ⚠️ |
| Dọn cache hệ thống và ứng dụng | ⚠️ | ⚠️ | ⚠️ | ❌ |
| Chọn nhiều app để gỡ | ✅ | ✅ | ✅ | ❌ |
| Gỡ app không cần tương tác | ⚠️ | ⚠️ | ❌ | ❌ |
| Tìm file còn sót sau khi gỡ | ✅ | ✅ | ⚠️ | ❌ |
| Tìm ảnh tương tự | ✅ | ✅ | ✅* | ✅* |
| Phân tích dung lượng toàn ổ | ✅ | ✅ | ⚠️ | ❌ |

✅ Khả thi · ⚠️ Có giới hạn · ❌ Không hỗ trợ theo mô hình ứng dụng thông thường · * Cần quyền truy cập dữ liệu.

- **Windows:** Có thể sử dụng [WinGet](https://learn.microsoft.com/en-us/windows/package-manager/winget/uninstall) và trình gỡ chính thức của từng phần mềm. Một số app vẫn yêu cầu xác nhận.
- **macOS:** Có thể gỡ nhiều app, nhưng cần xử lý riêng những app có trình gỡ hoặc dịch vụ nền. [Tài liệu Apple](https://support.apple.com/en-ie/102610).
- **Android:** Chọn 20 app một lần được, nhưng thông thường người dùng vẫn phải xác nhận từng lượt gỡ. Google Play cũng hạn chế [quyền liệt kê ứng dụng](https://support.google.com/googleplay/android-developer/answer/10158779?hl=en-GB) và [quyền truy cập toàn bộ file](https://support.google.com/googleplay/android-developer/answer/10467955?hl=en).
- **iOS:** Do [cơ chế sandbox của Apple](https://support.apple.com/en-ie/guide/security-pdf/sec15bfe098e/1/web/1), ứng dụng thông thường không thể gỡ các app khác hoặc quét dữ liệu riêng của chúng.

**Thứ tự phát triển mình đề xuất là Windows → macOS → Android → iOS.** Nên thử nghiệm quyền truy cập Android ngay từ giai đoạn đầu.

### 3. Bộ tính năng đề xuất

#### A. Smart Clean – Dọn rác thông minh

Quét và phân loại theo từng nhóm.

| Danh mục | Ví dụ | Ưu tiên |
|---|---|---|
| Temporary Files | File tạm | P0 |
| Duplicate Files | File trùng nội dung | P0 |
| Large Files | File dung lượng lớn | P0 |
| Downloads | File tải về lâu ngày | P0 |
| App Leftovers | Dữ liệu còn sót sau khi gỡ | P1 |
| Browser Cache | Cache trình duyệt | P1 |
| System Logs | Nhật ký cũ | P1 |
| Old Installers | `.exe`, `.msi`, `.dmg`, `.apk` | P1 |
| Similar Photos | Ảnh gần giống nhau | P2 |
| Developer Cache | Cache công cụ lập trình | P2 |

Mỗi kết quả cần có mức độ an toàn.

- 🟢 **Rủi ro thấp** — cache có thể tạo lại, file tạm đã được kiểm tra.
- 🟡 **Cần xem xét** — file tải về, bộ cài cũ, dữ liệu còn sót.
- 🔴 **Được bảo vệ** — tài liệu cá nhân, dữ liệu ứng dụng, thành phần hệ thống.

File lớn hoặc lâu ngày không sử dụng không mặc nhiên được coi là rác.

#### B. Batch Uninstaller – Gỡ ứng dụng hàng loạt

Đây nên là **tính năng chủ lực** của sản phẩm.

Giao diện minh họa với dữ liệu giả định.

```text
ỨNG DỤNG ĐÃ CÀI                         126 ứng dụng

[ Tìm kiếm ứng dụng...             ]  [ Bộ lọc ]

     Ứng dụng             Dung lượng    Lần dùng cuối
────────────────────────────────────────────────────
 ☑   Adobe Photoshop        4.2 GB       120 ngày
 ☑   Android Studio         3.8 GB        90 ngày
 ☐   Google Chrome          1.2 GB        Hôm nay
 ☑   Discord                850 MB        60 ngày
 ☑   Spotify                420 MB        45 ngày
 ☐   Visual Studio Code     380 MB        Hôm nay

────────────────────────────────────────────────────
 Đã chọn 4 ứng dụng          Ước tính 9.27 GB

               [ Xem trước và gỡ ứng dụng ]
```

##### Chức năng chi tiết

- Checkbox chọn nhiều ứng dụng.
- Chọn tất cả theo bộ lọc.
- Sắp xếp theo dung lượng, ngày cài và lần sử dụng cuối khi có dữ liệu.
- Lọc app không dùng trong 30, 60, 90 ngày.
- Lọc theo nhà phát hành.
- Ghim ứng dụng không bao giờ được đề xuất gỡ.
- Ước tính tổng dung lượng có thể thu hồi.
- Gỡ tuần tự theo hàng đợi.
- Cho phép bỏ qua, dừng và tiếp tục.
- Quét file còn sót sau khi gỡ.
- Báo cáo app thành công, thất bại và cần khởi động lại.

Không nên tự động chọn driver, runtime dùng chung hoặc ứng dụng hệ thống.

#### C. Space Analyzer – Phân tích dung lượng

Hiển thị biểu đồ Treemap tương tự các công cụ phân tích ổ đĩa.

```text
Macintosh HD                             512 GB

Ứng dụng       ████████████████           128 GB
Video          ████████████                96 GB
Tài liệu       ████████                    64 GB
Hình ảnh       ██████                      48 GB
Cache          ███                         24 GB
Khác           █████                       40 GB
Còn trống      ██████████████             112 GB
```

Người dùng có thể bấm vào từng nhóm để xem thư mục và file đang chiếm dung lượng.

#### D. Duplicate Finder – Tìm file trùng

- File giống hệt nội dung dù khác tên.
- Ảnh giống nhau nhưng khác độ phân giải.
- Ảnh chụp liên tiếp.
- Video trùng.
- Nhạc trùng.
- File được tải xuống nhiều lần.

Với file trùng tuyệt đối, có thể đề xuất giữ một bản. Với ảnh chỉ tương tự, nên cho người dùng so sánh trước khi quyết định.

### 4. Những tính năng tạo khác biệt

#### ⭐ 1. Free Up X GB

Đây là tính năng mình đánh giá đáng đầu tư nhất.

Người dùng chỉ cần nhập dung lượng muốn giải phóng.

```text
Bạn muốn giải phóng bao nhiêu dung lượng?

       [ 5 GB ]  [ 10 GB ]  [ 20 GB ]  [ Tùy chọn ]

Clean đề xuất

 ☑ File tạm                         2.4 GB
 ☑ File trùng                       3.1 GB
 ☑ Cache ứng dụng                   1.8 GB
 ☐ Bộ cài đặt cũ                    3.2 GB

Đã chọn                             7.3 GB
Còn thiếu                           2.7 GB

              [ Xem thêm đề xuất ]
```

Ứng dụng ưu tiên các mục rủi ro thấp và cố gắng giảm số quyết định mà người dùng phải thực hiện.

#### ⭐ 2. App Footprint – Tổng dung lượng thực tế của app

Ví dụ minh họa.

| Thành phần | Dung lượng |
|---|---:|
| Ứng dụng | 500 MB |
| Cache | 2.4 GB |
| Logs | 120 MB |
| Dữ liệu người dùng | 3.8 GB |
| **Tổng cộng** | **6.82 GB** |

Cho phép lựa chọn dọn riêng cache, giữ dữ liệu cá nhân hoặc gỡ ứng dụng.

#### ⭐ 3. Developer Clean

Một phân khúc đáng thử nghiệm vì các dự án lập trình có thể sinh ra rất nhiều file build.

- `node_modules`
- Rust `target`
- Xcode DerivedData
- Gradle Cache
- npm, pnpm, Yarn Cache
- Android Emulator
- Docker build cache
- Python cache

Hiển thị dung lượng theo từng project và phân biệt dữ liệu có thể tạo lại với mã nguồn, môi trường và dữ liệu dự án.

#### ⭐ 4. Cleanup History

- Lịch sử dọn máy.
- Dung lượng trước và sau khi dọn.
- Danh sách file đã xử lý.
- Khôi phục file còn trong Thùng rác khi nền tảng hỗ trợ.
- So sánh thư mục nào tăng dung lượng nhanh nhất.

#### ⭐ 5. Storage Monitor

- Cảnh báo khi ổ đĩa sắp đầy.
- Phát hiện ứng dụng tăng bất thường về dung lượng.
- Nhắc dọn máy định kỳ.
- Tự quét khi người dùng cho phép.

### 5. Kiến trúc công nghệ Rust

Mình đề xuất **Rust + Tauri 2 + React + TypeScript**.

```text
                  CLEAN
                    │
          React + TypeScript
                    │
                 Tauri 2
                    │
             Rust Core Engine
                    │
       ┌────────────┼────────────┐
       │            │            │
    Scanner     Uninstaller    Analyzer
       │            │            │
       └────────────┼────────────┘
                    │
             Platform APIs
                    │
     ┌────────┬─────┴─────┬────────┐
  Windows    macOS     Android    iOS
   Rust      Rust      Kotlin     Swift
```

[Tauri 2](https://v2.tauri.app/develop/plugins/) hỗ trợ chia sẻ phần lõi Rust và tích hợp [plugin Kotlin, Swift](https://v2.tauri.app/develop/plugins/develop-mobile/) cho các chức năng đặc thù trên điện thoại.

#### Thư viện đề xuất

| Công nghệ | Mục đích |
|---|---|
| Rust | Engine xử lý chính |
| Tauri 2 | Framework đa nền tảng |
| React + TypeScript | Giao diện |
| Tailwind CSS | Styling |
| Rayon | Xử lý song song |
| Tokio | Tác vụ bất đồng bộ |
| jwalk / walkdir | Quét thư mục |
| BLAKE3 | Băm nội dung để tìm file trùng |
| SQLite | Lưu lịch sử và kết quả quét |
| serde | Trao đổi dữ liệu |
| windows-rs | Tích hợp Windows API |
| Kotlin / Swift | API đặc thù điện thoại |

Đặc biệt nên nghiên cứu [Czkawka](https://github.com/qarmin/czkawka) trước khi tự phát triển toàn bộ engine tìm file trùng. Dự án này đã có thư viện lõi Rust có thể tái sử dụng. Cần kiểm tra giấy phép từng thành phần trước khi tích hợp thương mại.

### 6. Cấu trúc giao diện đề xuất

```text
┌─────────────────────┬──────────────────────────────┐
│                     │                              │
│  ◈ Clean            │  Tổng quan                   │
│                     │                              │
│  ● Tổng quan        │  400 GB / 512 GB             │
│                     │  ████████████████░░░░        │
│  DỌN DẸP            │                              │
│  ✦ Dọn thông minh   │  Có thể thu hồi              │
│  ⧉ File trùng       │                              │
│  ▤ File lớn         │         38.6 GB              │
│  ▥ Dung lượng       │                              │
│                     │  [ Quét máy tính ]           │
│  ỨNG DỤNG           │                              │
│  ▦ Gỡ hàng loạt     │  ┌──────────┐ ┌──────────┐   │
│  ◇ File còn sót     │  │ File rác │ │ App cũ   │   │
│                     │  │ 12.4 GB  │ │ 18.2 GB  │   │
│  CÔNG CỤ            │  └──────────┘ └──────────┘   │
│  </> Developer      │                              │
│  ◷ Lịch sử          │                              │
│  ⚙ Cài đặt          │                              │
└─────────────────────┴──────────────────────────────┘
```

Mình đề xuất phong cách tối giản, hỗ trợ Light/Dark Mode, tiếng Việt và tiếng Anh, không quảng cáo gây gián đoạn, không sử dụng cảnh báo giả để thúc ép nâng cấp.

### 7. Lộ trình phát triển

Ước lượng sơ bộ cho một lập trình viên có kinh nghiệm Rust và frontend.

| Giai đoạn | Nội dung | Thời gian dự kiến |
|---|---|---:|
| 1 | Kiến trúc Rust, Tauri, giao diện, thử nghiệm quyền | 1–2 tuần |
| 2 | Scanner, file lớn, file trùng, file tạm | 2–3 tuần |
| 3 | Batch Uninstaller trên Windows | 2–3 tuần |
| 4 | Lịch sử, kiểm thử an toàn, đóng gói | 2–3 tuần |
| 5 | Hỗ trợ macOS | 3–5 tuần |
| 6 | Android | 4–6 tuần |
| 7 | iOS quản lý ảnh và video | 3–5 tuần |

**MVP Windows dự kiến 7–11 tuần**, chưa bao gồm thời gian xử lý các trường hợp tương thích đặc biệt và xét duyệt cửa hàng ứng dụng.

### 8. Mô hình kinh doanh

Mình đề xuất thử nghiệm Freemium.

| Tính năng | Free | Pro |
|---|:---:|:---:|
| Dọn file rác | ✅ | ✅ |
| Gỡ app hàng loạt | ✅ | ✅ |
| Tìm file trùng | ✅ | ✅ |
| Phân tích dung lượng | ✅ | ✅ |
| Bảo vệ dữ liệu | ✅ | ✅ |
| Free Up X GB nâng cao | | ✅ |
| Developer Clean | | ✅ |
| Tìm ảnh tương tự | | ✅ |
| Lịch quét tự động | | ✅ |
| So sánh lịch sử dung lượng | | ✅ |

Giá thử nghiệm cho thị trường Việt Nam có thể là **199.000–399.000 đồng cho giấy phép desktop một lần**. Đây là giả thuyết giá cần khảo sát, chưa phải kết quả nghiên cứu mức sẵn lòng chi trả.

---

### Kết luận của mình

Nếu bắt đầu dự án này, mình sẽ tập trung phiên bản đầu tiên vào sáu tính năng.

1. **Smart Clean** — Dọn file rác.
2. **Batch Uninstaller** — Chọn và gỡ hàng loạt ứng dụng.
3. **Duplicate Finder** — Tìm file trùng.
4. **Space Analyzer** — Phân tích dung lượng.
5. **App Leftovers** — Tìm dữ liệu còn sót.
6. **Free Up X GB** — Dọn máy theo dung lượng mong muốn.

Trong đó, **Batch Uninstaller là tính năng thu hút người dùng, Free Up X GB là tính năng tạo khác biệt và khả năng bảo vệ dữ liệu là yếu tố giữ chân người dùng.**

Bản nghiên cứu này dựa trên tài liệu công khai của các nền tảng và đối thủ. Mình chưa trực tiếp benchmark tốc độ, độ chính xác hoặc tỷ lệ gỡ thành công trên thiết bị thật.

### Yêu cầu cập nhật tài liệu

**Người dùng**

Bổ sung toàn bộ vào file nghien cuu giúp tôi

**Trợ lý**

Mình sẽ kiểm tra file hiện tại, bổ sung toàn bộ nội dung từ phần tư vấn và giữ lại các chi tiết kỹ thuật, kiểm thử đã có.

**Người dùng**

Bổ sung toàn bộ chat trên vào file nghien cuu giúp tôi
