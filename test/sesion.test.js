'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AlmacenConSesion } = require('../lib/sesion');

// Simula `gh auth token` devolviendo lo que toque en cada momento, y un almacén que solo recuerda su token.
function montar(tokens) {
  let i = 0;
  const creados = [];
  const s = new AlmacenConSesion({
    config: {},
    contador: null,
    leerToken: () => tokens[Math.min(i++, tokens.length - 1)],
    nuevo: (token) => {
      creados.push(token);
      return { token, datos: async () => ({ token }), crear: async () => ({ token }) };
    },
  });
  return { s, creados };
}

test('sin sesión avisa; tras iniciarla con la app abierta, recargar basta', async () => {
  const { s, creados } = montar([null, 'tok-1']);
  assert.throws(() => s.datos(), (e) => e.codigo === 'sin-sesion');
  assert.deepEqual(await s.datos(), { token: 'tok-1' });
  assert.deepEqual(creados, ['tok-1']);
});

test('si cierra sesión con la app abierta, avisa en vez de seguir con el token viejo', async () => {
  const { s } = montar(['tok-1', null]);
  assert.deepEqual(await s.datos(), { token: 'tok-1' });
  assert.throws(() => s.datos(), (e) => e.codigo === 'sin-sesion');
  assert.equal(s.almacen, null);
});

test('si el token cambia (p. ej. tras gh auth refresh -s project), se usa el nuevo', async () => {
  const { s, creados } = montar(['tok-1', 'tok-1', 'tok-2']);
  await s.datos();
  await s.datos();
  assert.deepEqual(creados, ['tok-1'], 'con el mismo token no se rehace el almacén');
  assert.deepEqual(await s.datos(), { token: 'tok-2' });
  assert.deepEqual(await s.crear({}), { token: 'tok-2' }, 'las escrituras usan la última sesión comprobada');
  assert.deepEqual(creados, ['tok-1', 'tok-2']);
});
