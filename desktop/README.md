# Organiza para Mac (Tauri)

Una "cáscara" que abre la Organiza publicada (https://app-organiza-six.vercel.app). Todo lo de la web llega solo,
sin reinstalar. Aquí vive lo propio del Mac (ver `src-tauri/src/lib.rs`):

- Ícono en la barra de arriba: Abrir · Hoy · Horario · Daily · Calendario · Abrir al prender el Mac · Buscar actualizaciones · Salir.
- **⌥ + Espacio** muestra / esconde la ventana desde cualquier parte.
- Cerrar la ventana NO cierra la app: sigue de fondo para que avisos, alarmas y el focus que se abre solo funcionen aunque Chrome esté cerrado. Salir: menú del ícono o ⌘Q.
- Sin App Nap (macOS no la adormece de fondo).
- La web habla con la app por `lib/desktop.ts` (`notify`, `focus_mode`, `bring_to_front`).
- Se abre sola al prender el Mac (encendido la primera vez).
- Se actualiza sola desde `https://masterplanner-app.vercel.app/descargas/latest.json` (carpeta `public/descargas/`), firmado con la llave de `~/.config/master-wolf/organiza-updater.key` (Mac de Emanuel; NO va al repo). Descarga directa: `/descargas/MasterPlanner-mac.dmg`.

## Armar una versión nueva (Claude)
1. Subir `version` en `src-tauri/tauri.conf.json` y `src-tauri/Cargo.toml`.
2. `. "$HOME/.cargo/env"; cd desktop && npm install`
3. `TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.config/master-wolf/organiza-updater.key)" TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" npx tauri build`
4. Copiar a `public/descargas/` el `.dmg` (como `MasterPlanner-mac.dmg`), el `.app.tar.gz` (con la versión en el nombre; borrar el anterior) y actualizar `latest.json` con la versión, la dirección y el contenido del `.sig`. Commit y push.

Sin firma de Apple (decisión 12 nov): la primera vez se abre con clic derecho → Abrir.
