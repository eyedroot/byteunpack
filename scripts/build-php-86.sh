#!/bin/sh
set -eu

project=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
playground="$project/.tools/php-wasm-playground"
build_output="$project/.tools/php-wasm-86"
runtime="$project/.tools/php-wasm/8.6.0"
revision=54bb1929cdb7dfe03f8b28e2f60690070ecdcc86
php_tag=php-8.6.0

if ! docker info >/dev/null 2>&1; then
  printf '%s\n' 'A running Docker engine is required to build PHP 8.6.0 from source.' >&2
  exit 1
fi

if [ ! -d "$playground/.git" ]; then
  mkdir -p "$playground"
  git -C "$playground" init --quiet
  git -C "$playground" fetch --quiet --depth=1 https://github.com/WordPress/wordpress-playground.git "$revision"
  git -C "$playground" checkout --quiet --detach FETCH_HEAD
fi
if [ "$(git -C "$playground" rev-parse HEAD)" != "$revision" ]; then
  printf 'Unexpected WordPress Playground revision in %s\n' "$playground" >&2
  exit 1
fi

compile="$playground/packages/php-wasm/compile"
if [ ! -f "$compile/node_modules/yargs/package.json" ]; then
  npm install --prefix "$compile" --no-save --package-lock=false --workspaces=false \
    --ignore-scripts --no-audit --no-fund yargs@17.7.2
fi

mkdir -p "$build_output" "$runtime"
node "$compile/build.js" --PLATFORM=web --PHP_VERSION=8.6.0 \
  --PHP_REF="$php_tag" --WITH_CLI_SAPI=no --WITH_JSPI=no \
  --output-dir="$build_output"
cp "$build_output/php_8_6.js" "$runtime/loader.mjs"
cp "$build_output/8_6_0/php_8_6.wasm" "$runtime/php.wasm"
