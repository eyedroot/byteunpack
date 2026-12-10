# ByteUnpack Design System

Use shared tokens for colors, typography, and spacing on new screens. Build buttons and selection controls from shared components. Apply the same design rules to the JSON editor, Settings, and the command palette while making each screen's purpose clear.

## Tokens

| Area | Guidance | Source |
| --- | --- | --- |
| Spacing | Use 4 px increments. Leave 8 px between icons and labels, 12 px inside controls, and 16 px at screen edges. | [tokens.css](../src/design-system/tokens.css) |
| Typography | Use the system UI font. Use 11 px for secondary information, 12 px for controls, 13 px for default text, 15 px for small headings, and 20 px for screen titles. | [tokens.css](../src/design-system/tokens.css) |
| States | Use shared colors and borders for hover, selected, focus, and disabled states. | [components.css](../src/design-system/components.css) |
| Colors | Use Paper and Graphite as the defaults. Other palettes provide variables for the same roles. | [themes.css](../src/themes.css) |
| Title bar | Use a height of 48 px with a centerline at 24 px. Set the macOS window button positions in the Tauri configuration. | [tokens.css](../src/design-system/tokens.css), [tauri.conf.json](../src-tauri/tauri.conf.json) |

Use `--surface` for the workspace, `--panel-alt` for its toolbar, and `--editor` for code backgrounds. Use `--text` for primary text and `--muted` for secondary text. New themes assign their own colors to these roles. The sidebar draws a translucent background from the app surface. macOS desktop blur is controlled separately.

## Applying the Design System

1. Import the design system CSS at the app entry point. Pass the user's monospace font and font size to the editor through `--editor-font` and `--editor-font-size`.
2. Use `Button` for standard buttons, `IconButton` for icon-only buttons, and `SegmentedControl` for tool modes or switching between Input and Output. Give icon-only buttons an `aria-label`. [React components](../src/design-system/components.tsx)

   Use `ToolIcon` for tool icons, with `--tool-icon-size` reserving the same width in the sidebar and tabs. Format conversion tools use a shared arrow icon and show the conversion direction in the tool name and tab title. The language and file type SVGs come from Material Icon Theme, and its license is included in the build. [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme/tree/fc676cab6b20f7db908c22bebc518a51349bf8e0/icons) · [Bundled license](../public/licenses/material-icon-theme.txt)

3. Use a token that matches the layout's spacing or sizing needs, such as `var(--space-4)`. If a pattern without a shared component recurs across screens, move it into a shared component in the next round of work.

```tsx
<Button variant="primary" onClick={run}>Run</Button>
<IconButton aria-label="Settings" onClick={openSettings}><Settings /></IconButton>
```

After making changes, check the default light and dark themes, narrow windows, split layouts, and keyboard focus. For title bar changes, verify the vertical alignment of the native window buttons and web controls in the macOS app.
