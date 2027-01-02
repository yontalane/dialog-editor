//! The `dialog_data.json` files that a Unity project's packages ship. Nothing
//! here writes to a package, and the only file read from one, apart from its
//! `package.json`, is its `dialog_data.json`.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde_json::{Map, Value};

use crate::{data, scripts};

/// Where Unity unpacks the packages it installs, relative to the project.
pub const CACHE: &str = "Library/PackageCache";

#[derive(Debug, serde::Serialize)]
pub struct PackageFile {
    /// The package's name, such as `com.example.party`.
    pub package: String,
    /// Relative to the package, with `/` between the parts.
    pub path: String,
    pub text: String,
}

/// A package the project uses, and the folder it's in.
pub struct Package {
    name: String,
    pub folder: PathBuf,
}

/// The packages the project uses, in the manifest's order, and then by name
/// those it doesn't list: dependencies of others, and embedded ones.
pub fn find(project: &Path) -> Vec<Package> {
    if !scripts::is_project(project) {
        return Vec::new();
    }
    let manifest = dependencies(&project.join("Packages/manifest.json"));
    let lock = dependencies(&project.join("Packages/packages-lock.json"));
    let embedded = embedded(project);

    let mut names: Vec<&str> = manifest.keys().map(String::as_str).collect();
    let others: BTreeSet<&str> = lock
        .keys()
        .map(String::as_str)
        .chain(embedded.iter().map(|package| package.name.as_str()))
        .filter(|name| !manifest.contains_key(*name))
        .collect();
    names.extend(others);

    let cached = cached(project);
    names
        .into_iter()
        .filter_map(|name| {
            // A folder in `Packages/` stands in for whatever the manifest asks for.
            let folder = match embedded.iter().find(|package| package.name == name) {
                Some(package) => package.folder.clone(),
                None => {
                    let wanted = manifest.get(name).unwrap_or_else(|| &lock[name]["version"]);
                    local(project, wanted.as_str()).or_else(|| installed(&cached, name))?
                }
            };
            Some(Package {
                name: name.to_string(),
                folder,
            })
        })
        .collect()
}

/// Each package's `dialog_data.json`, if it has one: of several, the one
/// nearest the package's root.
pub fn read(packages: &[Package]) -> Vec<PackageFile> {
    packages
        .iter()
        .filter_map(|package| {
            let path = data::nearest(&package.folder, "")?;
            let file = package.folder.join(&path);
            // A link could lead anywhere.
            if !fs::symlink_metadata(&file).is_ok_and(|kind| kind.is_file()) {
                return None;
            }
            let bytes = fs::read(file).ok()?;
            Some(PackageFile {
                package: package.name.clone(),
                path,
                text: String::from_utf8_lossy(&bytes).into_owned(),
            })
        })
        .collect()
}

fn json(file: &Path) -> Value {
    // Not a pipe or a device, which could block the read.
    if !file.is_file() {
        return Value::Null;
    }
    fs::read_to_string(file)
        .ok()
        .and_then(|text| serde_json::from_str(text.trim_start_matches('\u{feff}')).ok())
        .unwrap_or_default()
}

fn dependencies(file: &Path) -> Map<String, Value> {
    match json(file).get_mut("dependencies").map(Value::take) {
        Some(Value::Object(dependencies)) => dependencies,
        _ => Map::new(),
    }
}

/// The folders in `Packages/` that are packages themselves.
fn embedded(project: &Path) -> Vec<Package> {
    let Ok(entries) = fs::read_dir(project.join("Packages")) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|entry| !scripts::is_skipped(Path::new(&entry.file_name())))
        .filter_map(|entry| {
            let folder = entry.path();
            let name = json(&folder.join("package.json"))["name"]
                .as_str()?
                .to_string();
            Some(Package { name, folder })
        })
        .collect()
}

/// The folder a `file:` dependency points to, if it's a package's. Its path is
/// relative to `Packages/`. A tarball isn't one: Unity unpacks those.
fn local(project: &Path, wanted: Option<&str>) -> Option<PathBuf> {
    let folder = project
        .join("Packages")
        .join(wanted?.strip_prefix("file:")?);
    folder.join("package.json").is_file().then_some(folder)
}

/// What's in the package cache, newest last.
fn cached(project: &Path) -> Vec<(String, PathBuf)> {
    let Ok(entries) = fs::read_dir(project.join(CACHE)) else {
        return Vec::new();
    };
    let mut folders: Vec<(SystemTime, String, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let modified = entry.metadata().and_then(|about| about.modified());
            Some((
                modified.unwrap_or(SystemTime::UNIX_EPOCH),
                entry.file_name().into_string().ok()?,
                entry.path(),
            ))
        })
        .collect();
    folders.sort();
    folders
        .into_iter()
        .map(|(_, name, path)| (name, path))
        .collect()
}

