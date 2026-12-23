//! Generate prost messages + tonic clients from the repository's existing
//! `proto/chat/v1/{chat,events}.proto` files.
//!
//! No `protoc` binary is required: `protox` is a pure-Rust protobuf compiler
//! that produces a `FileDescriptorSet`; `tonic-prost-build` consumes that
//! descriptor set directly. This keeps generation hermetic on Linux/macOS/
//! Windows dev machines and CI, with no vendored platform binaries.

use std::fs;
use std::path::PathBuf;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR")?);
    // clients/rune/crates/chat-proto -> repo/proto
    let proto_root = manifest_dir
        .join("..")
        .join("..")
        .join("..")
        .join("..")
        .join("proto");
    let proto_root = proto_root.canonicalize()?;
    let files = [
        proto_root.join("chat/v1/chat.proto"),
        proto_root.join("chat/v1/events.proto"),
    ];
    for file in &files {
        println!("cargo:rerun-if-changed={}", file.display());
    }
    let proto_dir = proto_root.join("chat/v1");
    println!("cargo:rerun-if-changed={}", proto_dir.display());
    println!("cargo:rerun-if-changed=build.rs");

    let fds = protox::compile(&files, [&proto_root])?;

    // Persist descriptor for debugging / downstream codegen (buf plugins etc.).
    let out_dir = PathBuf::from(std::env::var("OUT_DIR")?);
    let descriptor_path = out_dir.join("chat_descriptor.bin");
    let descriptor_bytes = prost::Message::encode_to_vec(&fds);
    fs::write(&descriptor_path, descriptor_bytes)?;

    tonic_prost_build::configure()
        .build_server(true)
        .generate_default_stubs(true)
        .build_client(true)
        .emit_package(true)
        .compile_fds(fds)?;

    Ok(())
}
