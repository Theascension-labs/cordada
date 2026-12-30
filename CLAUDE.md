# CLAUDE.md: Cordada

Tablero de tareas de un equipo sobre GitHub: cada tarea es una issue y un Project de la organización guarda sus campos.
Cómo se instala y se usa está en [README.md](README.md).

## Si alguien te pide ayuda para instalarla

Comprueba antes de suponer: `node --version` (18 o más), `gh auth status` (sesión, y `project` entre los permisos) y
`git remote -v` (tiene que ser la copia de su organización, no el repo original). Dale el comando exacto que le falte.

## Reglas para tocar el código

- **Sin dependencias.** Solo Node estándar: tiene que arrancar en cualquier máquina sin instalar nada.
- **El token de GitHub no sale del proceso del servidor.** Ni a disco, ni a un registro, ni al navegador.
- **No relajes el servidor local.** Escucha en `127.0.0.1`, comprueba el `Host` y exige la cabecera `X-Hub`. La única ruta
  sin ella es la descarga de un adjunto, que va con un vale de un solo uso. Sin esto, cualquier web abierta podría usar
  la sesión de GitHub de quien tiene la app en marcha.
- **El texto que viene de GitHub se pinta con `textContent`** (el helper `h()` de `public/app.js`), nunca con `innerHTML`.
- **Las opciones de un campo se mandan enteras.** GitHub borra la que llegue sin su `id`, y con ella su valor en todas las
  tareas. Usa `planificarOpciones` (`lib/campos.js`).
- **De los registros de Claude Code solo salen cifras,** y solo si el equipo ha encendido `tokens`.
- **No crees tareas de prueba en un tablero real:** para eso está `npm run demo`.
- `lib/demo.js` y `lib/github.js` cumplen el mismo contrato: lo que cambie en uno, cambia en el otro.
- `public/` se lee al arrancar: un cambio se ve al reiniciar la app, no al recargar.
- En el repo original, `hub.config.json` se queda sin rellenar (`"org": null`): cada copia nace con lo que lleve.
- Pasa `npm test` antes de subir. Lo que llega a `main` se ejecuta en los ordenadores de todo el equipo.

## Mapa

- `server.js`: el servidor local. `lib/api.js`: sus rutas y sus protecciones.
- `lib/github.js`: consultas y cambios en GitHub. `lib/campos.js`: estados y campos. `lib/adjuntos.js`: los archivos.
- `lib/recordatorios.js`: el aviso de las 72 h. `lib/tokens.js`: la cuenta de tokens. `lib/sesion.js`: la sesión de `gh`.
- `scripts/setup.js`: crea el tablero. `scripts/arrancar.js`: se pone al día y arranca.
- `public/`: la interfaz. `escritorio/`: los accesos directos. `test/`: las pruebas, sin red.