/// A package's folder in the cache, which is named `name@version` or
/// `name@hash`. Of several, the newest.
fn installed(cached: &[(String, PathBuf)], name: &str) -> Option<PathBuf> {
    cached
        .iter()
        .rfind(|(folder, _)| {
            folder
                .strip_prefix(name)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('@'))
        })
        .map(|(_, path)| path.clone())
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

    fn found(project: &Path) -> Vec<(String, String, String)> {
        read(&find(project))
            .into_iter()
            .map(|file| (file.package, file.path, file.text))
            .collect()
    }

    fn file(package: &str, path: &str, text: &str) -> (String, String, String) {
        (package.into(), path.into(), text.into())
    }

    #[test]
    fn reads_embedded_installed_and_local_packages_in_the_manifests_order() {
        let root = folder(&[
            (
                "game/Packages/manifest.json",
                "\u{feff}{\"dependencies\":{
                    \"com.z.installed\":\"1.0.0\",
                    \"com.a.local\":\"file:../../shared\",
                    \"com.b.tarball\":\"file:../b.tgz\"}}",
            ),
            (
                "game/Packages/packages-lock.json",
                r#"{"dependencies":{
                    "com.c.needed":{"version":"2.0.0","source":"registry"},
                    "com.d.embedded":{"version":"file:Renamed","source":"embedded"},
                    "com.z.installed":{"version":"1.0.0","source":"registry"}}}"#,
            ),
            (
                "game/Packages/Renamed/package.json",
                r#"{"name":"com.d.embedded"}"#,
            ),
            ("game/Packages/Renamed/Runtime/dialog_data.json", "d"),
            (
                "game/Packages/Unlisted/package.json",
                r#"{"name":"com.e.unlisted"}"#,
            ),
            ("game/Packages/Unlisted/dialog_data.json", "e"),
            (
                "game/Library/PackageCache/com.z.installed@abc/dialog_data.json",
                "z",
            ),
            (
                "game/Library/PackageCache/com.z.installed.more@abc/dialog_data.json",
                "no",
            ),
            (
                "game/Library/PackageCache/com.b.tarball@abc/dialog_data.json",
                "b",
            ),
            (
                "game/Library/PackageCache/com.c.needed@2.0.0/dialog_data.json",
                "c",
            ),
            (
                "game/Library/PackageCache/com.f.removed@abc/dialog_data.json",
                "no",
            ),
            ("game/Assets/a.txt", "# A"),
            ("shared/package.json", r#"{"name":"com.a.local"}"#),
            ("shared/dialog_data.json", "a"),
        ]);
        assert_eq!(
            found(&root.path().join("game")),
            [
                file("com.z.installed", "dialog_data.json", "z"),
                file("com.a.local", "dialog_data.json", "a"),
                file("com.b.tarball", "dialog_data.json", "b"),
                file("com.c.needed", "dialog_data.json", "c"),
                file("com.d.embedded", "Runtime/dialog_data.json", "d"),
                file("com.e.unlisted", "dialog_data.json", "e"),
            ]
        );
    }

    #[test]
    fn takes_the_file_nearest_the_packages_root_and_skips_what_unity_ignores() {
        let root = folder(&[
            ("Assets/a.txt", "# A"),
            ("Packages/p/package.json", r#"{"name":"p"}"#),
            ("Packages/p/Samples~/dialog_data.json", "no"),
            ("Packages/p/b/deeper/dialog_data.json", "no"),
            ("Packages/p/c/dialog_data.json", "c"),
        ]);
        assert_eq!(found(root.path()), [file("p", "c/dialog_data.json", "c")]);
    }

    #[test]
    fn a_folder_that_is_not_a_package_is_not_read() {
        let root = folder(&[
            ("game/Assets/a.txt", "# A"),
            (
                "game/Packages/manifest.json",
                r#"{"dependencies":{"p":"file:../../other"}}"#,
            ),
            ("game/Packages/loose/dialog_data.json", "no"),
            ("other/dialog_data.json", "no"),
        ]);
        assert_eq!(found(&root.path().join("game")), []);
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_file_is_not_read() {
        let root = folder(&[
            ("Assets/a.txt", "# A"),
            ("Packages/p/package.json", r#"{"name":"p"}"#),
            ("secret.txt", "no"),
        ]);
        std::os::unix::fs::symlink(
            root.path().join("secret.txt"),
            root.path().join("Packages/p/dialog_data.json"),
        )
        .unwrap();
        assert_eq!(found(root.path()), []);
    }

    #[test]
    fn a_folder_of_scripts_has_no_packages() {
        let root = folder(&[
            ("Packages/p/package.json", r#"{"name":"p"}"#),
            ("Packages/p/dialog_data.json", "no"),
        ]);
        assert_eq!(found(root.path()), []);
    }
}
