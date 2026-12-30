'use strict';

const fs = require('node:fs');
const path = require('node:path');

const RUTA = path.join(__dirname, '..', 'hub.config.json');

// Se edita a mano: un error de escritura se dice con palabras, y un BOM (lo ponen algunos editores de Windows) no estorba.
function leer(ruta) {
  const texto = fs.readFileSync(ruta, 'utf8').replace(/^\uFEFF/, '');
  try {
    return JSON.parse(texto);
  } catch (e) {
    throw new Error(`No puedo leer hub.config.json: puede que sobre o falte una coma o unas comillas (${e.message}).`);
  }
}

function cargarConfig(ruta = RUTA) {
  return { org: null, puerto: 4390, repoGeneral: 'cordada', proyecto: null, equipo: {}, tokens: false, ...leer(ruta) };
}

function guardarConfig(cambios, ruta = RUTA) {
  const cfg = { ...leer(ruta), ...cambios };
  fs.writeFileSync(ruta, JSON.stringify(cfg, null, 2) + '\n');
}

module.exports = { cargarConfig, guardarConfig, RUTA };
