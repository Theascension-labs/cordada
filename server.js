#!/usr/bin/env node
'use strict';

// Arranca la app en http://localhost:<puerto>.
//   node server.js            con tu sesión de GitHub (gh)
//   node server.js --demo     con datos de ejemplo en memoria, sin tocar GitHub
//   --abrir                   abre el navegador al arrancar
//   --puerto 4391             otro puerto

const http = require('node:http');
const { spawn } = require('node:child_process');
const { cargarConfig } = require('./lib/config');
const { AlmacenConSesion } = require('./lib/sesion');
const { AlmacenDemo } = require('./lib/demo');
const { crearManejador } = require('./lib/api');
const { versionActual } = require('./scripts/arrancar');

function argumento(nombre) {
  const i = process.argv.indexOf(nombre);
  return i === -1 ? null : process.argv[i + 1];
}

function abrirNavegador(url) {
  const [cmd, args] = process.platform === 'win32'
    ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).unref();
  } catch {
    // Si no se puede abrir, la URL ya está en la consola.
  }
}

function main() {
  const config = cargarConfig();
  const demo = process.argv.includes('--demo');
  const puerto = Number(argumento('--puerto') || config.puerto);
  // Sin sesión de GitHub la app arranca igual y explica en pantalla cómo iniciarla; la sesión se vuelve a leer en cada
  // sincronización, así que tras `gh auth login` o `gh auth refresh -s project` basta con recargar la página.
  const almacen = demo ? new AlmacenDemo({ config }) : new AlmacenConSesion({ config });
  const cerrar = () => {
    console.log('Cerrada para arrancar la versión nueva.');
    process.exit(0);
  };
  const servidor = http.createServer(crearManejador({ almacen, puerto, demo, version: versionActual(), cerrar }));
  // Sin límite de tiempo por petición (Node corta a los 5 minutos por defecto): un adjunto grande pasa a GitHub según
  // llega, así que su petición dura lo que tarde la subida. Solo escucha en 127.0.0.1, así que no hay riesgo de fuera.
  servidor.requestTimeout = 0;
  servidor.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.error(`El puerto ${puerto} está ocupado. ¿Ya tienes la app abierta? Si no, prueba con --puerto ${puerto + 1}.`);
    } else {
      console.error(e.message);
    }
    process.exit(1);
  });
  servidor.listen(puerto, '127.0.0.1', () => {
    const url = `http://localhost:${puerto}`;
    console.log(`Cordada ${demo ? '(demo, datos de ejemplo) ' : ''}en ${url}`);
    console.log('Ctrl+C para cerrarla.');
    if (process.argv.includes('--abrir')) abrirNavegador(url);
  });
}

try {
  main();
} catch (e) {
  console.error(e.message); // p. ej. hub.config.json mal escrito
  process.exit(1);
}
