#!/usr/bin/env node
'use strict';

// Lo usa el icono del Escritorio (Mac) cuando Cordada ya está en marcha. Su servidor sigue con el código del día en que
// arrancó, aunque el repo haya avanzado: aquí se pone el repo al día y, si el servidor se ha quedado atrás, se le pide
// que se cierre para que el icono arranque el nuevo.
//
// El código de salida le dice al icono qué hacer (cualquier otro, por un fallo, cuenta como ABRIR):
//   0   ABRIR      está al día, o no se puede saber: abrir la que hay
//   10  ARRANCAR   la vieja ya se ha cerrado: arrancar la nueva
//   11  AVISAR     hay versión nueva pero no se puede cambiar ahora: abrir la que hay y avisar con la última línea

const { setTimeout: esperar } = require('node:timers/promises');
const { cargarConfig } = require('../lib/config');
const { actualizar, versionActual } = require('./arrancar');

const ABRIR = 0;
const ARRANCAR = 10;
const AVISAR = 11;

function pedir(url, opciones = {}) {
  return fetch(url, {
    ...opciones,
    headers: { 'X-Hub': '1', 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(3000),
  });
}

async function cerrada(url) {
  for (let i = 0; i < 50; i += 1) {
    try {
      await pedir(`${url}/api/version`);
    } catch {
      return true;
    }
    await esperar(100);
  }
  return false;
}

// `ponerAlDia` avanza el repo (o no) y `enDisco` dice en qué commit ha quedado.
async function revisar({ url, ponerAlDia, enDisco }) {
  const r = await pedir(`${url}/api/version`);
  const datos = await r.json().catch(() => null);
  if (r.status === 404 && datos?.error === 'Esa ruta no existe.') {
    return { salida: AVISAR, mensaje: 'Cordada lleva abierta desde antes de este icono: reinicia el Mac una vez para ver lo último.' };
  }
  if (datos?.app !== 'cordada') return { salida: ABRIR, mensaje: 'En el puerto de Cordada hay otra cosa: no la toco.' };
  if (datos.demo) return { salida: ABRIR, mensaje: 'Está abierta la demo: no la cierro.' };

  ponerAlDia();
  const nueva = enDisco();
  if (!datos.version || !nueva || datos.version === nueva) {
    return { salida: ABRIR, mensaje: 'La que está en marcha es la última que hay aquí.' };
  }

  const c = await pedir(`${url}/api/cerrar`, { method: 'POST', body: '{}' });
  if (c.status === 409) {
    return { salida: AVISAR, mensaje: 'Hay versión nueva, pero Cordada está a medias de subir o guardar algo. Vuelve a abrirla en un rato.' };
  }
  if (!c.ok || !(await cerrada(url))) {
    return { salida: AVISAR, mensaje: 'Hay versión nueva, pero no he podido cerrar la que está en marcha.' };
  }
  return { salida: ARRANCAR, mensaje: `Cerrada la versión ${datos.version.slice(0, 7)} para arrancar la ${nueva.slice(0, 7)}.` };
}

async function main() {
  const sinActualizar = process.env.CORDADA_SIN_ACTUALIZAR === '1';
  const { salida, mensaje } = await revisar({
    url: `http://127.0.0.1:${cargarConfig().puerto}`,
    ponerAlDia: () => { if (!sinActualizar) console.log(actualizar().mensaje); },
    enDisco: versionActual,
  });
  console.log(mensaje);
  process.exitCode = salida;
}

if (require.main === module) {
  main().catch((e) => {
    console.log(`No he podido comprobar la versión en marcha: ${e.message}`);
    process.exitCode = ABRIR;
  });
}

module.exports = { revisar, ABRIR, ARRANCAR, AVISAR };
