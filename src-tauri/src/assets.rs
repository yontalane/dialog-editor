//! The open folder's pictures and sounds, and what Unity's `.meta` files say
//! about the pictures. Nothing here writes. The page decides which of them
//! count, from what's in `dialog_data.json`. A file is named by its path
//! relative to the open folder, with `/` between the parts.

use std::collections::VecDeque;
use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::scripts;

/// What Unity imports as a texture. Not all of them can be shown.
const IMAGES: [&str; 13] = [
    "bmp", "exr", "gif", "hdr", "iff", "jpeg", "jpg", "pict", "png", "psd", "tga", "tif", "tiff",
];

/// What Unity imports as an audio clip. Not all of them can be played.
const SOUNDS: [&str; 10] = [
    "aif", "aiff", "flac", "it", "mod", "mp3", "ogg", "s3m", "wav", "xm",
];

#[derive(Debug, Default, PartialEq, serde::Serialize)]
pub struct Files {
    images: Vec<String>,
    sounds: Vec<String>,
}

/// How Unity imports an image.
#[derive(Debug, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Import {
    /// Whether there's a sprite in it. An ordinary texture has none, and nor does
    /// an image set to be sliced that hasn't been yet.
    is_sprite: bool,
    /// The sprites it's cut into, if it is.
    slices: Vec<Slice>,
}

/// A part of an image, in pixels. As in Unity, `y` is the distance from the
/// image's bottom edge to the slice's.
#[derive(Debug, Default, PartialEq, serde::Serialize)]
pub struct Slice {
    name: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// Every picture and sound under a Unity project's `Assets/`, or anywhere in a
/// folder that isn't a project. What [`scripts::list`] skips is skipped, and so
/// are links.
pub fn list(root: &Path) -> Files {
    let mut files = Files::default();
    let top = if scripts::is_project(root) {
        "Assets/"
    } else {
        ""
    };
    let mut folders = VecDeque::from([top.to_string()]);
    while let Some(prefix) = folders.pop_front() {
        let Ok(entries) = fs::read_dir(root.join(&prefix)) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name) = name
                .to_str()
                .filter(|name| !scripts::is_skipped(Path::new(name)))
            else {
                continue;
            };
            match entry.file_type() {
                Ok(kind) if kind.is_dir() => folders.push_back(format!("{prefix}{name}/")),
                Ok(kind) if kind.is_file() => {
                    if is_image(Path::new(name)) {
                        files.images.push(format!("{prefix}{name}"));
                    } else if is_sound(Path::new(name)) {
                        files.sounds.push(format!("{prefix}{name}"));
                    }
                }
                _ => {}
            }
        }
    }
    files.images.sort();
    files.sounds.sort();
    files
}

/// How Unity imports each of these images. `None` for one without a `.meta`,
/// which Unity hasn't seen yet, or if it can't be read.
pub fn imports(root: &Path, images: &[String]) -> Vec<Option<Import>> {
    images
        .iter()
        .map(|image| {
            let mut meta = locate(root, image).ok()?.into_os_string();
            meta.push(".meta");
            let meta = PathBuf::from(meta);
            // A link could lead anywhere, and a pipe could block the read.
            if !fs::symlink_metadata(&meta).is_ok_and(|kind| kind.is_file()) {
                return None;
            }
            Some(parse(&String::from_utf8_lossy(&fs::read(meta).ok()?)))
        })
        .collect()
}

/// A picture's or sound's contents.
pub fn read(root: &Path, asset: &str) -> Result<Vec<u8>, String> {
    fs::read(locate(root, asset)?).map_err(|e| format!("Couldn't open {asset}: {e}"))
}

/// The file on disk, refusing anything that [`list`] wouldn't have found.
fn locate(root: &Path, asset: &str) -> Result<PathBuf, String> {
    let relative = Path::new(asset);
    let listed = relative
        .components()
        .all(|part| matches!(part, Component::Normal(_)))
        && (is_image(relative) || is_sound(relative))
        && !scripts::is_skipped(relative)
        && (!scripts::is_project(root) || relative.starts_with("Assets"));
    if !listed {
        return Err(format!(
            "{asset} isn't a picture or sound in the open folder."
        ));
    }
    let failed = |e| format!("Couldn't open {asset}: {e}");
    let file = root.join(relative).canonicalize().map_err(failed)?;
    // A link could lead anywhere.
    if !file.starts_with(root.canonicalize().map_err(failed)?) || !file.is_file() {
        return Err(format!("{asset} isn't a file in the open folder."));
    }
    Ok(file)
}

pub fn is_image(path: &Path) -> bool {
    has_extension(path, &IMAGES)
}

