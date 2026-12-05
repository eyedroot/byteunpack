# ByteUnpack 디자인 시스템

새 화면에서는 색상, 글꼴, 간격을 공통 토큰에서 가져오고 버튼과 선택 컨트롤은 공용 컴포넌트를 조합한다. JSON 편집기, 설정, 명령 팔레트가 같은 규칙을 쓰면서 각 화면의 역할이 드러나게 한다.

## 토큰

| 항목 | 기준 | 수정 위치 |
| --- | --- | --- |
| 간격 | 4px 단위. 아이콘과 라벨 사이 8px, 컨트롤 안쪽 12px, 화면 여백 16px | [tokens.css](../src/design-system/tokens.css) |
| 글꼴 | 시스템 UI 글꼴. 11px 보조 정보, 12px 컨트롤, 13px 기본, 15px 작은 제목, 20px 화면 제목 | [tokens.css](../src/design-system/tokens.css) |
| 상태 | hover, selected, focus, disabled에 공통 색과 테두리 사용 | [components.css](../src/design-system/components.css) |
| 색상 | Paper와 Graphite를 기본으로 사용하고 나머지 팔레트도 같은 역할의 변수를 제공 | [themes.css](../src/themes.css) |
| 창 상단 | 높이 48px, 중심 24px. macOS 창 버튼 위치는 Tauri 설정으로 맞춘다 | [tokens.css](../src/design-system/tokens.css), [tauri.conf.json](../src-tauri/tauri.conf.json) |

`--surface`는 작업 영역, `--panel-alt`는 그 안의 툴바, `--editor`는 코드 배경이다. 배경 위 글자는 `--text`, 보조 글자는 `--muted`로 지정한다. 새 테마는 이 역할을 그대로 유지하며 색상 값만 바꾼다. 사이드바는 앱 표면을 배경으로 반투명하게 그린다. macOS의 데스크톱 배경 블러 설정과는 별개다.

## 화면에 적용하기

1. 디자인 시스템의 CSS를 앱 진입점에서 불러온다. 편집기는 사용자가 선택한 고정폭 글꼴과 글자 크기를 `--editor-font`, `--editor-font-size`로 받는다.
2. 일반 버튼은 `Button`, 아이콘만 있는 버튼은 `IconButton`, 도구 모드나 Input/Output 전환은 `SegmentedControl`을 가져다 쓴다. 아이콘 버튼에는 `aria-label`을 준다. [React 컴포넌트](../src/design-system/components.tsx)
   도구 아이콘은 `ToolIcon`을 사용하고, 사이드바와 탭은 `--tool-icon-size`로 같은 너비의 칸을 확보한다. 형식 변환 도구는 공통 화살표 아이콘을 쓰며 변환 방향을 도구 이름과 탭 제목에 표기한다. 언어 및 파일 형식 SVG는 [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme/tree/fc676cab6b20f7db908c22bebc518a51349bf8e0/icons)에서 가져왔으며 라이선스는 [빌드에 포함한다](../public/licenses/material-icon-theme.txt).
3. 레이아웃에서 여백이나 크기가 필요하면 `var(--space-4)`처럼 역할에 맞는 토큰을 지정한다. 공용 컴포넌트에 없는 패턴이 여러 화면에서 반복되면 다음 작업에서 공용 컴포넌트로 옮긴다.

```tsx
<Button variant="primary" onClick={run}>Run</Button>
<IconButton aria-label="Settings" onClick={openSettings}><Settings /></IconButton>
```

수정 후 기본 라이트·다크, 좁은 창, 분할 화면, 키보드 포커스를 확인한다. 제목 표시줄을 수정했다면 macOS 앱에서 창 버튼과 웹 컨트롤의 세로 중심을 확인한다.
