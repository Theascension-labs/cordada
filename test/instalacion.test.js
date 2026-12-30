'use strict';

// Lo que se encuentra quien instala Cordada por primera vez. El setup entero, en setup.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cargarConfig, guardarConfig } = require('../lib/config');
const { leerRemoto } = require('../scripts/setup');
const { AlmacenGitHub, repartirColores } = require('../lib/github');
const { CAMPOS } = require('../lib/campos');

function temporal(t, contenido) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordada-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ruta = path.join(dir, 'hub.config.json');
  fs.writeFileSync(ruta, JSON.stringify(contenido));
  return ruta;
}

test('sin organización, la app arranca y manda a la pantalla de montar el tablero, sin llamar a GitHub', async (t) => {
  const config = cargarConfig(temporal(t, { org: null }));
  const almacen = new AlmacenGitHub({ token: 'x', config });
  almacen.q = () => assert.fail('no debe llamar a GitHub');
  await assert.rejects(almacen.datos(), (e) => e.codigo === 'sin-proyecto');
});

test('el setup saca la organización del remoto, venga como venga', () => {
  const bien = { org: 'mi-equipo', repo: 'cordada' };
  assert.deepEqual(leerRemoto('https://github.com/mi-equipo/cordada.git\n'), bien);
  assert.deepEqual(leerRemoto('https://github.com/mi-equipo/cordada'), bien);
  assert.deepEqual(leerRemoto('git@github.com:mi-equipo/cordada.git'), bien);
  assert.deepEqual(leerRemoto('https://github.com/mi-equipo/tareas.del.equipo.git'), { org: 'mi-equipo', repo: 'tareas.del.equipo' });
  for (const mal of ['', null, 'https://gitlab.com/a/b.git', 'https://github.com/solo-uno']) assert.equal(leerRemoto(mal), null);
});

test('guardar la configuración conserva lo que ya había', (t) => {
  const ruta = temporal(t, { org: null, equipo: { a: { apodo: 'Ana' } }, tokens: true });
  guardarConfig({ org: 'mi-equipo', repoGeneral: 'tareas' }, ruta);
  guardarConfig({ proyecto: 7 }, ruta);
  const c = cargarConfig(ruta);
  assert.deepEqual([c.org, c.repoGeneral, c.proyecto, c.tokens, c.equipo.a.apodo], ['mi-equipo', 'tareas', 7, true, 'Ana']);
});

test('hub.config.json se edita a mano: un error se explica, un BOM no estorba y los tokens, si no se dice nada, van apagados', (t) => {
  const ruta = temporal(t, {});
  assert.equal(cargarConfig(ruta).tokens, false);
  fs.writeFileSync(ruta, '\uFEFF{ "org": "mi-equipo" }');
  assert.equal(cargarConfig(ruta).org, 'mi-equipo');
  for (const roto of ['', '{ "org": "mi-equipo", }', '{ "org": "mi-']) {
    fs.writeFileSync(ruta, roto);
    assert.throws(() => cargarConfig(ruta), /No puedo leer hub\.config\.json/);
    assert.throws(() => guardarConfig({ proyecto: 1 }, ruta), /No puedo leer hub\.config\.json/);
    assert.equal(fs.readFileSync(ruta, 'utf8'), roto, 'lo roto no se pisa');
  }
});

test('cada persona sin color recibe uno libre, siempre el mismo y sin quitárselo a nadie', () => {
  const equipo = () => [{ login: 'c', color: null }, { login: 'a', color: 'violeta' }, { login: 'b', color: null }];
  const uno = equipo();
  repartirColores(uno);
  const dos = equipo().reverse();
  repartirColores(dos);
  const mapa = (ps) => Object.fromEntries(ps.map((p) => [p.login, p.color]));
  assert.equal(mapa(uno).a, 'violeta');
  assert.equal(new Set(Object.values(mapa(uno))).size, 3);
  assert.deepEqual(mapa(uno), mapa(dos));
  const muchos = Array.from({ length: 20 }, (_, i) => ({ login: `p${i}`, color: null }));
  repartirColores(muchos);
  assert.ok(muchos.every((p) => p.color));
});

test('todo campo con opciones trae al menos una: GitHub no deja crearlo vacío', () => {
  for (const c of CAMPOS) if (c.tipo === 'SINGLE_SELECT') assert.ok(c.opciones.length > 0, c.nombre);
});
