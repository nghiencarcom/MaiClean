# Clean

Ứng dụng quản lý dung lượng, dọn file rác và gỡ cài đặt hàng loạt đa nền tảng xây dựng bằng **Rust + Tauri 2 + React + TypeScript + Tailwind CSS**, thực hiện đầy đủ theo tài liệu thiết kế [NGHIEN-CUU-CLEAN.md](./NGHIEN-CUU-CLEAN.md).

## Kiến trúc Workspace

```text
Clean/
├── Cargo.toml                  # Cargo workspace
├── crates/
│   ├── clean-core/             # Mô hình miền, quy tắc bảo vệ, planner & Free Up X GB
│   ├── scanner/                # Bộ quét song song có hủy, BLAKE3 + so sánh từng byte, Space Analyzer, Developer Clean, Leftovers, Similar Photos
│   ├── platform/               # PlatformAdapter (macOS, Windows, Mobile contracts, MockPlatform)
│   └── jobs/                   # Hàng đợi tuần tự, kiểm tra lại file trước thao tác, SQLite lịch sử & phục hồi
├── mobile/
│   ├── android/CleanAndroidPlugin.kt  # Khung plugin Tauri 2 (PackageInstaller + SAF)
│   └── ios/CleanIosPlugin.swift       # Khung plugin Tauri 2 (PhotoKit + giới hạn sandbox)
├── src-tauri/                  # Backend Tauri 2 với các lệnh typed (không chạy shell tùy ý)
└── src/                        # Giao diện React + TypeScript + Tailwind (Light/Dark, VI/EN)
```

## Tính năng chính & Nguyên tắc an toàn

- **Batch Uninstaller (Gỡ hàng loạt):** Tìm kiếm, lọc theo nhà phát hành / app lâu không dùng (30/60/90 ngày), sắp xếp, ghim ứng dụng, xem App Footprint (ứng dụng, cache, logs, dữ liệu người dùng). Thành phần hệ thống, driver, runtime dùng chung và app đã ghim luôn bị loại khỏi *Chọn tất cả*.
- **Smart Clean & Large Files:** Phân loại Temporary, Browser Cache, System Logs, Old Installers, Downloads, Large Files kèm mức rủi ro (🟢 Rủi ro thấp, 🟡 Cần xem xét, 🔴 Được bảo vệ) và lý do đề xuất.
- **Media Clean (Ảnh & Video):** Quét toàn bộ ảnh thường, ảnh chụp màn hình (Screenshot), quay màn hình (Screen Recording), video và âm thanh `> 50 KB` kèm theo dõi thời gian chưa sử dụng (macOS Spotlight `kMDItemLastUsedDate` / mtime / atime) để lọc & dọn file lâu ngày không dùng (`≥ 30/60/90/180/365` ngày), cùng ảnh tương tự (dHash hỗ trợ `.jpg`/`.png`/`.webp`/`.heic` trên macOS) với tải ảnh lười 60 FPS + cache thumbnail cục bộ (`~/.clean-app/thumbs/`); luôn bảo vệ `Photos Library.photoslibrary` khỏi chỉnh sửa trực tiếp.
- **Duplicate Finder & Similar Photos:** So kích thước → băm cục bộ → băm BLAKE3 → **so sánh từng byte**; loại trừ hard link (`dev`, `ino`) khỏi việc đếm lặp hoặc xem nhầm là bản trùng; luôn giữ ít nhất 1 bản. Ảnh tương tự (dHash) luôn để chọn thủ công.
- **Free Up X GB:** Nhập mục tiêu dung lượng cần giải phóng (5 GB, 10 GB, 20 GB hoặc tùy chọn), ưu tiên mục rủi ro thấp với ít quyết định nhất và báo phần còn thiếu nếu vượt mức thu hồi an toàn.
- **Space Analyzer & Developer Clean:** Treemap phân bổ dung lượng, so sánh tăng trưởng với lần quét trước, tách dữ liệu build (`node_modules`, `target`, `DerivedData`, Gradle, Python cache) khỏi mã nguồn & `.env`.
- **An toàn thực thi:** Không chạy cả ứng dụng với quyền admin; kiểm tra lại trạng thái, kích thước, mtime, symlink và file cloud-only ngay trước thao tác; ưu tiên Thùng rác (không tự xóa vĩnh viễn khi Thùng rác không hỗ trợ); lưu tiến độ vào SQLite để dừng/tiếp tục mà không gỡ lại app đã hoàn tất.
- **Hoàn toàn ngoại tuyến:** Không gửi danh sách app hoặc tên file lên máy chủ; hỗ trợ xóa lịch sử cục bộ.

## Lệnh kiểm thử & Build

```bash
# Kiểm thử & build Frontend
npm install
npm run test
npm run build

# Kiểm thử, lint & kiểm tra toàn bộ Cargo workspace
cargo test --workspace
cargo clippy --workspace --all-targets
cargo check --manifest-path src-tauri/Cargo.toml
```

## Build & Cài đặt cho từng thiết bị

- **macOS (Apple Silicon & Intel Universal):**
  - File đã đóng gói sẵn nằm tại thư mục `releases/` (`Clean.app` và `Clean_0.5.3_universal.dmg`).
  - Lệnh build lại: `npm run tauri build -- --target universal-apple-darwin --bundles app,dmg`
- **Windows (`.exe` NSIS & `.msi`):**
  - Chạy trực tiếp trên máy Windows (hoặc qua GitHub Actions `.github/workflows/build-release.yml`):
    `npm run tauri build -- --bundles msi,nsis`
- **Android (`.apk`):**
  - Cần cài JDK 17 (`JAVA_HOME`), Android SDK/NDK (`ANDROID_HOME`, `NDK_HOME`) và Rust targets (`rustup target add aarch64-linux-android armv7-linux-androideabi`), sau đó chạy:
    `npx tauri android init && npx tauri android build --apk`
- **iOS (`.ipa`):**
  - Chạy trên macOS đã cài Xcode, thêm target (`rustup target add aarch64-apple-ios`) và cấu hình Apple Developer Team ID trong `tauri.conf.json`:
    `npx tauri ios init && npx tauri ios build`

## Trang tải chính thức & Hệ sinh thái Mai Video

- **Tải Mai Clean mới nhất (macOS Chip M/Intel, Windows x64/x86, Android APK, iOS IPA):** https://maivideo.top/tools/mai-clean
- **Hướng dẫn dọn rác & xóa file trùng lặp an toàn:** https://maivideo.top/huong-dan/don-rac-macos-windows-xoa-file-trung-lap
- **Công cụ liên quan:** [Mai Disk (Quản lý ổ đĩa Windows)](https://maivideo.top/tools/mai-disk) · [Mai Login (Anti-Detect Browser NO-CDP)](https://maivideo.top/tools/mai-login) · [Xoá Metadata Ảnh cục bộ](https://maivideo.top/tools/xoa-meta-hinh-anh) · [Tổng hợp Tools Mai Video](https://maivideo.top/tools)
