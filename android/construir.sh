#!/bin/bash
# Crea mi-tienda.apk. Necesita (Ubuntu): aapt apksigner zipalign dalvik-exchange android-sdk-platform-23 y un JDK.
# Uso: CLAVE_ARCHIVO=llave.jks CLAVE=... ./construir.sh salida.apk
# La llave NO va en el repositorio. Con otra llave, Android no deja actualizar la app ya instalada.
set -euo pipefail
cd "$(dirname "$0")"
SAL=$(realpath -m "${1:-mi-tienda.apk}"); LLAVE=$(realpath "$CLAVE_ARCHIVO"); JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; mkdir "$T/c"
javac -nowarn --release 8 -encoding UTF-8 -cp "$JAR" -d "$T/c" src/ec/mitienda/app/*.java
dalvik-exchange --dex --min-sdk-version=21 --output="$T/classes.dex" "$T/c"
aapt package -f -M AndroidManifest.xml -S res -I "$JAR" --min-sdk-version 21 --target-sdk-version 34 --version-code "${VC:-1}" --version-name "${VN:-1.0}" -F "$T/a.apk"
(cd "$T" && aapt add a.apk classes.dex >/dev/null)
zipalign -f 4 "$T/a.apk" "$T/b.apk"
apksigner sign --ks "$LLAVE" --ks-pass env:CLAVE --min-sdk-version 21 --out "$SAL" "$T/b.apk"
apksigner verify -v --min-sdk-version 21 "$SAL" | head -5
