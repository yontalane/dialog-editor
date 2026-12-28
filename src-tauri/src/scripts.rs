//! Finding, reading and writing the scripts in the open folder. A script is
//! named by its path relative to that folder, with `/` between the parts.

use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

/// Every `.txt` file in the folder and its subfolders. Hidden folders and
/// linked folders are skipped, and so is a subfolder that can't be read.
pub fn list(root: &Path) -> io::Result<Vec<String>> {
    let mut found = Vec::new();
    let mut folders = Vec::new();
    collect(root, "", &mut found, &mut folders)?;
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
        let Some(name) = name.to_str().filter(|name| !name.starts_with('.')) else {
            continue;
        };
        if entry.file_type()?.is_dir() {
            folders.push(format!("{prefix}{name}"));
        } else if is_script(Path::new(name)) && entry.path().is_file() {
            found.push(format!("{prefix}{name}"));
        }
    }
    Ok(())
}

pub fn read(root: &Path, script: &str) -> Result<String, String> {
    let bytes =
        fs::read(locate(root, script)?).map_err(|e| format!("Couldn't open {script}: {e}"))?;
    String::from_utf8(bytes).map_err(|_| {
        format!("Couldn't open {script}: it isn't UTF-8 text. Save it as UTF-8 first.")
    })
}

pub fn write(root: &Path, script: &str, text: &str) -> Result<(), String> {
    fs::write(locate(root, script)?, text).map_err(|e| format!("Couldn't save {script}: {e}"))
}

/// The file on disk, refusing anything but a `.txt` inside the folder.
fn locate(root: &Path, script: &str) -> Result<PathBuf, String> {
    let relative = Path::new(script);
    let inside = relative
        .components()
        .all(|part| matches!(part, Component::Normal(_)));
    if !inside || !is_script(relative) {
        return Err(format!("{script} isn't a script in the open folder."));
    }
    Ok(root.join(relative))
}

fn is_script(path: &Path) -> bool {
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
        write(root.path(), "one/a.txt", text).unwrap();
        assert_eq!(
            fs::read(root.path().join("one/a.txt")).unwrap(),
            text.as_bytes()
        );
        assert_eq!(read(root.path(), "one/a.txt").unwrap(), text);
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
            assert!(write(&inner, script, "x").is_err(), "{script}");
        }
        assert_eq!(fs::read_to_string(absolute).unwrap(), "# Start\n");
    }
}
