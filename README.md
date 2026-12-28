# Mi tienda

App de ventas e inventario con escáner de código de barras. Se instala desde el navegador en teléfono y laptop y funciona sin internet.

- Sin paso de compilación: se publica la carpeta tal cual (GitHub Pages).
- Los datos se guardan en el equipo (IndexedDB) y se sincronizan con Firestore si se configura `config.js`. En este repositorio no hay datos del negocio.
- `firestore.rules` son las reglas que deben estar puestas en Firebase.
- Al cambiar cualquier archivo, sube `VERSION` en `sw.js` para que los equipos instalados se actualicen.

## APK de Android

`mi-tienda.apk` abre esta misma página a pantalla completa, así que los cambios de la app llegan solos. El código está en `android/` y se arma con `android/construir.sh`. Solo hace falta un APK nuevo si cambia algo de `android/`: sube `VC` (número de versión) y firma con la misma llave, que no está en el repositorio.
