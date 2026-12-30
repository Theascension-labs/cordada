'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ESTADOS, planificarOpciones } = require('../lib/campos');

// GitHub sustituye la lista entera de opciones: una opción sin su id se borra junto con su valor en cada tarea.

test('renombrar los estados de serie conserva sus ids y añade los que faltan', () => {
  const deSerie = [
    { id: 'a', name: 'Todo', color: 'GREEN', description: '' },
    { id: 'b', name: 'In Progress', color: 'YELLOW', description: '' },
    { id: 'c', name: 'Done', color: 'PURPLE', description: '' },
  ];
  const plan = planificarOpciones(deSerie, ESTADOS);
  assert.deepEqual(plan.map((o) => o.name), ['Bandeja', 'Por hacer', 'En curso', 'En revisión', 'Hecho']);
  assert.deepEqual(plan.map((o) => o.id), [undefined, 'a', 'b', undefined, 'c']);
});

test('ninguna opción existente se pierde, aunque no esté en la lista deseada', () => {
  const existentes = [
    { id: 'x', name: 'Café Norte', color: 'BLUE', description: '' },
    { id: 'y', name: 'Cliente que añadió alguien', color: 'PINK', description: 'algo' },
  ];
  const plan = planificarOpciones(existentes, [{ nombre: 'Café Norte', color: 'BLUE' }, { nombre: 'Gimnasio Atlas', color: 'GREEN' }]);
  for (const e of existentes) assert.ok(plan.some((o) => o.id === e.id), `se ha perdido ${e.name}`);
  assert.equal(plan.find((o) => o.id === 'y').description, 'algo');
  assert.equal(plan.filter((o) => !o.id).length, 1);
});

test('volver a planificar sobre lo ya planificado no cambia nada', () => {
  const primera = planificarOpciones([{ id: 'a', name: 'Todo', color: 'GRAY', description: '' }], ESTADOS)
    .map((o, i) => ({ id: o.id || `n${i}`, name: o.name, color: o.color, description: o.description }));
  const segunda = planificarOpciones(primera, ESTADOS);
  assert.deepEqual(segunda, primera);
});
