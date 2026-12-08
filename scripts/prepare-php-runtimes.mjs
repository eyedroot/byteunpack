import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "public/php-runtimes");
const custom = resolve(process.env.BYTEUNPACK_PHP86_DIR ?? join(root, ".tools/php-wasm/8.6.0"));
const upstream = ["8.5", "8.4", "8.3", "8.2", "8.1", "8.0", "7.4"];
const manifest = {};
const bundled = new Set(["8.6.0", "8.5"]);

async function stage(id, directory, loader, customWasm) {
  const source = await readFile(join(directory, loader), "utf8");
  const version = source.match(/const phpVersionString\s*=\s*['"]([^'"]+)['"]/)?.[1];
  const relativeWasm = source.match(/new URL\(['"]\.\/([\w.\/-]+\.wasm)['"]\s*,\s*import\.meta\.url\)/)?.[1];
  const validVersion = id === "8.6.0" ? version === id : version?.startsWith(id + ".");
  if (!validVersion || !relativeWasm || relativeWasm.split("/").includes("..")) {
    throw new Error(`Unexpected loader version or binary path for PHP ${id}`);
  }
  const wasm = customWasm ?? join(directory, relativeWasm);
  const bytes = await readFile(wasm);
  if (bytes.subarray(0, 4).toString("hex") !== "0061736d") {
    throw new Error(`Invalid WebAssembly binary for PHP ${id}`);
  }
  if (bytes.length > 32 * 1024 * 1024) {
    throw new Error(`PHP ${id} exceeds the WebAssembly download limit`);
  }
  const versionDir = join(output, id);
  await mkdir(versionDir, { recursive: true });
  await writeFile(join(versionDir, "loader.mjs"), source);
  let location;
  if (bundled.has(id)) {
    const target = join(versionDir, relativeWasm);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(wasm, target);
    location = `./${id}/${relativeWasm}`;
  } else {
    const dependency = `@php-wasm/web-${id.replace(".", "-")}`;
    const pkg = JSON.parse(await readFile(join(directory, "../package.json"), "utf8"));
    location = `https://cdn.jsdelivr.net/npm/${dependency}@${pkg.version}/asyncify/${relativeWasm}`;
  }
  manifest[id] = {
    version,
    bundled: bundled.has(id),
    loader: `./${id}/loader.mjs`,
    wasm: location,
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

if (!(await stat(join(custom, "loader.mjs")).catch(() => null))) {
  if (process.env.BYTEUNPACK_PHP86_DIR) {
    throw new Error("BYTEUNPACK_PHP86_DIR does not contain the PHP 8.6.0 loader.");
  }
  const build = spawnSync("sh", [join(root, "scripts/build-php-86.sh")], { stdio: "inherit" });
  if (build.error) throw build.error;
  if (build.status !== 0) throw new Error("PHP 8.6.0 WebAssembly build failed.");
}
await stage("8.6.0", custom, "loader.mjs", join(custom, "php.wasm"));
for (const id of upstream) {
  const suffix = id.replace(".", "-");
  await stage(
    id,
    join(root, "node_modules", `@php-wasm/web-${suffix}`, "asyncify"),
    `php_${id.replace(".", "_")}.js`,
  );
}
await copyFile(join(root, "node_modules/@php-wasm/universal/LICENSE"), join(output, "LICENSE-php-wasm.txt"));
await writeFile(join(output, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