pub fn is_sound(path: &Path) -> bool {
    has_extension(path, &SOUNDS)
}

fn has_extension(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .is_some_and(|found| extensions.iter().any(|one| found.eq_ignore_ascii_case(one)))
}

/// Reads an image's `.meta`. Unity always lays these out the same way, so the
/// indentation tells a sprite's own fields from those of what's inside it.
fn parse(meta: &str) -> Import {
    let mut import = Import::default();
    let mut is_sliced = false;
    // Whether the lines are in `spriteSheet`, then in its `sprites`, then in a sprite's `rect`.
    let (mut in_sheet, mut in_sprites, mut in_rect) = (false, false, false);
    for line in meta.lines() {
        let content = line.trim_start_matches(' ');
        let indent = line.len() - content.len();
        // A list's items are as far in as its name, so `- ` counts as indentation.
        let (starts_item, content) = match content.strip_prefix("- ") {
            Some(rest) => (true, rest),
            None => (false, content),
        };
        let Some((key, value)) = content.split_once(':') else {
            continue;
        };
        let value = value.trim();
        if indent <= 2 {
            in_sheet = key == "spriteSheet";
            in_sprites = false;
            match key {
                "textureType" => import.is_sprite = value == "8",
                "spriteMode" => is_sliced = value == "2",
                _ => {}
            }
            continue;
        }
        if !in_sheet {
            continue;
        }
        if indent == 4 {
            if starts_item && in_sprites {
                import.slices.push(Slice::default());
                in_rect = false;
            } else {
                in_sprites = key == "sprites";
                continue;
            }
        }
        let Some(slice) = import.slices.last_mut().filter(|_| in_sprites) else {
            continue;
        };
        if indent == 4 || (indent == 6 && !starts_item) {
            in_rect = key == "rect";
            if key == "name" {
                slice.name = scalar(value);
            }
        } else if in_rect && indent == 8 {
            let number = value.parse().unwrap_or_default();
            match key {
                "x" => slice.x = number,
                "y" => slice.y = number,
                "width" => slice.width = number,
                "height" => slice.height = number,
                _ => {}
            }
        }
    }
    // An image that was once sliced keeps its old slices.
    if !is_sliced {
        import.slices.clear();
    } else if import.slices.is_empty() {
        import.is_sprite = false;
    }
    import
}

/// A YAML value on one line, without its quotes and escapes.
fn scalar(value: &str) -> String {
    if let Some(inner) = quoted(value, '\'') {
        return inner.replace("''", "'");
    }
    let Some(inner) = quoted(value, '"') else {
        return value.to_string();
    };
    let mut text = String::new();
    let mut units: Vec<u16> = Vec::new();
    let mut characters = inner.chars();
    while let Some(character) = characters.next() {
        let escape = (character == '\\').then(|| characters.next()).flatten();
        let digits = match escape {
            Some('x') => 2,
            Some('u') => 4,
            Some('U') => 8,
            _ => 0,
        };
        if digits > 0 {
            let hex: String = characters.by_ref().take(digits).collect();
            let code = u32::from_str_radix(&hex, 16).unwrap_or(0xfffd);
            // Two `\u`s can make one character.
            match u16::try_from(code) {
                Ok(unit) => units.push(unit),
                Err(_) => {
                    let whole = char::from_u32(code).unwrap_or('\u{fffd}');
                    units.extend_from_slice(whole.encode_utf16(&mut [0; 2]));
                }
            }
            continue;
        }
        text.push_str(&String::from_utf16_lossy(&units));
        units.clear();
        text.push(match escape {
            Some('n') => '\n',
            Some('t') => '\t',
            Some('_') => '\u{a0}',
            Some(other) => other,
            None => character,
        });
    }
    text.push_str(&String::from_utf16_lossy(&units));
    text
}

