#!/usr/bin/env python3
"""Run generated clients against loopback and compile generated JSON models."""
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "target/debug/byteunpack"
PYTHON = os.environ.get("BYTEUNPACK_PYTHON", "python3")
TSC = ROOT / "node_modules/.bin/tsc"
BODY = '{"hello":"안녕","count":2}\n\x01'
records = []


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        self.handle_request()

    def do_GET(self):
        self.handle_request()

    def handle_request(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length).decode("utf-8")
        records.append({
            "method": self.command, "path": self.path, "body": body,
            "header": self.headers.get("X-ByteUnpack"),
            "content_type": self.headers.get("Content-Type"),
        })
        if self.path == "/redirect":
            self.send_response(302)
            self.send_header("Location", "/final")
            self.end_headers()
            self.wfile.write(b"redirect")
        else:
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"finished")

    def log_message(self, *_args):
        pass


def execute(command, *, input_text=None, cwd=None, env=None):
    result = subprocess.run(command, input=input_text, text=True, cwd=cwd,
                            env=env, capture_output=True, timeout=180)
    if result.returncode:
        raise RuntimeError(f"{command!r} failed ({result.returncode}):\n{result.stderr}")
    return result.stdout


def generate(tool, mode, text):
    return execute([str(CLI), "run", tool, "--mode", mode], input_text=text)


def run_generated(target, code, tmp):
    if target in ("fetch", "node"):
        program = tmp / "client.mjs"
        program.write_text(code + "\nconsole.log(result);\n")
        return execute(["node", str(program)])
    if target == "python":
        program = tmp / "client.py"
        program.write_text(code)
        return execute([PYTHON, str(program)])
    if target == "go":
        program = tmp / "main.go"
        program.write_text(code)
        return execute(["go", "run", str(program)])
    if target == "java":
        program = tmp / "Main.java"
        program.write_text(code)
        execute(["javac", str(program)])
        return execute(["java", "-cp", str(tmp), "Main"])
    if target == "rust":
        (tmp / "src").mkdir(exist_ok=True)
        (tmp / "Cargo.toml").write_text(
            '[package]\nname = "byteunpack-generated-code-check"\nversion = "0.1.0"\nedition = "2021"\n'
            '[dependencies]\nreqwest = { version = "0.12", default-features = false, features = ["rustls-tls"] }\n'
            'tokio = { version = "1", features = ["rt", "net", "time"] }\nserde_json = "1"\n')
        (tmp / "src/main.rs").write_text(
            'fn main() -> Result<(), Box<dyn std::error::Error>> {\n'
            'tokio::runtime::Builder::new_current_thread().enable_all().build()?.block_on(async {\n'
            + code + '\nprintln!("{body}");\nOk(())\n})\n}\n')
        env = dict(os.environ)
        env.setdefault("CARGO_BUILD_JOBS", "2")
        env.setdefault("CARGO_TARGET_DIR", str(ROOT / ".tools" / "generated-code-target"))
        return execute(["cargo", "run", "--quiet", "--offline", "--manifest-path",
                        str(tmp / "Cargo.toml")], env=env)
    raise AssertionError(target)


