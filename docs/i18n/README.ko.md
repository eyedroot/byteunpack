# ByteUnpack

[English](../../README.md) · **한국어** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Português (Brasil)](README.pt-BR.md)

ByteUnpack은 macOS용 오픈소스 개발 도구입니다. JSON·SQL을 포맷하고 Base64를 디코딩하거나 JWT를 검사할 수 있습니다. PHP, Rust, Node.js 코드도 같은 앱에서 로컬로 실행할 수 있습니다.

![JSON 원본과 포맷 결과를 나란히 보여주는 ByteUnpack 화면](../screenshots/byteunpack-json.jpg)

![테마 미리보기와 편집기 글꼴을 보여주는 ByteUnpack 설정 창](../screenshots/byteunpack-settings.jpg)

## macOS 다운로드

[ByteUnpack 0.1.10 Apple Silicon용 다운로드](https://github.com/eyedroot/byteunpack/releases/download/v0.1.10/ByteUnpack-0.1.10-macOS-arm64.zip) · [릴리스 노트와 체크섬](https://github.com/eyedroot/byteunpack/releases/tag/v0.1.10)

macOS 14 이상에서 실행할 수 있습니다. ZIP을 풀고 `ByteUnpack.app`을 응용 프로그램 폴더로 옮긴 뒤 실행하세요. 앱은 Developer ID Application으로 서명했으며 Apple 공증 티켓을 포함합니다. 0.1.2부터는 앱의 업데이트 팝업에서 다운로드하고 설치할 수 있습니다.

## 코드 실행

사이드바의 **Run Code**에서 문법 강조가 적용된 샘플을 실행하거나 직접 작성한 코드를 붙여넣을 수 있습니다. PHP와 Rust 코드는 WebAssembly로 로컬에서 실행합니다.

- **PHP Runner**에는 PHP 8.6.0과 8.5가 포함됩니다. PHP 8.4부터 7.4까지는 처음 실행할 때 내려받은 뒤 오프라인으로 사용할 수 있습니다.
- **Rust Runner**는 단일 Rust 파일을 컴파일해 실행합니다. 기본값은 **Stable**이고 탭별로 정확한 버전을 고정할 수 있습니다. 필요한 도구가 없으면 **Install & Run**으로 설치하고 이어서 실행합니다.
- **Node Runner**는 JavaScript, TypeScript, TSX, JSX 단일 파일을 변환하고 Node.js 22.13 이상에서 실행합니다. 호환 버전이 없으면 **Install & Run**으로 Node.js 26.14.0을 앱 데이터 폴더에 설치하고 이어서 실행합니다. JSX를 실행하려면 파일 안에 JSX 팩터리나 `React.createElement`가 필요합니다.

Finder의 **다음으로 열기**에서 ByteUnpack을 선택하거나 앱 창에 파일을 놓으면 파일 형식에 맞는 도구가 새 탭에서 열립니다.

macOS의 **Settings → File Associations**에서 지원 형식별 현재 기본 앱을 확인하고 ByteUnpack을 기본 앱으로 지정할 수 있습니다.

## 테마

설정(⌘,)에서 System, Light, Dark 중 하나를 고릅니다. System은 macOS의 화면 모드를 따르며 라이트와 다크 테마 선택을 각각 기억합니다.

### 라이트

| Paper | Glacier | Sand |
| --- | --- | --- |
| [![Paper](../screenshots/byteunpack-paper.jpg)](../screenshots/byteunpack-paper.jpg) | [![Glacier](../screenshots/byteunpack-glacier.jpg)](../screenshots/byteunpack-glacier.jpg) | [![Sand](../screenshots/byteunpack-sand.jpg)](../screenshots/byteunpack-sand.jpg) |

### 다크

| Graphite | Midnight | Forest |
| --- | --- | --- |
| [![Graphite](../screenshots/byteunpack-json.jpg)](../screenshots/byteunpack-json.jpg) | [![Midnight](../screenshots/byteunpack-midnight.jpg)](../screenshots/byteunpack-midnight.jpg) | [![Forest](../screenshots/byteunpack-forest.jpg)](../screenshots/byteunpack-forest.jpg) |

## 탭 비교

`⌘T`로 새 탭을 열고, 탭 이름을 더블클릭해 바꿀 수 있습니다. **Compare tabs**를 열면 양쪽에서 원하는 탭의 입력 원본이나 실행 결과를 고를 수 있습니다. **Swap**은 비교 순서를 바꾸고 **Show diff**는 달라진 줄을 보여줍니다. 열린 탭과 내용은 이 컴퓨터에 저장되며 앱을 다시 열 때 복원됩니다. 메인 창의 크기와 최대화·전체 화면 상태도 복원합니다. 자동 저장과 복원을 끄려면 **Settings → General → Restore tabs on launch**를 해제하세요.

메뉴 막대의 **Quick Panel**에서는 붙여넣은 텍스트를 자동으로 감지하거나 도구를 직접 고를 수 있습니다. 다른 앱에서 바로 열려면 **Settings → General → Open Quick Panel with ⌘C twice**를 켜고 macOS의 입력 모니터링을 허용하세요. 텍스트를 선택한 뒤 **⌘**를 누른 채 **C**를 두 번 누르면 됩니다.

![Before와 After 탭의 JSON 결과와 변경 줄을 나란히 보는 화면](../screenshots/byteunpack-comparison.jpg)

## 키보드 단축키

`⌘,`로 설정을 열고 **Keyboard shortcuts**를 선택합니다. 입력란을 클릭한 뒤 원하는 키 조합을 누릅니다. 미할당 항목에는 **Click to set**이 표시됩니다. Escape는 입력을 취소하고, **Clear** 또는 Backspace는 할당을 해제합니다. **Reset**은 전체 기본값을 복원합니다. 다른 기능과 충돌하는 조합은 저장 전에 안내합니다.

![Reset 버튼이 있는 키보드 단축키 설정](../screenshots/byteunpack-shortcuts.jpg)

| 영역 | 기본 단축키 |
| --- | --- |
| 앱 | ByteUnpack 열기(전역) `⌘⇧U` · 도구와 명령 검색 `⌘K` · 설정 열기 `⌘,` |
| 도구 | 실행 `⌘↵` · 파일 열기 `⌘O` · 결과 저장 `⌘S` · 입력 붙여넣기 `⌘⇧V` · 결과 복사 `⌘⇧C` |
| 탭 | 새 탭 `⌘T` · 현재 탭 닫기 `⌘W` · 이전 탭 `⌘⇧[` · 다음 탭 `⌘⇧]` |
| 편집기 검색 | 찾기 `⌘F` · 다음 항목 `⌘G` · 이전 항목 `⌘⇧G` |
| 화면 배치 | 단일 화면 `⌘1` · 좌우 분할 `⌘2` · 상하 분할 `⌘3` |
| 편집기 글자 크기 | 키우기 `⌘=` · 줄이기 `⌘−` · 기본 크기 `⌘0` |

탭 단축키가 기본값이면 `⌃⇧Tab`과 `⌃Tab`으로도 이전·다음 탭으로 이동할 수 있습니다.

![탭 전환, 편집기 검색, 화면 분할 단축키](../screenshots/byteunpack-shortcut-layout.jpg)

| 기능 | 도구 |
| --- | --- |
| 포맷과 변환 | JSON 포맷·압축·검증, Base64 텍스트, ASCII ↔ Hex, URL 파싱과 퍼센트 인코딩 |
| 검사와 비교 | JWT 헤더와 클레임, Unix 타임스탬프, 텍스트 Diff |
| 생성 | UUID v4, ULID, SHA-256·Keccak-256 등 해시 |

## 로컬에서 실행하기

데스크톱 앱에는 macOS 14 이상을 사용하는 Apple Silicon Mac, Xcode Command Line Tools, Rust, Node.js 24 LTS가 필요합니다. 저장소 루트에서 실행합니다.

```sh
npm ci
npm run tauri -- dev
```

로컬에서 실행할 앱 번들을 빌드하고 엽니다.

```sh
npm run tauri -- build --bundles app
app="src-tauri/target/release/bundle/macos/ByteUnpack.app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
open "$app"
```

터미널에서도 같은 도구를 쓸 수 있습니다.

```sh
printf 'abc' | cargo run --locked -q -p byteunpack-cli -- run base64 --mode encode
# YWJj
```

## 인코더 검증 방법

Rust Anything 5.1.0으로 Base64와 Hex 함수 4개를 독립적으로 작성한 Swift 기준 구현과 비교했습니다. 871건에서 결과가 일치했습니다. 고정 버전의 CLI를 `.tools/bin/rust-anything`에 설치하거나 `RUST_ANYTHING_BIN`에 절대 경로를 지정합니다. 검증에는 Rust 1.97 이상과 `swiftc`가 필요합니다.

```sh
cargo test --workspace --locked
bash verification/check-encoding.sh
```

[Rust Anything 5.1.0](https://github.com/erkamyaman/rust-anything/releases/tag/v5.1.0)

## 프로젝트 상태

DevUtils 1.17.0 공식 데모에 나온 도구 47개를 제공합니다. 지원 옵션과 원본과의 차이는 기능표를 참고하세요. `⌘K`로 도구와 명령을 검색하고 `⌘,`로 테마, 폰트, 분할 화면, 업데이트 확인을 설정할 수 있습니다. 앱의 기본 언어는 영어입니다. **설정 → 화면 → 언어**에서 한국어 등 다른 언어를 선택할 수 있습니다. [기능표](../devutils-coverage.md)

## 라이선스

ByteUnpack은 MIT 라이선스로 배포합니다. [MIT](../../LICENSE)
