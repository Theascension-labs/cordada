'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { leerApodos, leerApodosSinFallar, escribirApodos, limpiarApodo, ApodosIlegibles } = require('../lib/apodos');

test('sin línea de nombres en el README, no hay nombres', () => {
  assert.deepEqual(leerApodos(''), {});
  assert.deepEqual(leerApodos(null), {});
  assert.deepEqual(leerApodos('# Tablero\nTexto del equipo'), {});
});

test('escribir y volver a leer conserva el texto del README y los nombres de todos', () => {
  const readme = '# Cordada\n\nEl tablero del equipo.';
  const uno = escribirApodos(readme, { a: 'BRUNO' });
  assert.ok(uno.startsWith('# Cordada\n\nEl tablero del equipo.\n\n'));
  const dos = escribirApodos(uno, { ...leerApodos(uno), b: 'NORA' });
  assert.deepEqual(leerApodos(dos), { a: 'BRUNO', b: 'NORA' });
  assert.equal((dos.match(/cordada:apodos/g) || []).length, 1);
  assert.ok(dos.startsWith('# Cordada'));
});

test('un nombre se limpia: sin saltos, sin < > y como mucho 20 caracteres', () => {
  assert.equal(limpiarApodo('  el   bruno \n'), 'el bruno');
  assert.equal(limpiarApodo('a-->b<script>'), 'a--bscript');
  assert.equal(limpiarApodo('x'.repeat(40)).length, 20);
  assert.equal(limpiarApodo('🧗'.repeat(25)), '🧗'.repeat(20));
  assert.equal(limpiarApodo('   '), '');
});

test('un nombre con --> no puede cerrar el comentario del README', () => {
  const readme = escribirApodos('', { a: limpiarApodo('fin --> <b>hola</b>') });
  assert.equal((readme.match(/-->/g) || []).length, 1);
  assert.deepEqual(leerApodos(readme), { a: 'fin -- bhola/b' });
});

test('una línea de nombres rota se detecta (para no pisar los nombres de los demás)', () => {
  const roto = '<!-- cordada:apodos {"a": -->';
  assert.throws(() => leerApodos(roto), ApodosIlegibles);
  assert.deepEqual(leerApodosSinFallar(roto), {});
});

test('se ignoran valores que no son texto', () => {
  assert.deepEqual(leerApodos('<!-- cordada:apodos {"a":5,"b":"HUGO","c":""} -->'), { b: 'HUGO' });
});
