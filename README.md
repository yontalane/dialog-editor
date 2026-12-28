# Dialog Writer

A desktop app for writing scripts for the
[Yontalane Dialog](https://github.com/yontalane/UnityPackages/tree/main/Packages/com.yontalane.dialog)
Unity package: a text editor that knows the script format and the Unity
project around it, with project add-ons for what's particular to one game.
It works for any game that uses Dialog, and doesn't need Unity open.

**Status:** in development. There's nothing to download yet.

Planned for macOS and Windows. See the [roadmap](docs/roadmap.md) for
what each milestone brings.

## Building it

You need [Node](https://nodejs.org) and Tauri's
[prerequisites](https://tauri.app/start/prerequisites/), which include Rust.

```sh
npm install
npm run tauri dev      # run the app, reloading as you edit
npm run tauri build    # build it, into src-tauri/target/release/bundle
```

Checks:

```sh
npm test                          # front end tests
npm run check                     # types
(cd src-tauri && cargo test)      # Rust tests
```

`samples/` has a few scripts to try it on.

## License

MIT. See [LICENSE](LICENSE).
