import Foundation
import Photos

/// Tauri 2 iOS Plugin bridge for Clean.
/// Strictly adheres to iOS App Sandbox boundaries:
/// - No cross-app uninstallation or scanning of other apps' private containers
/// - Scoped to user-authorized Photos / Videos (PhotoKit) and document-picker folders
/// - Directs users to iOS Settings -> General -> iPhone Storage for app removal
final class CleanIosPlugin {

    struct PlatformNotice: Codable {
        let supportsCrossAppUninstall: Bool
        let guidance: String
    }

    func platformNotice() -> PlatformNotice {
        return PlatformNotice(
            supportsCrossAppUninstall: false,
            guidance: "Trên iPhone cá nhân, hãy dùng Cài đặt > Cài đặt chung > Dung lượng iPhone để gỡ ứng dụng khác. Clean chỉ dọn ảnh, video và thư mục được cấp quyền."
        )
    }

    func requestPhotoAuthorization(completion: @escaping (Bool) -> Void) {
        PHPhotoLibrary.requestAuthorization(for: .readWrite) { status in
            completion(status == .authorized || status == .limited)
        }
    }
}
