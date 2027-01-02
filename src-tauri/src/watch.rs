//! Notices when something else, such as Unity, git or another editor, changes
//! the scripts, pictures and sounds in the open folder, its `dialog_data.json`,
//! or its packages.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::thread;
use std::time::Duration;

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};

use crate::{assets, data, packages, scripts};

/// Files that say which packages a project uses, or what they declare.
const PACKAGE_FILES: [&str; 4] = [
    data::NAME,
    "package.json",
    "manifest.json",
    "packages-lock.json",
];

/// How long the folder has to be still before a change is reported, so that
/// switching a git branch is reported once.
const QUIET: Duration = Duration::from_millis(200);

/// A watch on the open folder, which ends when it's dropped.
pub struct Watch {
    watcher: RecommendedWatcher,
    root: PathBuf,
    folders: Vec<PathBuf>,
}

impl Watch {
    /// Adds the folders of a project's packages that aren't watched yet. A
    /// local package can be anywhere. Does nothing if `root` isn't the folder
    /// this watches.
    pub fn packages<'a>(&mut self, root: &Path, found: impl Iterator<Item = &'a Path>) {
        if root.canonicalize().ok().as_ref() != Some(&self.root) {
            return;
        }
        // The cache may not have been there when the folder was opened.
        self.add(&self.root.join(packages::CACHE));
        for folder in found {
            self.add(folder);
        }
    }

    fn add(&mut self, folder: &Path) {
        let Ok(folder) = folder.canonicalize() else {
            return;
        };
        if self
            .folders
            .iter()
            .any(|watched| folder.starts_with(watched))
        {
            return;
        }
        // One that can't be watched is still read with the next change.
        if self
            .watcher
            .watch(&folder, RecursiveMode::Recursive)
            .is_ok()
        {
            self.folders.push(folder);
        }
    }
}

/// Calls `changed` after scripts, assets, `dialog_data.json` or a project's packages
/// may have been added, changed, moved or deleted, until the watch is dropped. The
/// app's own saves count too.
pub fn start(root: &Path, changed: impl Fn() + Send + 'static) -> notify::Result<Watch> {
    // Events carry real paths, so the root has to be one to compare them with.
    let root = root.canonicalize()?;
    let (sender, receiver) = mpsc::channel();
    let mut watcher = notify::recommended_watcher(report(root.clone(), sender))?;
    let project = scripts::is_project(&root);
    let searched = if project {
        root.join("Assets")
    } else {
        root.clone()
    };
    watcher.watch(&searched, RecursiveMode::Recursive)?;
    let mut watch = Watch {
        watcher,
        root,
        folders: vec![searched],
    };
    if project {
        watch.add(&watch.root.join("Packages"));
        watch.add(&watch.root.join(packages::CACHE));
    }
    thread::spawn(move || {
        while receiver.recv().is_ok() {
            while receiver.recv_timeout(QUIET).is_ok() {}
            changed();
        }
    });
    Ok(watch)
}

fn report(root: PathBuf, sender: Sender<()>) -> impl Fn(notify::Result<Event>) + Send + 'static {
    let project = scripts::is_project(&root);
    move |event| {
        // An error can mean that events were missed, so it counts as a change.
        if event.map_or(true, |event| matters(&root, project, &event)) {
            let _ = sender.send(());
        }
    }
}

/// Whether an event could be about a script, a picture, a sound,
/// `dialog_data.json` or a package. A moved or deleted folder is reported
/// without what's in it, and can't be told from a deleted file.
fn matters(root: &Path, project: bool, event: &Event) -> bool {
    if matches!(event.kind, EventKind::Access(_)) {
        return false;
    }
    event.need_rescan()
        || event.paths.iter().any(|path| {
            let inside = path.strip_prefix(root).ok();
            // In a project, everything watched outside `Assets/` is packages.
            let wanted = if project && !inside.is_some_and(|inside| inside.starts_with("Assets")) {
                path.file_name()
                    .is_some_and(|name| PACKAGE_FILES.iter().any(|file| name == *file))
            } else {
                scripts::is_text(path) || path.ends_with(data::NAME) || is_asset(path)
            };
            // Above the folder, a name can't make what's in it ignored.
            let named = inside.or_else(|| path.file_name().map(Path::new));
            !named.is_some_and(scripts::is_skipped) && (wanted || !path.is_file())
        })
}

