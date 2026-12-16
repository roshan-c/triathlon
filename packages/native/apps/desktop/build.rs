fn main() {
    // Windows defaults to a 1 MiB main-thread stack; reserve 8 MiB for Rune layout/render.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        println!("cargo:rustc-link-arg-bins=/STACK:8388608");
    }
}
