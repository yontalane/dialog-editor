//! The menu bar. Items the interface acts on are sent to it as `menu` events.

use tauri::menu::{
    AboutMetadata, CheckMenuItem, Menu, MenuBuilder, MenuEvent, MenuItem, SubmenuBuilder,
};
use tauri::{AppHandle, Emitter, Manager, Runtime};

pub fn build<R: Runtime>(app: &AppHandle<R>, show_metadata: bool) -> tauri::Result<Menu<R>> {
    let item =
        |id: &str, text: &str, keys: Option<&str>| MenuItem::with_id(app, id, text, true, keys);
    // CodeMirror handles these keys itself. On a Mac the menu only gets a key
    // the page didn't use; elsewhere it could run the command a second time.
    let edit_keys = |keys| cfg!(target_os = "macos").then_some(keys);

    let about = AboutMetadata::default();
    // Not the system's own Quit item: on a Mac that ends the app without
    // asking the window, so unsaved changes would be lost.
    let quit = item(
        "quit",
        if cfg!(windows) {
            "Exit"
        } else {
            "Quit Dialog Writer"
        },
        Some("CmdOrCtrl+Q"),
    )?;

    let mut file = SubmenuBuilder::new(app, "File")
        .item(&item("open", "Open Project…", Some("CmdOrCtrl+O"))?)
        .item(&item("close-project", "Close Project", None)?)
        .item(&item("save", "Save", Some("CmdOrCtrl+S"))?)
        .separator();
    file = if cfg!(target_os = "macos") {
        file.close_window()
    } else {
        file.item(&quit)
    };

    let edit = SubmenuBuilder::new(app, "Edit")
        .item(&item("undo", "Undo", edit_keys("CmdOrCtrl+Z"))?)
        .item(&item("redo", "Redo", edit_keys("CmdOrCtrl+Shift+Z"))?)
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&item("find", "Find…", edit_keys("CmdOrCtrl+F"))?);

    // It checks and unchecks itself, and the interface follows along.
    let metadata = CheckMenuItem::with_id(
        app,
        "metadata",
        "Show //@ Lines",
        true,
        show_metadata,
        None::<&str>,
    )?;
    let view = SubmenuBuilder::new(app, "View").item(&metadata);

    let mut menu = MenuBuilder::new(app);
    if cfg!(target_os = "macos") {
        let app_menu = SubmenuBuilder::new(app, "Dialog Writer")
            .about(Some(about))
            .separator()
            .services()
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            .item(&quit);
        menu = menu
            .item(&app_menu.build()?)
            .item(&file.build()?)
            .item(&edit.build()?)
            .item(&view.build()?);
        menu = menu.item(
            &SubmenuBuilder::new(app, "Window")
                .minimize()
                .maximize()
                .fullscreen()
                .build()?,
        );
    } else {
        menu = menu
            .item(&file.build()?)
            .item(&edit.build()?)
            .item(&view.build()?);
        menu = menu.item(
            &SubmenuBuilder::new(app, "Help")
                .about(Some(about))
                .build()?,
        );
    }
    menu.build()
}

pub fn chosen<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    match event.id().as_ref() {
        // Closing the last window quits, after the interface has had its say.
        "quit" => match app.get_webview_window("main") {
            Some(window) => drop(window.close()),
            None => app.exit(0),
        },
        id => {
            if id == "metadata" {
                let user = app.state::<crate::UserSettings>();
                let mut store = user.0.lock().unwrap();
                store.settings.show_metadata = !store.settings.show_metadata;
                store.save();
            }
            drop(app.emit("menu", id));
        }
    }
}
