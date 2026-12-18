use std::{env, fs, path::PathBuf};
fn main() {
    println!("cargo:rerun-if-env-changed=RIVLEA_DESKTOP_CLIENT");
    println!("cargo:rerun-if-env-changed=RIVLEA_REQUIRE_GOOGLE");
    println!("cargo:rerun-if-env-changed=RIVLEA_UPDATE_URL");
    println!("cargo:rerun-if-env-changed=RIVLEA_SUPPORT_EMAIL");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("desktop-client.json");
    let mut data = String::new();
    if let Some(path) = env::var_os("RIVLEA_DESKTOP_CLIENT") {
        let file = PathBuf::from(path)
            .canonicalize()
            .expect("Select a Desktop app client outside the project");
        let project = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap())
            .canonicalize()
            .unwrap();
        assert!(
            !file.starts_with(project.parent().unwrap())
                && file.is_file()
                && file.metadata().unwrap().len() <= 65536,
            "Use an external desktop client JSON"
        );
        println!("cargo:rerun-if-changed={}", file.display());
        let cfg: serde_json::Value =
            serde_json::from_slice(&fs::read(file).unwrap()).expect("Invalid desktop client file");
        let desktop = &cfg["installed"];
        let id = desktop["client_id"].as_str().unwrap_or("");
        let secret = desktop["client_secret"].as_str().unwrap_or("");
        assert!(
            cfg.get("web").is_none()
                && cfg.get("type").is_none()
                && id.ends_with(".apps.googleusercontent.com")
                && id.len() < 300
                && !secret.is_empty()
                && secret.len() < 300,
            "Only a Google installed desktop client is supported."
        );
        // A distributed desktop app is a public OAuth client. Only these two native
        // app fields are packaged. Never package web credentials or user grants.
        data = serde_json::json!({"client_id":id,"client_secret":secret}).to_string()
    }
    if env::var("RIVLEA_REQUIRE_GOOGLE").as_deref() == Ok("1") && data.is_empty() {
        panic!("The tester build requires a dedicated Google Desktop client.");
    }
    fs::write(out, data).expect("Could not stage app client");
    tauri_build::build()
}