/// Whether it's a picture, a sound, or a picture's `.meta`, which has its slices.
fn is_asset(path: &Path) -> bool {
    let is_meta = path
        .extension()
        .is_some_and(|extension| extension == "meta");
    assets::is_sound(path)
        || assets::is_image(path)
        || (is_meta && assets::is_image(&path.with_extension("")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::Receiver;

    const SOON: Duration = Duration::from_secs(10);
    const A_WHILE: Duration = Duration::from_secs(1);

    fn watched(root: &Path) -> (Watch, Receiver<()>) {
        let (sender, receiver) = mpsc::channel();
        let watcher = start(root, move || {
            let _ = sender.send(());
        })
        .unwrap();
        // The system may still report what the test did just before.
        while receiver.recv_timeout(A_WHILE).is_ok() {}
        (watcher, receiver)
    }

    #[test]
    fn reports_changed_new_moved_and_deleted_scripts() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("one/a.txt");
        fs::create_dir(root.path().join("one")).unwrap();
        fs::write(&file, "# A").unwrap();
        let (_watcher, changes) = watched(root.path());
        let settle = || while changes.recv_timeout(A_WHILE).is_ok() {};

        fs::write(&file, "# B").unwrap();
        changes.recv_timeout(SOON).expect("changed");
        settle();
        fs::write(root.path().join("b.txt"), "# B").unwrap();
        changes.recv_timeout(SOON).expect("new");
        settle();
        fs::rename(root.path().join("one"), root.path().join("two")).unwrap();
        changes.recv_timeout(SOON).expect("moved with its folder");
        settle();
        fs::remove_file(root.path().join("b.txt")).unwrap();
        changes.recv_timeout(SOON).expect("deleted");
    }

    #[test]
    fn many_changes_at_once_are_reported_together() {
        let root = tempfile::tempdir().unwrap();
        let (_watcher, changes) = watched(root.path());
        for n in 0..50 {
            fs::write(root.path().join(format!("{n}.txt")), "# A").unwrap();
        }
        changes.recv_timeout(SOON).unwrap();
        let mut more = 0;
        while changes.recv_timeout(A_WHILE).is_ok() {
            more += 1;
        }
        assert!(more < 5, "{more} more reports");
    }

    #[test]
    fn reports_the_project_data() {
        let root = tempfile::tempdir().unwrap();
        let (_watcher, changes) = watched(root.path());
        fs::write(root.path().join("dialog_data.json"), "{}").unwrap();
        changes.recv_timeout(SOON).expect("new project data");
    }

    #[test]
    fn reports_package_changes_wherever_the_package_is() {
        let outer = tempfile::tempdir().unwrap();
        let root = outer.path().join("game");
        let local = outer.path().join("shared");
        for folder in [
            root.join("Assets"),
            root.join("Packages/p"),
            root.join("Library/PackageCache/q@1"),
            local.clone(),
        ] {
            fs::create_dir_all(folder).unwrap();
        }
        let (mut watch, changes) = watched(&root);
        watch.packages(&root, [local.as_path()].into_iter());
        let settle = || while changes.recv_timeout(A_WHILE).is_ok() {};
        settle();

        for file in [
            root.join("Packages/manifest.json"),
            root.join("Packages/p/dialog_data.json"),
            root.join("Library/PackageCache/q@1/dialog_data.json"),
            local.join("dialog_data.json"),
        ] {
            fs::write(&file, "{}").unwrap();
            changes
                .recv_timeout(SOON)
                .unwrap_or_else(|_| panic!("{}", file.display()));
            settle();
        }
        for file in [root.join("Packages/p/notes.txt"), local.join("code.cs")] {
            fs::write(file, "x").unwrap();
        }
        assert!(changes.recv_timeout(A_WHILE).is_err());
    }

    #[test]
    fn reports_pictures_their_metas_and_sounds() {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir(root.path().join("Assets")).unwrap();
        let (_watcher, changes) = watched(root.path());
        for file in ["Assets/a.png", "Assets/a.png.meta", "Assets/b.ogg"] {
            fs::write(root.path().join(file), "x").unwrap();
            changes
                .recv_timeout(SOON)
                .unwrap_or_else(|_| panic!("{file}"));
            while changes.recv_timeout(A_WHILE).is_ok() {}
        }
    }

    #[test]
    fn what_is_not_used_goes_unreported() {
        let root = tempfile::tempdir().unwrap();
        for folder in ["Assets/Samples~", "Assets/.hidden", "Library"] {
            fs::create_dir_all(root.path().join(folder)).unwrap();
        }
        let (_watcher, changes) = watched(root.path());
        for file in [
            "Assets/a.cs",
            "Assets/a.txt.meta",
            "Assets/b.ogg.meta",
            "Assets/Samples~/a.txt",
            "Assets/.hidden/a.txt",
            "Library/a.txt",
        ] {
            fs::write(root.path().join(file), "# A").unwrap();
        }
        assert!(changes.recv_timeout(A_WHILE).is_err());
    }
}
