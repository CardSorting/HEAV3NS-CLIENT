<!-- [LAYER: UI] -->
# HEAV3NS Game Client

This is the game you play in your web browser (and on phones) at **https://play.onjoysword.top**.

You don't need to download or install an `.exe` file. You just open the website, sign in, pick a character, and play.

## What's in each folder?

- **`web/`** — The game website itself (screens, 3D graphics, sound, menus, and buttons).
- **`core/`** — The game's movement, combat, and network math (written in Rust and built so browsers can run it).
- **`cloudflare/`** — The small website router that serves the game and connects it to the game server.
- **`mobile/`** — Settings and store billing files for the iPhone and Android app versions.
- **`tools/`** — Scripts used offline to turn raw game files into 3D models, icons, and sounds.
- **`bin/`** — Helper scripts for building, checking, and publishing the game.
- **`docs/`** — Extra notes and guides if you want the deep details ([see docs](docs/README.md)).

## Run it on your computer

1. Build the game engine file:
   ```bash
   cargo build --manifest-path core/Cargo.toml --target wasm32-unknown-unknown --release
   ```
2. Install web packages and start the local site:
   ```bash
   npm --prefix web install
   npm --prefix web run dev
   ```
3. Open **http://127.0.0.1:5178/** in your browser.
   (Start `HEAV3NS-SERVER` first if you want login and multiplayer to work locally.)

## Test it

```bash
cargo test --manifest-path core/Cargo.toml
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
```

## Publish a new version

```bash
node bin/deploy-client.mjs
```

This builds the game engine, builds the website, checks that nothing is missing, uploads it to **https://play.onjoysword.top**, and checks that the live site responds properly.
