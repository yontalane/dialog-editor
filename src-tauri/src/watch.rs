//! Notices when something else, such as Unity, git or another editor, changes
//! the scripts in the open folder, or its `dialog_data.json`.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::thread;
use std::time::Duration;

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};

use crate::{data, scripts};

/// How long the folder has to be still before a change is reported, so that
/// switching a git branch is reported once.
const QUIET: Duration = Duration::from_millis(200);

/// Calls `changed` after scripts or `dialog_data.json` may have been added, changed, moved or
/// deleted, until the watcher is dropped. The app's own saves count too.
pub fn start(
    root: &Path,
    changed: impl Fn() + Send + 'static,
) -> notify::Result<RecommendedWatcher> {
    // Events carry real paths, so the root has to be one to compare them with.
    let root = root.canonicalize()?;
    let (sender, receiver) = mpsc::channel();
    let mut watcher = notify::recommended_watcher(report(root.clone(), sender))?;
    let searched = if scripts::is_project(&root) {
        root.join("Assets")
    } else {
        root
    };
    watcher.watch(&searched, RecursiveMode::Recursive)?;
    thread::spawn(move || {
        while receiver.recv().is_ok() {
            while receiver.recv_timeout(QUIET).is_ok() {}
            changed();
        }
    });
    Ok(watcher)
}

fn report(root: PathBuf, sender: Sender<()>) -> impl Fn(notify::Result<Event>) + Send + 'static {
    move |event| {
        // An error can mean that events were missed, so it counts as a change.
        if event.map_or(true, |event| matters(&root, &event)) {
            let _ = sender.send(());
        }
    }
}

/// Whether an event could be about a script or `dialog_data.json`. A moved or deleted folder is
/// reported without the scripts in it, and can't be told from a deleted file.
fn matters(root: &Path, event: &Event) -> bool {
    if matches!(event.kind, EventKind::Access(_)) {
        return false;
    }
    event.need_rescan()
        || event.paths.iter().any(|path| {
            let inside = path.strip_prefix(root).unwrap_or(path);
            !scripts::is_skipped(inside)
                && (scripts::is_text(path) || path.ends_with(data::NAME) || !path.is_file())
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::Receiver;

    const SOON: Duration = Duration::from_secs(10);
    const A_WHILE: Duration = Duration::from_secs(1);

    fn watched(root: &Path) -> (RecommendedWatcher, Receiver<()>) {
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
    fn what_is_not_a_script_goes_unreported() {
        let root = tempfile::tempdir().unwrap();
        for folder in ["Assets/Samples~", "Assets/.hidden", "Library"] {
            fs::create_dir_all(root.path().join(folder)).unwrap();
        }
        let (_watcher, changes) = watched(root.path());
        for file in [
            "Assets/a.png",
            "Assets/a.txt.meta",
            "Assets/Samples~/a.txt",
            "Assets/.hidden/a.txt",
            "Library/a.txt",
        ] {
            fs::write(root.path().join(file), "# A").unwrap();
        }
        assert!(changes.recv_timeout(A_WHILE).is_err());
    }
}
