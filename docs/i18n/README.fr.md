# ByteUnpack

[English](../../README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · **Français** · [Deutsch](README.de.md) · [Português (Brasil)](README.pt-BR.md)

Des outils de développement hors ligne pour macOS. Collez des données pour les mettre en forme, examiner un jeton ou une URL, ou les convertir. L’application de bureau Tauri 2 et la CLI partagent un même noyau Rust.

![ByteUnpack affiche le JSON d’origine et le résultat formaté côte à côte](../screenshots/byteunpack-json.jpg)

![Réglages de ByteUnpack pour le thème, la police, la disposition et les mises à jour](../screenshots/byteunpack-settings.jpg)

## Thèmes

Dans les réglages (⌘,), choisissez System, Light ou Dark. System suit l’apparence de macOS et mémorise séparément les thèmes clair et sombre.

### Clair

| Paper | Glacier | Sand |
| --- | --- | --- |
| [![Paper](../screenshots/byteunpack-paper.jpg)](../screenshots/byteunpack-paper.jpg) | [![Glacier](../screenshots/byteunpack-glacier.jpg)](../screenshots/byteunpack-glacier.jpg) | [![Sand](../screenshots/byteunpack-sand.jpg)](../screenshots/byteunpack-sand.jpg) |

### Sombre

| Graphite | Midnight | Forest |
| --- | --- | --- |
| [![Graphite](../screenshots/byteunpack-json.jpg)](../screenshots/byteunpack-json.jpg) | [![Midnight](../screenshots/byteunpack-midnight.jpg)](../screenshots/byteunpack-midnight.jpg) | [![Forest](../screenshots/byteunpack-forest.jpg)](../screenshots/byteunpack-forest.jpg) |

## Comparaison d’onglets

Ouvrez un onglet avec `⌘T` et double-cliquez sur son nom pour le renommer. Dans **Compare tabs**, choisissez dans chaque volet l’onglet et son entrée ou sa sortie. **Swap** inverse l’ordre et **Show diff** affiche les lignes modifiées. Le contenu reste disponible pendant la session.

![Onglets Before et After avec le JSON formaté et les différences par ligne](../screenshots/byteunpack-comparison.jpg)

## Raccourcis clavier

Ouvrez les réglages avec `⌘,`, puis sélectionnez **Keyboard shortcuts**. Cliquez dans un champ et appuyez sur la combinaison souhaitée. **Click to set** signale une action sans raccourci. Appuyez sur Échap pour annuler la saisie, utilisez **Clear** ou Retour arrière pour retirer un raccourci, ou **Reset** pour rétablir tous les réglages d’origine. Les conflits sont signalés avant l’enregistrement.

![Réglages des raccourcis clavier avec le bouton Reset](../screenshots/byteunpack-shortcuts.jpg)

| Catégorie | Raccourcis par défaut |
| --- | --- |
| Application | Ouvrir ByteUnpack (global) `⌘⇧U` · Rechercher des outils et commandes `⌘K` · Ouvrir les réglages `⌘,` |
| Outils | Exécuter `⌘↵` · Ouvrir un fichier `⌘O` · Enregistrer le résultat `⌘S` · Coller l’entrée `⌘⇧V` · Copier le résultat `⌘⇧C` |
| Onglets | Nouveau `⌘T` · Fermer l’onglet courant `⌘W` · Précédent `⌘⇧[` · Suivant `⌘⇧]` |
| Recherche dans l’éditeur | Rechercher `⌘F` · Résultat suivant `⌘G` · Résultat précédent `⌘⇧G` |
| Disposition | Volet unique `⌘1` · Volets côte à côte `⌘2` · Volets superposés `⌘3` |
| Taille du texte | Agrandir `⌘=` · Réduire `⌘−` · Rétablir `⌘0` |

Avec les raccourcis d’onglets par défaut, `⌃⇧Tab` et `⌃Tab` ouvrent aussi l’onglet précédent et le suivant.

![Raccourcis pour les onglets, la recherche et les volets](../screenshots/byteunpack-shortcut-layout.jpg)

| Fonction | Outils |
| --- | --- |
| Mise en forme et conversion | Formater, minifier et valider le JSON, texte Base64, ASCII ↔ Hex, analyse d’URL et encodage en pourcentage |
| Inspection et comparaison | En-tête et claims JWT, horodatages Unix, différences de texte au format unifié |
| Génération | UUID v4, ULID et hachages dont SHA-256 et Keccak-256 |

## Exécuter en local

Pour l’application de bureau, utilisez un Mac Apple Silicon sous macOS 14 ou une version ultérieure, ainsi que Xcode Command Line Tools, Rust et Node.js 24 LTS. Lancez ces commandes à la racine du dépôt.

```sh
npm ci
npm run tauri -- dev
```

Compilez et ouvrez l’application locale.

```sh
npm run tauri -- build --bundles app
app="src-tauri/target/release/bundle/macos/ByteUnpack.app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
open "$app"
```

Utilisez les mêmes outils dans votre terminal.

```sh
printf 'abc' | cargo run --locked -q -p byteunpack-cli -- run base64 --mode encode
# YWJj
```

## Vérification des encodeurs

Les quatre fonctions Base64 et Hex ont produit les mêmes résultats qu’une implémentation Swift indépendante sur les 871 cas comparés avec Rust Anything 5.1.0. Installez cette version de la CLI dans `.tools/bin/rust-anything` ou indiquez son chemin absolu dans `RUST_ANYTHING_BIN`. La vérification nécessite Rust 1.97 ou une version ultérieure et `swiftc`.

```sh
cargo test --workspace --locked
bash verification/check-encoding.sh
```

[Rust Anything 5.1.0](https://github.com/erkamyaman/rust-anything/releases/tag/v5.1.0)

## État du projet

Le catalogue comprend les 47 outils de la démonstration officielle de DevUtils 1.17.0. La liste de suivi détaille les options disponibles et les différences avec DevUtils. Les traductions couvrent le README. L’interface est en anglais. [Suivi des fonctionnalités](../devutils-coverage.md)

## Licence

ByteUnpack est disponible sous licence MIT. [MIT](../../LICENSE)
