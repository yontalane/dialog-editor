//! The project's `dialog_data.json`: finding it, reading it and saving it. The
//! page reads what's in it; here only the script folders it lists matter.

use std::fs;
use std::io;
use std::path::{Component, Path};

use crate::{backups, scripts};

pub const NAME: &str = "dialog_data.json";

#[derive(serde::Serialize)]
pub struct DataFile {
    /// Relative to the open folder, with `/` between the parts.
    pub path: String,
    pub text: String,
}

/// Where the file is: under a Unity project's `Assets/`, or anywhere in a
/// folder that isn't a project. Of several, the one nearest the top counts,
/// then the first by path.
pub fn find(root: &Path) -> Option<String> {
    nearest(
        root,
        if scripts::is_project(root) {
            "Assets/"
        } else {
            ""
        },
    )
}

/// The one nearest the top of the folder `prefix` names (`Assets/`, or nothing
/// for all of `root`), then the first by path.
pub fn nearest(root: &Path, prefix: &str) -> Option<String> {
    let mut level = vec![prefix.to_string()];
    while !level.is_empty() {
        let mut found = Vec::new();
        let mut below = Vec::new();
        for prefix in level {
            let Ok(entries) = fs::read_dir(root.join(&prefix)) else {
                continue;
            };
            for entry in entries.flatten() {
                let name = entry.file_name();
                let Some(name) = name.to_str() else { continue };
                if scripts::is_skipped(Path::new(name)) {
                    continue;
                }
                match entry.file_type() {
                    Ok(kind) if kind.is_dir() => below.push(format!("{prefix}{name}/")),
                    Ok(_) if name == NAME => found.push(format!("{prefix}{name}")),
                    _ => {}
                }
            }
        }
        if let Some(first) = found.into_iter().min() {
            return Some(first);
        }
        level = below;
    }
    None
}

/// The file, or `None` if the project has none.
pub fn read(root: &Path) -> Result<Option<DataFile>, String> {
    let Some(path) = find(root) else {
        return Ok(None);
    };
    let bytes = match fs::read(root.join(&path)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        read => read.map_err(|e| format!("Couldn't open {path}: {e}"))?,
    };
    let text = String::from_utf8(bytes)
        .map_err(|_| format!("Couldn't open {path}: it isn't UTF-8 text."))?;
    Ok(Some(DataFile { path, text }))
}

/// The folders its `scripts` section lists, relative to the open folder. Only
/// folders inside it count, and in a Unity project only those under `Assets/`,
/// which is what's watched. None if there's no file or it can't be read.
pub fn script_folders(root: &Path) -> Vec<String> {
    let Ok(Some(file)) = read(root) else {
        return Vec::new();
    };
    let Ok(json) =
        serde_json::from_str::<serde_json::Value>(file.text.trim_start_matches('\u{feff}'))
    else {
        return Vec::new();
    };
    let project = scripts::is_project(root);
    json["scripts"]["folders"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|folder| folder.as_str())
        .map(|folder| folder.replace('\\', "/").trim_end_matches('/').to_string())
        .filter(|folder| {
            let path = Path::new(folder);
            !folder.is_empty()
                && path
                    .components()
                    .all(|part| matches!(part, Component::Normal(_)))
                && !scripts::is_skipped(path)
                && (!project || path.starts_with("Assets"))
        })
        .collect()
}

/// Saves the file, after backing up what it replaces, where it is now or, for
/// a new one, at the top of `Assets/`.
///
/// `expected` is what it should still hold, or `None` if there should be no
/// file. Otherwise nothing is written and the result is false.
pub fn write(
    root: &Path,
    backups: &Path,
    text: &str,
    expected: Option<&str>,
) -> Result<bool, String> {
    let current = read(root)?;
    if current.as_ref().map(|file| file.text.as_str()) != expected {
        return Ok(false);
    }
    let path = match current {
        Some(file) => file.path,
        None if scripts::is_project(root) => format!("Assets/{NAME}"),
        None => NAME.to_string(),
    };
    let file = root.join(&path);
    backups::keep(backups, &file)
        .map_err(|e| format!("Couldn't save {path}, because backing it up failed: {e}"))?;
    fs::write(file, text).map_err(|e| format!("Couldn't save {path}: {e}"))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn the_one_nearest_the_top_counts() {
        let root = folder(&[
            ("Assets/b/dialog_data.json", "{}"),
            ("Assets/a/deeper/dialog_data.json", "{}"),
            ("Assets/c/dialog_data.json", "{}"),
            ("Assets/Samples~/dialog_data.json", "{}"),
            ("dialog_data.json", "{}"),
        ]);
        assert_eq!(find(root.path()).unwrap(), "Assets/b/dialog_data.json");
    }

    #[test]
    fn listed_script_folders_replace_the_search() {
        let listed = r#"{"scripts":{"folders":["Assets/one/","Assets/one/deeper","Assets/gone","../out","Other",7]}}"#;
        let root = folder(&[
            ("Assets/dialog_data.json", &format!("\u{feff}{listed}")),
            ("Assets/one/a.txt", "# A"),
            ("Assets/one/deeper/b.txt", "# B"),
            ("Assets/one/notes.txt", "no heading"),
            ("Assets/two/c.txt", "# C"),
            ("Other/d.txt", "# D"),
        ]);
        assert_eq!(
            scripts::list(root.path()).unwrap(),
            ["Assets/one/a.txt", "Assets/one/deeper/b.txt"]
        );
    }

    #[test]
    fn a_broken_file_or_an_empty_list_changes_nothing() {
        for data in ["{", r#"{"scripts":{"folders":[]}}"#] {
            let root = folder(&[("dialog_data.json", data), ("a.txt", "# A")]);
            assert_eq!(scripts::list(root.path()).unwrap(), ["a.txt"], "{data}");
        }
    }

    #[test]
    fn saving_needs_the_file_to_be_as_expected() {
        let root = folder(&[("Assets/a.txt", "# A")]);
        let backups = tempfile::tempdir().unwrap();
        let save = |text, expected| write(root.path(), backups.path(), text, expected).unwrap();
        assert!(!save("{}", Some("{}")));
        assert!(save("{}", None));
        assert_eq!(
            read(root.path()).unwrap().unwrap().path,
            "Assets/dialog_data.json"
        );
        assert!(!save("[]", None));
        assert!(!save("[]", Some("{ }")));
        assert!(save("[]", Some("{}")));
        assert_eq!(read(root.path()).unwrap().unwrap().text, "[]");
    }
}
