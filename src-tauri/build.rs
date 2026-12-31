fn main() {
    println!("cargo:rerun-if-changed=resources/lifestudy.db");
    if let Ok(meta) = std::fs::metadata("resources/lifestudy.db") {
        println!("cargo:rustc-env=LIFEGROUTH_DB_LEN={}", meta.len());
    }
    tauri_build::build()
}
