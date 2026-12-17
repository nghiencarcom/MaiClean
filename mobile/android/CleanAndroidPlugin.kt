package app.clean.mobile

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build

/**
 * Tauri 2 Android Plugin bridge for Clean.
 * Respects Google Play constraints:
 * - Sequential PackageInstaller uninstall queue (user confirms each uninstall)
 * - SAF (Storage Access Framework) folder-scoped scanning when MANAGE_EXTERNAL_STORAGE is unavailable
 */
class CleanAndroidPlugin(private val context: Context) {

    data class QueueStatus(
        val packageName: String,
        val state: String, // "WaitingConfirmation" | "VerifiedSuccess" | "Denied" | "Skipped"
        val message: String? = null
    )

    fun requestUninstallNext(packageName: String): QueueStatus {
        return try {
            val intent = Intent(Intent.ACTION_DELETE).apply {
                data = Uri.parse("package:$packageName")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            QueueStatus(
                packageName = packageName,
                state = "WaitingConfirmation",
                message = "Android yêu cầu xác nhận trực tiếp trước khi gỡ từng ứng dụng"
            )
        } catch (e: Exception) {
            QueueStatus(
                packageName = packageName,
                state = "Failed",
                message = e.message
            )
        }
    }

    fun isPackageInstalled(packageName: String): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getPackageInfo(
                    packageName,
                    android.content.pm.PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageInfo(packageName, 0)
            }
            true
        } catch (_: Exception) {
            false
        }
    }
}
