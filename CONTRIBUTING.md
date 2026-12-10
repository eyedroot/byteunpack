# Contributing to ByteUnpack

Bug reports, fixes, tests, documentation, and translations are welcome. Search existing issues before opening one. For a bug report, include your operating system, ByteUnpack version, steps to reproduce, and the expected and actual result. Use sample data you can share publicly.

## Making a change

1. Fork the repository and create a branch from `main` in your fork.
2. Set up Node.js 24 LTS and stable Rust. See [Run locally](README.md#run-locally) for platform prerequisites and desktop development commands.
3. Keep the change focused. For UI changes, follow the [design system](docs/design-system.md) and reuse existing tokens and components.
4. Run the checks below, then open a pull request from your branch into `main`. Describe what changed, how you verified it, and any related issue. For visible UI changes, include a screenshot when practical.

## Checks

Run these commands from the repository root.

```sh
npm ci
npm test
cargo test --locked --workspace
```

GitHub Actions runs the JavaScript and Rust workspace tests for pull requests to `main`. For changes involving native behavior or editor interactions, see the [verification guide](verification/README.md) for additional checks.
