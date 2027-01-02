mod assets;
mod backups;
mod data;
mod menu;
mod packages;
#[cfg(target_os = "macos")]
mod quit;
mod scripts;
mod settings;
mod watch;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// The open folder. Only the folder picker sets it, so the interface can't
/// reach files the user didn't choose.
#[derive(Default)]
struct OpenFolder(Mutex<Option<PathBuf>>);

impl OpenFolder {
    fn get(&self) -> Result<PathBuf, String> {
        self.0
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No folder is open.".into())
    }
}

/// Watches the open folder for as long as it's here.
#[derive(Default)]
struct FolderWatcher(Mutex<Option<watch::Watch>>);

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Folder {
    name: String,
    is_project: bool,
    scripts: Vec<String>,
}

/// A recently opened folder, for the start screen.
#[derive(serde::Serialize)]
struct Recent {
    name: String,
    path: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Preferences {
    recents: Vec<Recent>,
    show_metadata: bool,
}

struct UserSettings(Mutex<settings::Store>);

fn name_of(folder: &Path) -> String {
    folder
        .file_name()
        .unwrap_or(folder.as_os_str())
        .to_string_lossy()
        .into_owned()
}

/// Makes a folder the open one and remembers it.
fn open_at(
    app: &AppHandle,
    path: PathBuf,
    open: &OpenFolder,
    user: &UserSettings,
) -> Result<Folder, String> {
    let name = name_of(&path);
    let failed = |e| format!("Couldn't open {name}: {e}");
    // Reading it first lets macOS ask its permission before the watching starts,
    // and watching before listing leaves no gap for a change to be missed in.
    fs::read_dir(&path).map_err(failed)?;
    let emitter = app.clone();
    // A folder that can't be watched still opens: saving checks the disk itself.
    let watcher = watch::start(&path, move || {
        let _ = emitter.emit("folder-changed", ());
    })
    .ok();
    let scripts = scripts::list(&path).map_err(failed)?;
    let is_project = scripts::is_project(&path);
    let mut store = user.0.lock().unwrap();
    store.remember(&path);
    store.save();
    *open.0.lock().unwrap() = Some(path);
    *app.state::<FolderWatcher>().0.lock().unwrap() = watcher;
    Ok(Folder {
        name,
        is_project,
        scripts,
    })
}

/// Asks for a folder and opens it. `None` if the user cancels.
#[tauri::command]
async fn open_folder(
    app: AppHandle,
    open: State<'_, OpenFolder>,
    user: State<'_, UserSettings>,
) -> Result<Option<Folder>, String> {
    let Some(picked) = app.dialog().file().blocking_pick_folder() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    open_at(&app, path, &open, &user).map(Some)
}

/// Opens one of the recent folders again. Only those: the interface can't name
/// any other. Off the main thread, since macOS may ask permission first.
#[tauri::command(async)]
fn open_recent(
    app: AppHandle,
    open: State<'_, OpenFolder>,
    user: State<'_, UserSettings>,
    path: &str,
) -> Result<Folder, String> {
    let recent = user
        .0
        .lock()
        .unwrap()
        .settings
        .recents
        .iter()
        .find(|recent| recent.to_string_lossy() == path)
        .cloned()
        .ok_or_else(|| format!("{path} isn't a recent folder."))?;
    open_at(&app, recent, &open, &user)
}

#[tauri::command]
fn forget_recent(user: State<'_, UserSettings>, path: &str) {
    let mut store = user.0.lock().unwrap();
    store.forget(Path::new(path));
    store.save();
}

#[tauri::command]
fn preferences(user: State<'_, UserSettings>) -> Preferences {
    let store = user.0.lock().unwrap();
    Preferences {
        recents: store
            .settings
            .recents
            .iter()
            .map(|folder| Recent {
                name: name_of(folder),
                path: folder.to_string_lossy().into_owned(),
            })
            .collect(),
        show_metadata: store.settings.show_metadata,
    }
}

/// The open folder's scripts as they are now.
#[tauri::command(async)]
fn list_scripts(open: State<'_, OpenFolder>) -> Result<Vec<String>, String> {
    let folder = open.get()?;
    scripts::list(&folder).map_err(|e| format!("Couldn't read {}: {e}", name_of(&folder)))
}

/// A script's text as it is now, or `None` if it was moved or deleted.
#[tauri::command(async)]
fn reread_script(open: State<'_, OpenFolder>, script: &str) -> Result<Option<String>, String> {
    scripts::read_if_present(&open.get()?, script)
}

#[tauri::command(async)]
fn read_script(open: State<'_, OpenFolder>, script: &str) -> Result<String, String> {
    scripts::read(&open.get()?, script)
}

/// Saves a script, unless it no longer holds what's `expected`: then it's left
/// alone and the result is false.
#[tauri::command(async)]
fn write_script(
    app: AppHandle,
    open: State<'_, OpenFolder>,
    script: &str,
    text: &str,
    expected: Option<&str>,
) -> Result<bool, String> {
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    scripts::write(&open.get()?, &data.join("backups"), script, text, expected)
}

/// The project's `dialog_data.json`, or `None` if it has none.
#[tauri::command(async)]
fn read_data(open: State<'_, OpenFolder>) -> Result<Option<data::DataFile>, String> {
    data::read(&open.get()?)
}

/// Saves `dialog_data.json`, unless it no longer holds what's `expected`
/// (`None` if there was none): then it's left alone and the result is false.
#[tauri::command(async)]
fn write_data(
    app: AppHandle,
    open: State<'_, OpenFolder>,
    text: &str,
    expected: Option<&str>,
) -> Result<bool, String> {
    let local = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    data::write(&open.get()?, &local.join("backups"), text, expected)
}

/// The `dialog_data.json` files the project's packages ship, in the manifest's
/// order. There's nothing to save them with.
#[tauri::command(async)]
fn read_package_data(
    open: State<'_, OpenFolder>,
    watcher: State<'_, FolderWatcher>,
) -> Result<Vec<packages::PackageFile>, String> {
    let folder = open.get()?;
    let found = packages::find(&folder);
    // Watching before reading leaves no gap for a change to be missed in.
    if let Some(watch) = watcher.0.lock().unwrap().as_mut() {
        watch.packages(
            &folder,
            found.iter().map(|package| package.folder.as_path()),
        );
    }
    Ok(packages::read(&found))
}

/// The open folder's pictures and sounds as they are now.
#[tauri::command(async)]
fn list_assets(open: State<'_, OpenFolder>) -> Result<assets::Files, String> {
    Ok(assets::list(&open.get()?))
}

/// How Unity imports each of these images, in the same order.
#[tauri::command(async)]
fn read_imports(
    open: State<'_, OpenFolder>,
    images: Vec<String>,
) -> Result<Vec<Option<assets::Import>>, String> {
    Ok(assets::imports(&open.get()?, &images))
}

/// A picture's or sound's contents, sent as bytes rather than JSON.
#[tauri::command(async)]
fn read_asset(open: State<'_, OpenFolder>, asset: &str) -> Result<tauri::ipc::Response, String> {
    assets::read(&open.get()?, asset).map(tauri::ipc::Response::new)
}

/// The user chose to keep the window open. On a Mac, the system may have been
/// waiting for it to close so the app could quit.
#[tauri::command]
fn stay_open() {
    #[cfg(target_os = "macos")]
    quit::answer(false);
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(OpenFolder::default())
        .manage(FolderWatcher::default())
        // Here rather than on the builder: the menu shows what the settings hold.
        .setup(|app| {
            let file = app.path().app_config_dir()?.join("settings.json");
            let store = settings::Store::load(file);
            app.set_menu(menu::build(app.handle(), store.settings.show_metadata)?)?;
            app.manage(UserSettings(Mutex::new(store)));
            #[cfg(target_os = "macos")]
            quit::watch(app.handle());
            Ok(())
        })
        .on_menu_event(menu::chosen)
        .on_window_event(|_window, _event| {
            #[cfg(target_os = "macos")]
            if matches!(_event, tauri::WindowEvent::Destroyed) {
                quit::answer(true);
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_folder,
            open_recent,
            forget_recent,
            preferences,
            list_scripts,
            read_script,
            reread_script,
            write_script,
            read_data,
            write_data,
            read_package_data,
            list_assets,
            read_imports,
            read_asset,
            stay_open
        ])
        .run(tauri::generate_context!())
        .expect("Dialog Writer couldn't start");
}
