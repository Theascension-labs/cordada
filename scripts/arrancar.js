#!/usr/bin/env node
'use strict';

// Arranca Cordada: primero se pone al día con el repo del equipo, solo si se puede sin riesgo, y luego abre el servidor
// en un proceso nuevo (así carga el código recién bajado). Lo usan Hub.cmd y npm start.
//   node scripts/arrancar.js --abrir                     se actualiza y arranca
//   node scripts/arrancar.js --abrir --sin-actualizar    arranca sin tocar el repo (para quien trabaja en el código)
//   CORDADA_SIN_ACTUALIZAR=1                             lo mismo, por variable de entorno
//
// Nunca mezcla ni pisa nada: solo avanza (git pull --ff-only). Si hay cambios sin subir en archivos del repo, si la
// copia se ha separado de la del equipo o si no hay red, avisa y arranca la versión que hay.

const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');

function git(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 20000,
    windowsHide: true,
    // Si hace falta escribir credenciales, que falle en vez de quedarse esperando o abrir una ventana.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  }).trim();
}

const SIN_GIT = { estado: 'sin-git', mensaje: 'Esta carpeta no es una copia de git del repo (o falta git): arranco la versión que hay.' };

function misma(a, b) {
  const real = (p) => fs.realpathSync.native(p).toLowerCase();
  return real(a) === real(b);
}

// Pase lo que pase con git, la app arranca: cualquier fallo inesperado acaba en un aviso, nunca en un error.
function actualizar(cwd = RAIZ) {
  try {
    return intentar(cwd);
  } catch {
    return { estado: 'sin-actualizar', mensaje: 'No he podido comprobar si hay versión nueva: arranco la versión que tienes.' };
  }
}

function intentar(cwd) {
  let antes;
  try {
    // Solo si esta carpeta es la raíz de su propio repo: si alguien la descomprime dentro de otro repo, no se toca ese otro.
    if (!misma(git(['rev-parse', '--show-toplevel'], cwd), cwd)) return SIN_GIT;
    antes = git(['rev-parse', 'HEAD'], cwd);
  } catch {
    return SIN_GIT;
  }
  if (git(['status', '--porcelain', '--untracked-files=no'], cwd)) {
    return { estado: 'cambios-locales', mensaje: 'Tienes cambios sin commitear en esta carpeta: no actualizo, para no pisarlos.' };
  }
  try {
    git(['pull', '--ff-only', '--quiet'], cwd);
  } catch {
    return {
      estado: 'sin-actualizar',
      mensaje: 'No he podido actualizar (sin internet, sin acceso al repo en GitHub, o tu copia se ha separado de la del '
        + 'equipo): arranco la versión que tienes.',
    };
  }
  const despues = git(['rev-parse', 'HEAD'], cwd);
  if (antes === despues) return { estado: 'al-dia', mensaje: 'Ya tenías la última versión.' };
  const n = Number(git(['rev-list', '--count', `${antes}..${despues}`], cwd));
  const ultimo = git(['log', '-1', '--format=%s'], cwd);
  return { estado: 'actualizada', mensaje: `Actualizada con ${n} ${n === 1 ? 'cambio' : 'cambios'}. El último: ${ultimo}` };
}

// El commit de esta carpeta, o null si no es una copia de git. El servidor guarda el suyo al arrancar, y así se sabe si el
// que está en marcha se ha quedado atrás (scripts/al-dia.js).
function versionActual(cwd = RAIZ) {
  try {
    return misma(git(['rev-parse', '--show-toplevel'], cwd), cwd) ? git(['rev-parse', 'HEAD'], cwd) : null;
  } catch {
    return null;
  }
}

function main() {
  const args = process.argv.slice(2);
  const sinActualizar = args.includes('--sin-actualizar') || process.env.CORDADA_SIN_ACTUALIZAR === '1';
  if (!sinActualizar) console.log(actualizar().mensaje);
  const hijo = spawn(process.execPath, [path.join(RAIZ, 'server.js'), ...args.filter((a) => a !== '--sin-actualizar')], {
    stdio: 'inherit',
  });
  hijo.on('exit', (codigo) => process.exit(codigo ?? 0));
  for (const senal of ['SIGINT', 'SIGTERM']) process.on(senal, () => hijo.kill(senal));
}

if (require.main === module) main();

module.exports = { actualizar, versionActual };
