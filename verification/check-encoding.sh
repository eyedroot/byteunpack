#!/bin/bash
set -euo pipefail

project_root="$(cd -P "$(dirname "$0")/.." && pwd)"
cd "$project_root"

cli="${RUST_ANYTHING_BIN:-.tools/bin/rust-anything}"
if [[ "$("$cli" --version)" != "rust-anything 5.1.0" ]]; then
    printf 'Rust Anything 5.1.0 is required for this scaffold.\n' >&2
    exit 1
fi

mkdir -p .tools
port_dir="$(mktemp -d .tools/encoding-check.XXXXXX)"
"$cli" analyze --lang swift verification/swift
"$cli" bridge verification/swift Encoding.swift --out "$port_dir" \
    --name byteunpack-encoding-check --end-state scaffold
"$cli" record "$port_dir" --inputs verification/encoding-cases.jsonl

cp verification/encoding-port.rs "$port_dir/src/port.rs"
/usr/bin/sed -i '' '/^\[dependencies\]$/a\
byteunpack-core = { path = "../../crates/byteunpack-core" }
' "$port_dir/Cargo.toml"

printf '\n[workspace]\n' >> "$port_dir/Cargo.toml"

"$cli" build "$port_dir"
"$cli" diff "$port_dir"
