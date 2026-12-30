#!/bin/zsh
# Crea Cordada.app en tu Escritorio, con el icono de Cordada. Se puede repetir: rehace la app.
# Doble clic en la app: si Cordada no está en marcha, la arranca por detrás (con la actualización de siempre) y la abre
# en el navegador; si ya lo está, la pone al día (la reinicia si hay versión nueva) y la abre. Lo que escribe el
# servidor va a ~/Library/Logs/Cordada.log.
#
# Si tienes varias cuentas en gh y Cordada debe entrar con una que no es la activa:
#   CORDADA_CUENTA_GH=<tu usuario de GitHub> zsh "escritorio/Crear acceso directo (Mac).command"
set -e
AQUI="${0:A:h}"
REPO="${AQUI:h}"
APP="$HOME/Desktop/Cordada.app"
CUENTA="${CORDADA_CUENTA_GH:-}"

# Icono: el PNG de esta carpeta pasado a .icns con las herramientas del propio macOS.
TMP="$(mktemp -d)"
mkdir "$TMP/Cordada.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$AQUI/icono-1024.png" --out "$TMP/Cordada.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$AQUI/icono-1024.png" --out "$TMP/Cordada.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$TMP/Cordada.iconset" -o "$TMP/Cordada.icns"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
mv "$TMP/Cordada.icns" "$APP/Contents/Resources/Cordada.icns"
rm -rf "$TMP"

cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Cordada</string>
  <key>CFBundleDisplayName</key><string>Cordada</string>
  <key>CFBundleIdentifier</key><string>local.cordada</string>
  <key>CFBundleVersion</key><string>1.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>Cordada</string>
  <key>CFBundleIconFile</key><string>Cordada</string>
  <key>LSUIElement</key><true/>
</dict></plist>
PLIST

{
  print -r -- '#!/bin/zsh'
  print -r -- '# Abre Cordada. La crea «escritorio/Crear acceso directo (Mac).command» del repo cordada.'
  print -r -- "REPO=${(q)REPO}"
  print -r -- "CUENTA=${(q)CUENTA}"
  cat <<'SH'
LOG="$HOME/Library/Logs/Cordada.log"
aviso() { osascript -e "display notification \"$1\" with title \"Cordada\""; exit 1; }

# Las apps del Escritorio no heredan el PATH de la terminal: el de una shell de inicio, más las rutas habituales.
PATH="$HOME/.local/bin:$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
P="$(/bin/zsh -lc 'print -r -- "$PATH"' 2>/dev/null | tail -n 1)"
[ -n "$P" ] && PATH="$P:$PATH"
export PATH

[ -d "$REPO" ] || aviso "No encuentro la carpeta de Cordada: vuelve a crear el acceso directo."
PUERTO="$(sed -n 's/.*"puerto"[^0-9]*\([0-9][0-9]*\).*/\1/p' "$REPO/hub.config.json" | head -n 1)"
URL="http://localhost:${PUERTO:-4390}"
[ -n "$CUENTA" ] && export GH_TOKEN="$(gh auth token -u "$CUENTA" 2>/dev/null)"
cd "$REPO"

# Ya está en marcha: al-dia.js mira si se ha quedado atrás. Solo con un 10 la ha cerrado y hay que arrancar la nueva.
if curl -s -o /dev/null --max-time 2 "$URL/"; then
  print -r -- "--- $(date '+%F %T') (ya en marcha)" >> "$LOG"
  node scripts/al-dia.js >> "$LOG" 2>&1
  SALIDA=$?
  if [ $SALIDA -ne 10 ]; then
    open "$URL"
    [ $SALIDA -eq 11 ] && aviso "$(tail -n 1 "$LOG")"
    exit 0
  fi
fi

command -v node >/dev/null || aviso "Falta Node.js: instálalo desde nodejs.org."
command -v gh >/dev/null || aviso "Falta GitHub CLI (gh): mira el README."
[ -z "$CUENTA" ] || [ -n "$GH_TOKEN" ] || aviso "No encuentro la sesión de gh de $CUENTA."

print -r -- "--- $(date '+%F %T')" >> "$LOG"
nohup node scripts/arrancar.js --abrir >> "$LOG" 2>&1 &
disown
SH
} > "$APP/Contents/MacOS/Cordada"
chmod +x "$APP/Contents/MacOS/Cordada"
touch "$APP"
echo "Listo: Cordada.app está en tu Escritorio. Puedes cerrar esta ventana."