fn quoted(value: &str, quote: char) -> Option<&str> {
    value.strip_prefix(quote)?.strip_suffix(quote)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SLICED: &str = r#"fileFormatVersion: 2
guid: 17c6aff09e8ea41eb896a16c5744f0ec
TextureImporter:
  internalIDToNameTable:
  - first:
      213: -923337845
    second: Left
  serializedVersion: 13
  spriteMode: 2
  textureType: 8
  platformSettings:
  - serializedVersion: 4
    buildTarget: Standalone
  spriteSheet:
    serializedVersion: 2
    sprites:
    - serializedVersion: 2
      name: Left
      rect:
        serializedVersion: 2
        x: 0
        y: 112
        width: 16
        height: 24.5
      alignment: 0
      pivot: {x: 0.5, y: 0.5}
      outline:
      - - {x: 1, y: 2}
        - {x: 3, y: 4}
      bones:
      - length: 5
        name: spine
        x: 99
    - serializedVersion: 2
      name: 'Mira: it''s'
      rect:
        serializedVersion: 2
        x: 16
        y: 0
        width: 8
        height: 8
    - name: "caf\xE9 \u4F60\uD83D\uDE00 \"b\""
      rect:
        x: 1
        y: 2
        width: 3
        height: 4
    outline: []
    name: not a slice
  userData: 
"#;

    fn slice(name: &str, [x, y, width, height]: [f64; 4]) -> Slice {
        Slice {
            name: name.into(),
            x,
            y,
            width,
            height,
        }
    }

    fn folder(files: &[(&str, &str)]) -> tempfile::TempDir {
        let root = tempfile::tempdir().unwrap();
        for (file, text) in files {
            let path = root.path().join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        root
    }

    #[test]
    fn reads_a_sliced_images_sprites() {
        let expected = Import {
            is_sprite: true,
            slices: vec![
                slice("Left", [0.0, 112.0, 16.0, 24.5]),
                slice("Mira: it's", [16.0, 0.0, 8.0, 8.0]),
                slice("café 你😀 \"b\"", [1.0, 2.0, 3.0, 4.0]),
            ],
        };
        assert_eq!(parse(SLICED), expected);
        assert_eq!(parse(&SLICED.replace('\n', "\r\n")), expected);
    }

    #[test]
    fn slices_left_from_before_do_not_count() {
        let import = parse(&SLICED.replace("spriteMode: 2", "spriteMode: 1"));
        assert!(import.is_sprite);
        assert_eq!(import.slices, []);
    }

    #[test]
    fn an_ordinary_texture_or_an_unsliced_sheet_is_not_a_sprite() {
        assert!(!parse("TextureImporter:\n  spriteMode: 2\n  textureType: 8\n").is_sprite);
        assert!(!parse(&SLICED.replace("textureType: 8", "textureType: 0")).is_sprite);
    }

    #[test]
    fn a_project_is_searched_under_assets_only() {
        let root = folder(&[
            ("Assets/b/Mira.PNG", ""),
            ("Assets/a.wav", ""),
            ("Assets/a.wav.meta", ""),
            ("Assets/a.txt", ""),
            ("Assets/Art~/no.png", ""),
            ("Assets/.hidden/no.png", ""),
            ("Library/no.png", ""),
        ]);
        let files = list(root.path());
        assert_eq!(files.images, ["Assets/b/Mira.PNG"]);
        assert_eq!(files.sounds, ["Assets/a.wav"]);
    }

    #[test]
    fn an_image_without_a_meta_has_no_import() {
        let root = folder(&[("a.png", ""), ("a.png.meta", SLICED), ("b.png", "")]);
        let found = imports(root.path(), &["a.png".into(), "b.png".into()]);
        assert_eq!(found[0].as_ref().unwrap().slices.len(), 3);
        assert_eq!(found[1], None);
    }

    #[test]
    fn reads_only_pictures_and_sounds_that_would_be_listed() {
        let root = folder(&[
            ("game/Assets/a.png", "a"),
            ("game/Assets/a.txt", "no"),
            ("game/Assets/Art~/a.png", "no"),
            ("game/b.png", "no"),
            ("c.png", "no"),
        ]);
        let game = root.path().join("game");
        let absolute = game.join("Assets/a.png");
        assert_eq!(read(&game, "Assets/a.png").unwrap(), b"a");
        for asset in [
            "Assets/a.txt",
            "Assets/Art~/a.png",
            "Assets/gone.png",
            "b.png",
            "../c.png",
            "Assets/../../c.png",
            absolute.to_str().unwrap(),
        ] {
            assert!(read(&game, asset).is_err(), "{asset}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn links_out_of_the_folder_are_not_followed() {
        use std::os::unix::fs::symlink;
        let root = folder(&[
            ("game/a.png", ""),
            ("out/b.png", "no"),
            ("out/b.png.meta", SLICED),
        ]);
        let (game, out) = (root.path().join("game"), root.path().join("out"));
        symlink(&out, game.join("linked")).unwrap();
        symlink(out.join("b.png"), game.join("c.png")).unwrap();
        symlink(out.join("b.png.meta"), game.join("a.png.meta")).unwrap();
        assert_eq!(list(&game).images, ["a.png"]);
        assert!(read(&game, "linked/b.png").is_err());
        assert!(read(&game, "c.png").is_err());
        assert_eq!(imports(&game, &["a.png".into()]), [None]);
    }
}
