//! Finding, reading and writing the scripts in the open folder. A script is
//! named by its path relative to that folder, with `/` between the parts.

use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

use crate::backups;

/// Whether the folder is a Unity project's root.
pub fn is_project(root: &Path) -> bool {
    root.join("Assets").is_dir()
}

/// The scripts: every `.txt` file with at least one heading, under a Unity
/// project's `Assets/`, or anywhere in a folder that isn't a project. Hidden
/// folders, linked folders and what Unity ignores (a name ending in `~`) are
/// skipped, and so is a subfolder or a file that can't be read.
pub fn list(root: &Path) -> io::Result<Vec<String>> {
    let mut found = Vec::new();
    let mut folders = Vec::new();
    if is_project(root) {
        collect(&root.join("Assets"), "Assets/", &mut found, &mut folders)?;
    } else {
        collect(root, "", &mut found, &mut folders)?;
    }
    while let Some(folder) = folders.pop() {
        let _ = collect(
            &root.join(&folder),
            &format!("{folder}/"),
            &mut found,
            &mut folders,
        );
    }
    found.sort();
    Ok(found)
}

fn collect(
    folder: &Path,
    prefix: &str,
    found: &mut Vec<String>,
    folders: &mut Vec<String>,
) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name
            .to_str()
            .filter(|name| !name.starts_with('.') && !name.ends_with('~'))
        else {
            continue;
        };
        if entry.file_type()?.is_dir() {
            folders.push(format!("{prefix}{name}"));
        } else if is_text(Path::new(name)) && has_heading(&entry.path()) {
            found.push(format!("{prefix}{name}"));
        }
    }
    Ok(())
}

/// Whether any line starts with `#`, as a node's heading does to Dialog. A
/// `\r` counts as a line break here, so that a file with only those is listed
/// and its problem can be shown.
fn has_heading(file: &Path) -> bool {
    // Not a pipe or a device, which could block the read.
    if !file.is_file() {
        return false;
    }
    let Ok(bytes) = fs::read(file) else {
        return false;
    };
    String::from_utf8_lossy(&bytes)
        .trim_start_matches('\u{feff}')
        .split(['\n', '\r'])
        .any(|line| line.trim_start().starts_with('#'))
}

pub fn read(root: &Path, script: &str) -> Result<String, String> {
    let bytes =
        fs::read(locate(root, script)?).map_err(|e| format!("Couldn't open {script}: {e}"))?;
    String::from_utf8(bytes).map_err(|_| {
        format!("Couldn't open {script}: it isn't UTF-8 text. Save it as UTF-8 first.")
    })
}

/// Saves a script, after backing up what it replaces. Without the backup
/// nothing is written: a full disk could lose both the old text and the new.
pub fn write(root: &Path, backups: &Path, script: &str, text: &str) -> Result<(), String> {
    let file = locate(root, script)?;
    backups::keep(backups, &file)
        .map_err(|e| format!("Couldn't save {script}, because backing it up failed: {e}"))?;
    fs::write(file, text).map_err(|e| format!("Couldn't save {script}: {e}"))
}

/// The file on disk, refusing anything but a `.txt` inside the folder.
fn locate(root: &Path, script: &str) -> Result<PathBuf, String> {
    let relative = Path::new(script);
    let inside = relative
        .components()
        .all(|part| matches!(part, Component::Normal(_)));
    if !inside || !is_text(relative) {
        return Err(format!("{script} isn't a script in the open folder."));
    }
    Ok(root.join(relative))
}

fn is_text(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("txt"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(files: &[&str]) -> tempfile::TempDir {
        let root = tempfile::tempdir().unwrap();
        for file in files {
            let path = root.path().join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "# Start\n").unwrap();
        }
        root
    }

    #[test]
    fn lists_txt_files_at_every_depth() {
        let root = folder(&[
            "b.txt",
            "a.TXT",
            "one/two/c.txt",
            "note.md",
            "b.txt.meta",
            ".git/d.txt",
            ".e.txt",
        ]);
        assert_eq!(
            list(root.path()).unwrap(),
            ["a.TXT", "b.txt", "one/two/c.txt"]
        );
    }

    #[test]
    fn lists_only_files_with_a_heading() {
        let root = folder(&[]);
        for (file, text) in [
            ("plain.txt", "Just a license.\nSee #4.\n"),
            ("empty.txt", ""),
            ("indented.txt", "// note\r\n\t## Node\r\n"),
            ("marked.txt", "\u{feff}# Start"),
            ("returns.txt", "// note\r# Start\r"),
        ] {
            fs::write(root.path().join(file), text).unwrap();
        }
        assert_eq!(
            list(root.path()).unwrap(),
            ["indented.txt", "marked.txt", "returns.txt"]
        );
    }

    #[test]
    fn a_project_is_searched_under_assets_only() {
        let root = folder(&[
            "Assets/a.txt",
            "Assets/Level/Scripts/b.txt",
            "Assets/Samples~/c.txt",
            "Packages/d.txt",
            "e.txt",
        ]);
        assert!(is_project(root.path()));
        assert_eq!(
            list(root.path()).unwrap(),
            ["Assets/Level/Scripts/b.txt", "Assets/a.txt"]
        );
    }

    #[test]
    fn listing_a_missing_folder_fails() {
        let root = folder(&[]);
        assert!(list(&root.path().join("gone")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn linked_folders_are_not_followed() {
        let root = folder(&["one/a.txt"]);
        std::os::unix::fs::symlink(root.path(), root.path().join("one/loop")).unwrap();
        assert_eq!(list(root.path()).unwrap(), ["one/a.txt"]);
    }

    #[test]
    fn text_survives_a_round_trip_byte_for_byte() {
        let root = folder(&["one/a.txt"]);
        let text = "\u{feff}# Café\r\nMa []: 你好\n\ttail";
        write(root.path(), &root.path().join("backups"), "one/a.txt", text).unwrap();
        assert_eq!(
            fs::read(root.path().join("one/a.txt")).unwrap(),
            text.as_bytes()
        );
        assert_eq!(read(root.path(), "one/a.txt").unwrap(), text);
    }

    #[test]
    fn nothing_is_saved_without_a_backup() {
        let root = folder(&["a.txt"]);
        // A file where the backups' folder should be.
        let backups = root.path().join("backups");
        fs::write(&backups, "").unwrap();
        let error = write(root.path(), &backups, "a.txt", "new").unwrap_err();
        assert!(error.contains("backing it up"), "{error}");
        assert_eq!(read(root.path(), "a.txt").unwrap(), "# Start\n");
    }

    #[test]
    fn refuses_text_that_is_not_utf8() {
        let root = folder(&["a.txt"]);
        fs::write(root.path().join("a.txt"), b"caf\xe9").unwrap();
        assert!(read(root.path(), "a.txt").unwrap_err().contains("UTF-8"));
    }

    #[test]
    fn refuses_anything_but_scripts_inside_the_folder() {
        let root = folder(&["a.txt", "b.md", "inner/c.txt"]);
        let inner = root.path().join("inner");
        let absolute = root.path().join("a.txt");
        for script in ["../a.txt", "../b.md", "c.md", absolute.to_str().unwrap()] {
            assert!(read(&inner, script).is_err(), "{script}");
            assert!(write(&inner, root.path(), script, "x").is_err(), "{script}");
        }
        assert_eq!(fs::read_to_string(absolute).unwrap(), "# Start\n");
    }
}
