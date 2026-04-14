// ============================================
// TAURI LIB - PalomaGest Desktop
// Punto de entrada de la aplicación Tauri.
// Configura plugins y comandos nativos de Rust.
//
// La app carga la interfaz desde la URL remota
// de Vercel (producción) o localhost (desarrollo).
// ============================================

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_shell::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      // Log informativo al iniciar
      log::info!("PalomaGest Desktop iniciado correctamente");

      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("Error al iniciar PalomaGest Desktop");
}
