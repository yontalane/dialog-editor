mod menu;
mod scripts;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{AppHandle, State};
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

#[derive(serde::Serialize)]
struct Folder {
    name: String,
    scripts: Vec<String>,
}

/// Asks for a folder and opens it. `None` if the user cancels.
#[tauri::command]
async fn open_folder(
    app: AppHandle,
    open: State<'_, OpenFolder>,
) -> Result<Option<Folder>, String> {
    let Some(picked) = app.dialog().file().blocking_pick_folder() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let name = path
        .file_name()
        .unwrap_or(path.as_os_str())
        .to_string_lossy()
        .into_owned();
    let scripts = scripts::list(&path).map_err(|e| format!("Couldn't open {name}: {e}"))?;
    *open.0.lock().unwrap() = Some(path);
    Ok(Some(Folder { name, scripts }))
}

#[tauri::command(async)]
fn read_script(open: State<'_, OpenFolder>, script: &str) -> Result<String, String> {
    scripts::read(&open.get()?, script)
}

#[tauri::command(async)]
fn write_script(open: State<'_, OpenFolder>, script: &str, text: &str) -> Result<(), String> {
    scripts::write(&open.get()?, script, text)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(OpenFolder::default())
        .menu(menu::build)
        .on_menu_event(menu::chosen)
        .invoke_handler(tauri::generate_handler![
            open_folder,
            read_script,
            write_script
        ])
        .run(tauri::generate_context!())
        .expect("Dialog Writer couldn't start");
}
