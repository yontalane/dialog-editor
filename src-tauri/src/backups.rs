//! Copies of scripts as they were before each save, in the app's own data
//! folder: anything put beside a script would be imported by Unity.

use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

/// How many copies of each script are kept.
const KEPT: usize = 50;

/// Copies a file as it is on disk. One that doesn't exist has nothing to lose.
pub fn keep(backups: &Path, file: &Path) -> io::Result<()> {
    let time = chrono::Local::now().format("%Y-%m-%d %H.%M.%S");
    keep_as(backups, file, &format!("{time}.txt"))
}

fn keep_as(backups: &Path, file: &Path, name: &str) -> io::Result<()> {
    let bytes = match fs::read(file) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        read => read?,
    };
    let folder = folder_for(backups, file);
    fs::create_dir_all(&folder)?;
    let copy = folder.join(name);
    // Two saves in one second: the older text is the one worth having.
    if copy.exists() {
        return Ok(());
    }
    fs::write(copy, bytes)?;
    // The new copy is safe by now, so failing to tidy up mustn't stop the save.
    let _ = remove_oldest(&folder);
    Ok(())
}

/// Each script has a folder, at the script's own full path within the backups,
/// so it can be found by hand and no two scripts share one.
fn folder_for(backups: &Path, file: &Path) -> PathBuf {
    let mut folder = backups.to_owned();
    for part in file.components() {
        match part {
            Component::Normal(name) => folder.push(name),
            // A Windows drive or server, less what a folder's name can't have.
            Component::Prefix(prefix) => folder.push(
                prefix
                    .as_os_str()
                    .to_string_lossy()
                    .replace([':', '\\', '/', '?'], ""),
            ),
            _ => {}
        }
    }
    folder
}

/// The names are dates, so the oldest sort first.
fn remove_oldest(folder: &Path) -> io::Result<()> {
    let mut copies = Vec::new();
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        if entry.file_type()?.is_file() {
            copies.push(entry.path());
        }
    }
    copies.sort();
    for copy in copies.iter().rev().skip(KEPT) {
        fs::remove_file(copy)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(folder: &Path) -> Vec<String> {
        let mut names: Vec<_> = fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn copies_the_file_byte_for_byte_under_its_own_path() {
        let root = tempfile::tempdir().unwrap();
        let backups = root.path().join("backups");
        let file = root.path().join("town/a.txt");
        fs::create_dir(root.path().join("town")).unwrap();
        fs::write(&file, b"caf\xe9\r\n").unwrap();
        keep(&backups, &file).unwrap();
        let folder = folder_for(&backups, &file);
        assert!(folder.starts_with(&backups) && folder.ends_with("town/a.txt"));
        let copies = names(&folder);
        assert_eq!(copies.len(), 1);
        assert_eq!(fs::read(folder.join(&copies[0])).unwrap(), b"caf\xe9\r\n");
    }

    #[test]
    fn a_missing_file_needs_no_backup() {
        let root = tempfile::tempdir().unwrap();
        let backups = root.path().join("backups");
        keep(&backups, &root.path().join("gone.txt")).unwrap();
        assert!(!backups.exists());
    }

    #[test]
    fn the_first_copy_in_a_second_stays() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("a.txt");
        for text in ["one", "two"] {
            fs::write(&file, text).unwrap();
            keep_as(root.path(), &file, "now.txt").unwrap();
        }
        let copy = folder_for(root.path(), &file).join("now.txt");
        assert_eq!(fs::read_to_string(copy).unwrap(), "one");
    }

    #[test]
    fn only_the_newest_copies_are_kept() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("a.txt");
        fs::write(&file, "text").unwrap();
        for n in 0..KEPT + 3 {
            keep_as(root.path(), &file, &format!("{n:03}.txt")).unwrap();
        }
        let copies = names(&folder_for(root.path(), &file));
        assert_eq!(copies.len(), KEPT);
        assert_eq!(copies[0], "003.txt");
    }
}
