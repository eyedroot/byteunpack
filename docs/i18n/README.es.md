# ByteUnpack

[English](../../README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · **Español** · [Français](README.fr.md) · [Deutsch](README.de.md) · [Português (Brasil)](README.pt-BR.md)

Herramientas de desarrollo sin conexión para macOS. Pega datos para darles formato, inspeccionar un token o una URL, o convertirlos a otro formato. La aplicación de escritorio con Tauri 2 y la CLI comparten un núcleo en Rust.

![ByteUnpack muestra el JSON de entrada y el resultado formateado lado a lado](../screenshots/byteunpack-json.jpg)

![Configuración de ByteUnpack con opciones de tema, fuente, diseño y actualizaciones](../screenshots/byteunpack-settings.jpg)

## Temas

En Ajustes (⌘,), elige System, Light o Dark. System sigue la apariencia de macOS y recuerda por separado los temas claro y oscuro.

### Claro

| Paper | Glacier | Sand |
| --- | --- | --- |
| [![Paper](../screenshots/byteunpack-paper.jpg)](../screenshots/byteunpack-paper.jpg) | [![Glacier](../screenshots/byteunpack-glacier.jpg)](../screenshots/byteunpack-glacier.jpg) | [![Sand](../screenshots/byteunpack-sand.jpg)](../screenshots/byteunpack-sand.jpg) |

### Oscuro

| Graphite | Midnight | Forest |
| --- | --- | --- |
| [![Graphite](../screenshots/byteunpack-json.jpg)](../screenshots/byteunpack-json.jpg) | [![Midnight](../screenshots/byteunpack-midnight.jpg)](../screenshots/byteunpack-midnight.jpg) | [![Forest](../screenshots/byteunpack-forest.jpg)](../screenshots/byteunpack-forest.jpg) |

## Comparación de pestañas

Abre una pestaña con `⌘T` y haz doble clic en su nombre para cambiarlo. En **Compare tabs**, elige la pestaña y su entrada o salida en cada panel. **Swap** invierte el orden y **Show diff** muestra las líneas que han cambiado. Las pestañas conservan sus datos durante la sesión.

![Pestañas Before y After con JSON formateado y diferencias por línea](../screenshots/byteunpack-comparison.jpg)

## Atajos de teclado

Pulsa `⌘,` y abre **Keyboard shortcuts** en los ajustes. Haz clic en un campo y pulsa la combinación deseada. **Click to set** indica que la acción no tiene un atajo asignado. Pulsa Escape para cancelar, usa **Clear** o Retroceso para quitar un atajo, o **Reset** para restaurar todos los valores predeterminados. Los conflictos se indican antes de guardar.

![Panel de atajos de teclado con el botón Reset](../screenshots/byteunpack-shortcuts.jpg)

| Área | Atajos predeterminados |
| --- | --- |
| Aplicación | Abrir ByteUnpack (global) `⌘⇧U` · Buscar herramientas y comandos `⌘K` · Abrir ajustes `⌘,` |
| Herramientas | Ejecutar `⌘↵` · Abrir archivo `⌘O` · Guardar salida `⌘S` · Pegar entrada `⌘⇧V` · Copiar salida `⌘⇧C` |
| Pestañas | Nueva `⌘T` · Cerrar la actual `⌘W` · Anterior `⌘⇧[` · Siguiente `⌘⇧]` |
| Búsqueda en el editor | Buscar `⌘F` · Coincidencia siguiente `⌘G` · Coincidencia anterior `⌘⇧G` |
| Diseño | Un panel `⌘1` · Paneles en paralelo `⌘2` · Paneles apilados `⌘3` |
| Tamaño del texto | Aumentar `⌘=` · Reducir `⌘−` · Restablecer `⌘0` |

Con los atajos de pestañas predeterminados, `⌃⇧Tab` y `⌃Tab` también llevan a la pestaña anterior y siguiente.

![Atajos de pestañas, búsqueda y pantalla dividida](../screenshots/byteunpack-shortcut-layout.jpg)

| Función | Herramientas |
| --- | --- |
| Formato y conversión | Formatear, minificar y validar JSON, Base64 para texto, ASCII ↔ hexadecimal, análisis de URL y codificación porcentual |
| Inspección y comparación | Cabecera y claims de JWT, marcas de tiempo Unix, diferencias de texto en formato unificado |
| Generación | UUID v4, ULID y hashes como SHA-256 y Keccak-256 |

## Ejecutar en local

Para la aplicación de escritorio necesitas un Mac con Apple Silicon y macOS 14 o posterior, Xcode Command Line Tools, Rust y Node.js 24 LTS. Ejecuta estos comandos desde la raíz del repositorio.

```sh
npm ci
npm run tauri -- dev
```

Compila y abre la aplicación local.

```sh
npm run tauri -- build --bundles app
app="src-tauri/target/release/bundle/macos/ByteUnpack.app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
open "$app"
```

Usa las mismas herramientas desde la terminal.

```sh
printf 'abc' | cargo run --locked -q -p byteunpack-cli -- run base64 --mode encode
# YWJj
```

## Cómo se verificaron los codificadores

Las cuatro funciones de Base64 y hexadecimal coincidieron con una implementación independiente en Swift en los 871 casos que se compararon con Rust Anything 5.1.0. Instala esa versión de la CLI en `.tools/bin/rust-anything` o indica su ruta absoluta en `RUST_ANYTHING_BIN`. La verificación requiere Rust 1.97 o posterior y `swiftc`.

```sh
cargo test --workspace --locked
bash verification/check-encoding.sh
```

[Rust Anything 5.1.0](https://github.com/erkamyaman/rust-anything/releases/tag/v5.1.0)

## Estado del proyecto

El catálogo incluye las 47 herramientas de la demostración oficial de DevUtils 1.17.0. Consulta el registro de funciones para ver las opciones disponibles y las diferencias con DevUtils. Las traducciones abarcan el README. La interfaz está en inglés. [Registro de funciones](../devutils-coverage.md)

## Licencia

ByteUnpack se distribuye bajo la licencia MIT. [MIT](../../LICENSE)
