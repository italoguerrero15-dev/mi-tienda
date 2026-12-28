# Mi tienda

App de ventas e inventario con escáner de código de barras. Se instala desde el navegador en teléfono y laptop y funciona sin internet.

- Sin paso de compilación: se publica la carpeta tal cual (GitHub Pages).
- Los datos se guardan en el equipo (IndexedDB) y se sincronizan con Firestore si se configura `config.js`. En este repositorio no hay datos del negocio.
- `firestore.rules` son las reglas que deben estar puestas en Firebase.
- Al cambiar cualquier archivo, sube `VERSION` en `sw.js` para que los equipos instalados se actualicen.
