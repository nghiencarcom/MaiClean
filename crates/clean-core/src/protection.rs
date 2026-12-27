use crate::models::{
    AppComponentKind, Evidence, InstalledApp, RiskLevel,
};
use std::path::{Component, Path};

const PROTECTED_APP_KEYWORDS: &[&str] = &[
    "microsoft visual c++",
    "visual c++ redistributable",
    ".net runtime",
    ".net desktop runtime",
    "windows desktop runtime",
    "microsoft edge webview2",
    "nvidia graphics driver",
    "amd software",
    "intel graphics",
    "realtek audio",
    "apple mobile device support",
    "bonjour",
    "rosetta",
    "xprotect",
    "safari",
    "finder",
    "system settings",
    "system preferences",
    "terminal",
    "activity monitor",
    "disk utility",
    "windows security",
    "windows defender",
];

const PROTECTED_PUBLISHER_PREFIXES: &[&str] = &[
    "microsoft corporation",
    "apple inc.",
    "apple",
    "intel corporation",
    "nvidia corporation",
    "advanced micro devices",
    "realtek semiconductor",
];

/// Classifies whether an installed app is a core OS component, driver, or shared runtime.
pub fn classify_app_protection(name: &str, publisher: &str, install_location: &Path) -> (bool, Option<String>) {
    let lower_name = name.to_lowercase();
    let lower_pub = publisher.to_lowercase();
    let loc_str = install_location.to_string_lossy().to_lowercase();

    // System OS application directories
    if loc_str.starts_with("/system/applications")
        || loc_str.starts_with("/system/library")
        || loc_str.starts_with("c:\\windows\\system32")
        || loc_str.starts_with("c:\\windows\\syswow64")
        || loc_str.starts_with("c:\\windows\\winsxs")
        || loc_str.contains("/coreServices/".to_lowercase().as_str())
    {
        return (
            true,
            Some("System OS component in protected system directory".to_string()),
        );
    }

    for kw in PROTECTED_APP_KEYWORDS {
        if lower_name.contains(kw) {
            return (
                true,
                Some(format!("Protected system/runtime/driver component ({})", kw)),
            );
        }
    }

    if lower_name.contains("driver") || lower_name.contains("redistributable") || lower_name.contains("runtime") {
        for pub_prefix in PROTECTED_PUBLISHER_PREFIXES {
            if lower_pub.contains(pub_prefix) {
                return (
                    true,
                    Some("Shared vendor runtime or hardware driver".to_string()),
                );
            }
        }
    }

    (false, None)
}

/// Returns true iff an app is eligible to be auto-selected by "Select All Filtered".
/// System components, drivers, shared runtimes, and user-pinned apps are ALWAYS excluded.
pub fn is_selectable_in_select_all(app: &InstalledApp) -> bool {
    !app.is_system_or_protected && !app.is_pinned
}

/// Checks whether a candidate file path is safely inside at least one approved root
/// without lexical `..` traversal tricks.
pub fn is_path_within_roots(path: &Path, approved_roots: &[std::path::PathBuf]) -> bool {
    if approved_roots.is_empty() {
        return false;
    }

    if path.to_string_lossy().starts_with("ios-photo://") {
        return approved_roots
            .iter()
            .any(|r| r.to_string_lossy() == "ios-photo://");
    }

    let normalized_target = normalize_lexical(path);
    for root in approved_roots {
        let normalized_root = normalize_lexical(root);
        if normalized_target.starts_with(&normalized_root) {
            return true;
        }
    }
    false
}

/// Normalizes a path lexically without hitting the filesystem (safe for non-existent paths).
pub fn normalize_lexical(path: &Path) -> std::path::PathBuf {
    let mut stack = std::path::PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                stack.pop();
            }
            Component::RootDir | Component::Prefix(_) | Component::Normal(_) => {
                stack.push(comp.as_os_str());
            }
        }
    }
    stack
}

/// Checks if a file path looks like a protected user/system location or game save.
pub fn is_protected_personal_or_system_path(path: &Path) -> bool {
    let raw = path.to_string_lossy();
    if raw.starts_with("ios-photo://") {
        return false;
    }
    let s = raw.to_lowercase();
    s.contains("/.git/")
        || s.ends_with("/.git")
        || s.ends_with("/.env")
        || s.contains("/.ssh/")
        || s.contains("/keychains/")
        || s.contains("/saved games/")
        || s.contains("/saves/")
        || s.contains("/savegames/")
        || s.contains(".photoslibrary")
        || s.contains(".photolibrary")
        || s.contains(".aplibrary")
        || s.starts_with("/system/")
        || s.starts_with("/usr/")
        || s.starts_with("/bin/")
        || s.starts_with("/sbin/")
        || s.starts_with("c:\\windows\\")
}

/// Determines risk and default selection for post-uninstall leftover components.
/// Personal user data, game saves, shared components, and name-only matches are NEVER auto-selected.
pub fn classify_leftover_component(
    kind: AppComponentKind,
    path: &Path,
    evidence: &[Evidence],
) -> (RiskLevel, bool) {
    if is_protected_personal_or_system_path(path) {
        return (RiskLevel::Protected, false);
    }

    let has_strong_id_evidence = evidence.iter().any(|e| {
        (e.kind == "bundle_id" || e.kind == "package_id" || e.kind == "install_path_ref")
            && e.confidence_score >= 80
    });

    match kind {
        AppComponentKind::UserData | AppComponentKind::SharedComponent => {
            (RiskLevel::Protected, false)
        }
        AppComponentKind::Config => (RiskLevel::Review, false),
        AppComponentKind::Cache | AppComponentKind::Logs => {
            // Only auto-suggest cache/logs when backed by strong identifier evidence, never name-only
            if has_strong_id_evidence {
                (RiskLevel::Low, true)
            } else {
                (RiskLevel::Review, false)
            }
        }
        AppComponentKind::Binary => {
            if has_strong_id_evidence {
                (RiskLevel::Review, false)
            } else {
                (RiskLevel::Protected, false)
            }
        }
    }
}