def check_curl(base_url, tmp):
    forced = f"curl -L -X POST --data-raw value {shlex.quote(base_url + '/redirect')}"
    records.clear()
    execute(shlex.split(forced))
    assert [(record["method"], record["path"]) for record in records] == [
        ("POST", "/redirect"), ("POST", "/final")]
    for target in ("fetch", "node", "python", "rust", "go", "java"):
        rejection = subprocess.run([str(CLI), "run", "curl-code", "--mode", target],
                                   input=forced, text=True, capture_output=True)
        assert rejection.returncode != 0 and "not supported" in rejection.stderr
    print("PASS curl explicit-method redirects rejected rather than changing method", flush=True)

    for target in ("fetch", "node", "python", "rust", "go", "java"):
        for follow in (False, True):
            records.clear()
            curl = (f"curl {'-L ' if follow else ''}"
                    f"-H 'X-ByteUnpack: fixture' -H 'Content-Type: application/json' "
                    f"--data-raw {shlex.quote(BODY)} {shlex.quote(base_url + '/redirect')}")
            curl_output = execute(shlex.split(curl))
            curl_records = [dict(record) for record in records]
            records.clear()
            output = run_generated(target, generate("curl-code", target, curl), tmp)
            assert output.strip() == curl_output.strip(), (target, output, curl_output)
            assert records[0] == curl_records[0], (target, records, curl_records)
            if follow:
                for key in ("method", "path", "body", "header"):
                    assert records[1][key] == curl_records[1][key], (target, records, curl_records)
            assert len(records) == (2 if follow else 1), f"{target}, follow={follow}: {records!r}"
            assert records[0] == {
                "method": "POST", "path": "/redirect", "body": BODY,
                "header": "fixture", "content_type": "application/json",
            }, f"{target}: {records!r}"
            if follow:
                assert records[1]["method"] == "GET" and records[1]["path"] == "/final"
                assert records[1]["body"] == "" and records[1]["header"] == "fixture"
            assert output.strip() == ("finished" if follow else "redirect"), (target, output)
            print(f"PASS curl {target} {'follow' if follow else 'no-follow'}", flush=True)
            if not follow:
                records.clear()
                default_header_curl = (f"curl --data-raw {shlex.quote(BODY)} "
                                       f"{shlex.quote(base_url + '/final')}")
                execute(shlex.split(default_header_curl))
                curl_record = dict(records[0])
                records.clear()
                run_generated(target, generate("curl-code", target, default_header_curl), tmp)
                assert records[0] == curl_record, (target, records, curl_record)
                assert records[0]["method"] == "POST" and records[0]["body"] == BODY
                assert records[0]["content_type"] == "application/x-www-form-urlencoded", (target, records)
                print(f"PASS curl {target} default content type", flush=True)


def check_json(tmp):
    for sample in ({"name": "test", "nested": {"enabled": True}},
                   [{"name": "first"}, {"name": "second"}], [1, "two", None], []):
        source = json.dumps(sample, ensure_ascii=False)
        code = generate("json-code", "typescript", source)
        (tmp / "model.ts").write_text(code + "\nconst value: Root = " + source + ";\nconsole.log(value);\n")
        execute([str(TSC), "--noEmit", "--strict", "--skipLibCheck", str(tmp / "model.ts")])
        python = generate("json-code", "python", source)
        (tmp / "json_check.py").write_text(python + "\nprint(json.dumps(value, ensure_ascii=False))\n")
        assert json.loads(execute([PYTHON, str(tmp / "json_check.py")])) == sample
        rust = generate("json-code", "rust", source)
        (tmp / "src/main.rs").write_text(
            'fn main() -> Result<(), Box<dyn std::error::Error>> {\n' + rust
            + '\nprintln!("{}", serde_json::to_string(&value)?);\nOk(())\n}\n')
        env = dict(os.environ)
        env.setdefault("CARGO_BUILD_JOBS", "2")
        env.setdefault("CARGO_TARGET_DIR", str(ROOT / ".tools" / "generated-code-target"))
        actual = execute(["cargo", "run", "--quiet", "--offline", "--manifest-path",
                          str(tmp / "Cargo.toml")], env=env)
        assert json.loads(actual) == sample
        print(f"PASS JSON TypeScript/Python/Rust {source}", flush=True)


def main():
    if not CLI.is_file():
        raise SystemExit("Build the CLI first: cargo build -p byteunpack-cli")
    for executable in ("curl", "node", "go", "java", "javac", "cargo", PYTHON):
        if not shutil.which(executable):
            raise SystemExit(f"Missing required runtime: {executable}")
    execute([PYTHON, "-c", "import requests"])
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with tempfile.TemporaryDirectory(prefix="byteunpack-generated-") as temp:
            tmp = Path(temp)
            check_curl(f"http://127.0.0.1:{server.server_port}", tmp)
            check_json(tmp)
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


if __name__ == "__main__":
    main()
