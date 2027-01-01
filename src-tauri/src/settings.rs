//! What's kept for each user, in the app's own settings folder and never in a
//! project: the recently opened folders, and the View menu's choices.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

const RECENTS: usize = 10;

#[derive(Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// Folders the user has opened, latest first.
    pub recents: Vec<PathBuf>,
    /// Whether the `//@` lines are shown.
    pub show_metadata: bool,
}

/// The settings, and the file they're kept in.
pub struct Store {
    file: PathBuf,
    pub settings: Settings,
}

impl Store {
    /// A missing or damaged file gives the defaults.
    pub fn load(file: PathBuf) -> Self {
        let settings = fs::read(&file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self { file, settings }
    }

    /// Puts a folder at the top of the recent ones.
    pub fn remember(&mut self, folder: &Path) {
        self.forget(folder);
        self.settings.recents.insert(0, folder.to_owned());
        self.settings.recents.truncate(RECENTS);
    }

    pub fn forget(&mut self, folder: &Path) {
        self.settings.recents.retain(|recent| recent != folder);
    }

    /// Writes the file. A failure only loses what would be remembered, so it's
    /// logged and nothing is interrupted.
    pub fn save(&self) {
        if let Err(error) = self.write() {
            eprintln!("Couldn't save {}: {error}", self.file.display());
        }
    }

    fn write(&self) -> std::io::Result<()> {
        if let Some(folder) = self.file.parent() {
            fs::create_dir_all(folder)?;
        }
        // Written beside it and moved into place, so a crash can't leave half a file.
        let temporary = self.file.with_extension("tmp");
        fs::write(&temporary, serde_json::to_vec_pretty(&self.settings)?)?;
        fs::rename(temporary, &self.file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_survive_being_saved() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("new/settings.json");
        let mut store = Store::load(file.clone());
        assert!(store.settings.recents.is_empty());
        store.remember(Path::new("/one"));
        store.settings.show_metadata = true;
        store.save();
        let loaded = Store::load(file).settings;
        assert_eq!(loaded.recents, [PathBuf::from("/one")]);
        assert!(loaded.show_metadata);
    }

    #[test]
    fn recents_are_latest_first_without_repeats_and_limited() {
        let mut store = Store::load(PathBuf::from("/nowhere/settings.json"));
        for n in 0..12 {
            store.remember(Path::new(&format!("/{n}")));
        }
        store.remember(Path::new("/5"));
        assert_eq!(store.settings.recents.len(), RECENTS);
        assert_eq!(
            store.settings.recents[..3],
            ["/5", "/11", "/10"].map(PathBuf::from)
        );
        store.forget(Path::new("/11"));
        assert_eq!(
            store.settings.recents[..2],
            ["/5", "/10"].map(PathBuf::from)
        );
    }

    #[test]
    fn a_damaged_file_gives_the_defaults() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("settings.json");
        fs::write(&file, "{ not json").unwrap();
        assert!(Store::load(file).settings.recents.is_empty());
    }
}
