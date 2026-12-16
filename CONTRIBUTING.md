# Contributing to Triathlon

Contributions, bug reports, and self-hosting improvements are welcome!

## Development Setup

1. Install **Node.js 26+** and **pnpm 12+**.
2. Clone the repo and install dependencies:
   ```sh
   pnpm install
   ```
3. Run the full verification suite before opening a PR:
   ```sh
   pnpm check   # oxlint, oxfmt --check, typecheck, vitest
   pnpm build
   ```
4. If you touch `packages/native`, also verify the Rust workspace:
   ```sh
   cd packages/native
   cargo test --workspace
   ```

## Code Standards

- TypeScript packages follow strict `oxlint` rules (including vendored `anti-slop` and `anti-slop-effect` rules) and `oxfmt` formatting.
- Rust crates in `packages/native` use `#![forbid(unsafe_code)]` (or `#![deny(unsafe_code)]` only where iOS C FFI entrypoints require it) and must compile with zero warnings.
- Keep commits focused and descriptive. Do not commit personal domains, secrets, `.dev.vars`, or local `.tri/` data.
