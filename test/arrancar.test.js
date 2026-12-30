'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { actualizar } = require('../scripts/arrancar');

// Un "GitHub" de mentira en una carpeta temporal: un repo bare, la copia de quien sube cambios y la de un compañero.
function git(args, cwd) {
  return execFileSync('git', ['-c', 'user.name=Prueba', '-c', 'user.email=prueba@example.com', ...args],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function montar() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cordada-arrancar-'));
  const origen = path.join(base, 'origen.git');
  git(['init', '-q', '--bare', '-b', 'main', origen], base);
  const autor = path.join(base, 'autor');
  git(['clone', '-q', origen, autor], base);
  fs.writeFileSync(path.join(autor, 'app.txt'), 'v1\n');
  git(['add', 'app.txt'], autor);
  git(['commit', '-q', '-m', 'v1'], autor);
  git(['push', '-q', 'origin', 'HEAD:main'], autor);
  const companero = path.join(base, 'companero');
  git(['clone', '-q', origen, companero], base);
  // Con identidad propia, una mezcla sí podría hacerse: así el test prueba que no se intenta, no que falla por falta de nombre.
  git(['config', 'user.name', 'Companero'], companero);
  git(['config', 'user.email', 'companero@example.com'], companero);
  const subir = (contenido, mensaje) => {
    fs.writeFileSync(path.join(autor, 'app.txt'), contenido);
    git(['commit', '-q', '-am', mensaje], autor);
    git(['push', '-q', 'origin', 'HEAD:main'], autor);
  };
  return { base, companero, subir };
}

test('se pone al día con lo que subió otro, y la segunda vez dice que ya está al día', (t) => {
  const r = montar();
  t.after(() => fs.rmSync(r.base, { recursive: true, force: true }));
  r.subir('v2\n', 'feat: botón de flujo');
  const a = actualizar(r.companero);
  assert.equal(a.estado, 'actualizada');
  assert.match(a.mensaje, /1 cambio\. El último: feat: botón de flujo/);
  // trim: con core.autocrlf, git en Windows baja el archivo con \r\n.
  assert.equal(fs.readFileSync(path.join(r.companero, 'app.txt'), 'utf8').trim(), 'v2');
  assert.equal(actualizar(r.companero).estado, 'al-dia');
});

test('con cambios sin subir no toca nada', (t) => {
  const r = montar();
  t.after(() => fs.rmSync(r.base, { recursive: true, force: true }));
  r.subir('v2\n', 'v2');
  fs.writeFileSync(path.join(r.companero, 'app.txt'), 'lo mío\n');
  assert.equal(actualizar(r.companero).estado, 'cambios-locales');
  assert.equal(fs.readFileSync(path.join(r.companero, 'app.txt'), 'utf8'), 'lo mío\n');
});

test('si su copia se ha separado de la del equipo, no mezcla: avisa y sigue', (t) => {
  const r = montar();
  t.after(() => fs.rmSync(r.base, { recursive: true, force: true }));
  r.subir('v2\n', 'v2');
  fs.writeFileSync(path.join(r.companero, 'otro.txt'), 'commit propio\n');
  git(['add', 'otro.txt'], r.companero);
  git(['commit', '-q', '-m', 'propio'], r.companero);
  const antes = git(['rev-parse', 'HEAD'], r.companero);
  assert.equal(actualizar(r.companero).estado, 'sin-actualizar');
  assert.equal(git(['rev-parse', 'HEAD'], r.companero), antes);
});

test('dentro de otro repo (p. ej. descomprimida en una subcarpeta) no actualiza ese otro repo', (t) => {
  const r = montar();
  t.after(() => fs.rmSync(r.base, { recursive: true, force: true }));
  r.subir('v2\n', 'v2');
  const dentro = path.join(r.companero, 'cordada-zip');
  fs.mkdirSync(dentro);
  const antes = git(['rev-parse', 'HEAD'], r.companero);
  assert.equal(actualizar(dentro).estado, 'sin-git');
  assert.equal(git(['rev-parse', 'HEAD'], r.companero), antes);
});

test('fuera de un repo de git arranca igual', (t) => {
  const suelta = fs.mkdtempSync(path.join(os.tmpdir(), 'cordada-suelta-'));
  t.after(() => fs.rmSync(suelta, { recursive: true, force: true }));
  assert.equal(actualizar(suelta).estado, 'sin-git');
});
