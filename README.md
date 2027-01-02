# Dialog Writer

A desktop app for writing scripts for the
[Yontalane Dialog](https://github.com/yontalane/UnityPackages/tree/main/Packages/com.yontalane.dialog)
Unity package: a text editor that knows the script format and the Unity
project around it, with project add-ons for what's particular to one game.
It works for any game that uses Dialog, and doesn't need Unity open.

**Status:** in development. There are no releases yet, only test builds.

Planned for macOS and Windows. See the [roadmap](docs/roadmap.md) for
what each milestone brings.

## Which files are scripts

In a Unity project, every `.txt` file under `Assets/` with at least one `#`
heading. To narrow that, list the folders in a `dialog_data.json` anywhere
under `Assets/`:

```json
{ "scripts": { "folders": ["Assets/Dialog"] } }
```

## Which pictures and sounds it knows

The ones in the project's `Resources` folders, where Dialog looks for portraits and sounds. If your game finds them some other way, list their folders in `dialog_data.json`:

```json
{
  "assets": {
    "portraits": { "folders": ["Assets/Art/Portraits"] },
    "sounds": { "folders": ["Resources/Voices", "Assets/Audio"] },
    "groups": { "Scenes": { "folders": ["Resources/Places"], "pattern": "Scene*" } }
  }
}
```

- **A folder starting with `Resources`** means that folder in every `Resources` folder. Its files go by the names Unity loads them by, such as `Voices/hello`.
- **Any other folder** is a path from the project's root. Its files go by their path inside it, without the extension: `Assets/Art/Portraits/Mira/happy.png` is `Mira/happy`.
- **A sliced image** goes by its slices' names, or in a `Resources` folder by the file's own name.
- **A group** is a set of pictures and sounds of your own. `pattern` is optional, and can be used for portraits and sounds too: `*` stands for any text and `?` for one character.

## Entries from packages

A Unity package whose code answers Dialog calls can ship a `dialog_data.json` of its own, best at the package's root, to describe its functions, variables, keywords and characters. The app reads it from every package the project uses and never writes to it. An entry of the same name in your project's file replaces it.

## Backups

Before each save, the script as it was on disk is copied to the app's own
folder, outside your project. The newest 50 copies of each script are kept,
named by date and time, in a folder with the script's own full path:

- **Mac:** `~/Library/Application Support/com.yontalane.dialog-writer/backups/`
- **Windows:** `%LOCALAPPDATA%\com.yontalane.dialog-writer\backups\`

## Changes made outside the app

If Unity, git or another editor changes the script you have open, the app
takes in the new version, unless you have unsaved changes. Then it asks which
version to keep. Saving never replaces a change you haven't been told about.

## Test builds

Every push is tested and built for both systems. To get a build, open a
successful run on the
[Actions page](https://github.com/yontalane/dialog-editor/actions/workflows/ci.yml)
and download it from "Artifacts" at the bottom (you need to be signed in to
GitHub).

The builds aren't signed yet, so your system warns you the first time:

- **Mac:** open the app and dismiss the warning, then choose "Open Anyway"
  in System Settings → Privacy & Security, and confirm with your password or
  Touch ID.
- **Windows:** in the SmartScreen warning, choose "More info", then
  "Run anyway".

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

`samples/` has a few scripts to try it on. [`corpus/`](corpus/README.md) holds
the scripts that check the app's parser against Dialog's.

## License

MIT. See [LICENSE](LICENSE).
