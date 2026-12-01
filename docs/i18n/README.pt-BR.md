# ByteUnpack

[English](../../README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · **Português (Brasil)**

Ferramentas de desenvolvimento offline para macOS. Cole dados para formatá-los, inspecionar um token ou uma URL ou convertê-los para outro formato. O aplicativo desktop em Tauri 2 e a CLI compartilham o mesmo núcleo em Rust.

![ByteUnpack mostra a entrada JSON e o resultado formatado lado a lado](../screenshots/byteunpack-json.jpg)

![Configurações do ByteUnpack com tema, fonte, layout e verificação de atualizações](../screenshots/byteunpack-settings.jpg)

## Temas

Nos ajustes (⌘,), escolha System, Light ou Dark. System segue a aparência do macOS e guarda separadamente os temas claro e escuro.

### Claro

| Paper | Glacier | Sand |
| --- | --- | --- |
| [![Paper](../screenshots/byteunpack-paper.jpg)](../screenshots/byteunpack-paper.jpg) | [![Glacier](../screenshots/byteunpack-glacier.jpg)](../screenshots/byteunpack-glacier.jpg) | [![Sand](../screenshots/byteunpack-sand.jpg)](../screenshots/byteunpack-sand.jpg) |

### Escuro

| Graphite | Midnight | Forest |
| --- | --- | --- |
| [![Graphite](../screenshots/byteunpack-json.jpg)](../screenshots/byteunpack-json.jpg) | [![Midnight](../screenshots/byteunpack-midnight.jpg)](../screenshots/byteunpack-midnight.jpg) | [![Forest](../screenshots/byteunpack-forest.jpg)](../screenshots/byteunpack-forest.jpg) |

## Comparação de abas

Crie uma aba com `⌘T` e dê dois cliques no nome para renomeá-la. Em **Compare tabs**, escolha a aba e sua entrada ou saída em cada painel. **Swap** inverte a ordem e **Show diff** mostra as linhas alteradas. O conteúdo das abas fica disponível durante a sessão.

![Abas Before e After com JSON formatado e diferenças por linha](../screenshots/byteunpack-comparison.jpg)

## Atalhos de teclado

Abra os ajustes com `⌘,` e escolha **Keyboard shortcuts**. Clique no campo e pressione a combinação desejada. **Click to set** indica uma ação sem atalho. Pressione Escape para cancelar, use **Clear** ou Backspace para remover a atribuição ou selecione **Reset** para restaurar todos os padrões. Conflitos são indicados antes de salvar.

![Painel de atalhos do teclado com o botão Reset](../screenshots/byteunpack-shortcuts.jpg)

| Área | Atalhos padrão |
| --- | --- |
| Aplicativo | Abrir ByteUnpack (global) `⌘⇧U` · Buscar ferramentas e comandos `⌘K` · Abrir ajustes `⌘,` |
| Ferramentas | Executar `⌘↵` · Abrir arquivo `⌘O` · Salvar saída `⌘S` · Colar entrada `⌘⇧V` · Copiar saída `⌘⇧C` |
| Abas | Nova `⌘T` · Fechar a atual `⌘W` · Anterior `⌘⇧[` · Seguinte `⌘⇧]` |
| Busca no editor | Buscar `⌘F` · Próximo resultado `⌘G` · Resultado anterior `⌘⇧G` |
| Layout | Painel único `⌘1` · Lado a lado `⌘2` · Empilhado `⌘3` |
| Tamanho do texto | Aumentar `⌘=` · Diminuir `⌘−` · Redefinir `⌘0` |

Com os atalhos padrão de abas, `⌃⇧Tab` e `⌃Tab` também alternam para a aba anterior e seguinte.

![Atalhos para abas, busca no editor e divisão da tela](../screenshots/byteunpack-shortcut-layout.jpg)

| Função | Ferramentas |
| --- | --- |
| Formatação e conversão | Formatar, minificar e validar JSON, texto em Base64, ASCII ↔ Hex, análise de URL e codificação percentual |
| Inspeção e comparação | Cabeçalho e claims de JWT, timestamps Unix, comparação de texto no formato diff unificado |
| Geração | UUID v4, ULID e hashes como SHA-256 e Keccak-256 |

## Executar localmente

Para usar o aplicativo desktop, você precisa de um Mac com Apple Silicon e macOS 14 ou posterior, Xcode Command Line Tools, Rust e Node.js 24 LTS. Execute os comandos na raiz do repositório.

```sh
npm ci
npm run tauri -- dev
```

Compile e abra o pacote local do aplicativo.

```sh
npm run tauri -- build --bundles app
app="src-tauri/target/release/bundle/macos/ByteUnpack.app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
open "$app"
```

Use as mesmas ferramentas no terminal.

```sh
printf 'abc' | cargo run --locked -q -p byteunpack-cli -- run base64 --mode encode
# YWJj
```

## Verificação dos codificadores

As quatro funções de Base64 e Hex deram os mesmos resultados que uma implementação independente em Swift nos 871 casos comparados com Rust Anything 5.1.0. Instale essa versão da CLI em `.tools/bin/rust-anything` ou defina `RUST_ANYTHING_BIN` com seu caminho absoluto. A verificação requer Rust 1.97 ou posterior e `swiftc`.

```sh
cargo test --workspace --locked
bash verification/check-encoding.sh
```

[Rust Anything 5.1.0](https://github.com/erkamyaman/rust-anything/releases/tag/v5.1.0)

## Estado do projeto

O catálogo inclui as 47 ferramentas da demonstração oficial do DevUtils 1.17.0. Consulte a lista de funcionalidades para ver as opções disponíveis e as diferenças em relação ao DevUtils. As traduções abrangem o README. A interface do aplicativo está em inglês. [Lista de funcionalidades](../devutils-coverage.md)

## Licença

ByteUnpack é distribuído sob a licença MIT. [MIT](../../LICENSE)
