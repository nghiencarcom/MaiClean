fn main() {
    // Swift provides the iOS PhotoKit FFI symbols when the static library is
    // linked into the app. Cargo also builds a cdylib for Android; let its
    // iOS-only companion resolve those symbols from the host app at runtime.
    if std::env::var("TARGET").is_ok_and(|target| target.contains("apple-ios")) {
        println!("cargo:rustc-link-arg-cdylib=-undefined");
        println!("cargo:rustc-link-arg-cdylib=dynamic_lookup");
    }

    tauri_build::build()
}
