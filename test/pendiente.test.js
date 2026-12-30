'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AlmacenDemo } = require('../lib/demo');
const { AlmacenGitHub, normalizarItem } = require('../lib/github');
const { motivoRechazo, completarCambios, PLAZO_CLIENTE_MS } = require('../lib/campos');
const { vencidas, marca } = require('../lib/recordatorios');

const H = 3600 * 1000;
const demo = () => new AlmacenDemo();
const id = (a, clave, nombre) => a.idOpcion(clave, nombre);

test('«pendiente del cliente» solo En curso; una tarea que espera se puede seguir editando y moviendo', async () => {
  const a = demo();
  const enCurso = id(a, 'estado', 'En curso');
  const porHacer = id(a, 'estado', 'Por hacer');
  const cliente = id(a, 'pendiente', 'Cliente');
  assert.match(motivoRechazo({ estado: porHacer }, { pendiente: cliente }, a.campos), /Solo una tarea En curso/);
  assert.equal(motivoRechazo({ estado: enCurso }, { pendiente: cliente }, a.campos), null);
  const t = (await a.crear({ titulo: 'Esperar al cliente', estado: enCurso, pendiente: cliente }));
  const editada = await a.actualizar(t.id, { titulo: 'Esperar al cliente (le escribimos)' });
  assert.equal(editada.titulo, 'Esperar al cliente (le escribimos)');
  assert.equal(editada.pendiente, cliente, 'editar no quita la espera');
  await assert.rejects(a.actualizar(editada.id, { estado: porHacer, pendiente: cliente }), /Solo una tarea En curso/);
});

test('al salir de En curso se quita la espera, para que no salte luego un recordatorio viejo', async () => {
  const a = demo();
  const enCurso = id(a, 'estado', 'En curso');
  const cliente = id(a, 'pendiente', 'Cliente');
  const actual = { estado: enCurso, pendiente: cliente };
  assert.deepEqual(completarCambios(actual, { estado: id(a, 'estado', 'En revisión') }, a.campos),
    { estado: id(a, 'estado', 'En revisión'), pendiente: null });
  assert.deepEqual(completarCambios(actual, { titulo: 'x' }, a.campos), { titulo: 'x' });
  // Cerrada con «Closes #N» (fuera de Cordada) se queda con «Cliente»; al volver a En curso no revive la espera vieja.
  assert.deepEqual(completarCambios({ estado: id(a, 'estado', 'Hecho'), pendiente: cliente }, { estado: enCurso }, a.campos),
    { estado: enCurso, pendiente: null });
  // Un PR o un borrador no puede esperar al cliente: el recordatorio es un comentario en una issue.
  assert.match(motivoRechazo({ clase: 'pr', estado: enCurso }, { pendiente: cliente }, a.campos), /Solo una issue/);
  const t = await a.crear({ titulo: 'Moverla', estado: enCurso, pendiente: cliente });
  const movida = await a.actualizar(t.id, { estado: id(a, 'estado', 'Hecho') });
  assert.equal(movida.pendiente, null);
  assert.equal(movida.pendienteDesde, null);
});

test('el plazo: a las 72 h toca el primer recordatorio, a las 144 h el segundo; antes, ninguno', () => {
  const a = demo();
  const enCurso = id(a, 'estado', 'En curso');
  const cliente = id(a, 'pendiente', 'Cliente');
  const ahora = Date.parse('2026-12-10T12:00:00Z');
  const tarea = (horas, extra = {}) => ({
    id: `t${horas}`, clase: 'issue', estado: enCurso, pendiente: cliente, asignados: [],
    pendienteDesde: new Date(ahora - horas * H).toISOString(), ...extra,
  });
  const lista = vencidas([tarea(71), tarea(72), tarea(150), tarea(80, { estado: id(a, 'estado', 'Por hacer') }),
    tarea(80, { pendiente: id(a, 'pendiente', 'Nosotros') }), tarea(80, { clase: 'borrador' })], a.campos, ahora);
  assert.deepEqual(lista.map((x) => [x.tarea.id, x.n]), [['t72', 1], ['t150', 2]]);
  assert.equal(PLAZO_CLIENTE_MS, 72 * H);
});

test('el recordatorio no se repite al recargar, y vuelve a salir cuando se cumple otro plazo de 72 h', async () => {
  const a = demo();
  const t = a.tareas.find((x) => x.titulo.startsWith('Preparar la reunión')); // en la demo, esperando desde hace 80 h
  const recordatorios = () => (a.notas[t.id] || []).filter((c) => c.cuerpo.startsWith('⏰'));
  a.recordar();
  a.recordar();
  assert.equal(recordatorios().length, 1);
  assert.match(recordatorios()[0].cuerpo, /@nora @bruno/);
  assert.match(recordatorios()[0].cuerpo, /lleva 3 días pendiente del cliente/);
  a.recordar(Date.parse(t.pendienteDesde) + 2 * PLAZO_CLIENTE_MS + H);
  assert.equal(recordatorios().length, 2);
  assert.match(recordatorios()[1].cuerpo, /lleva 6 días/);
});

test('con GitHub: solo comenta si no hay ya un recordatorio con su marca', async () => {
  const a = demo();
  const enCurso = id(a, 'estado', 'En curso');
  const cliente = id(a, 'pendiente', 'Cliente');
  const desde = new Date(Date.now() - 80 * H).toISOString();
  const tareas = [
    { id: 'PVTI_a', contenidoId: 'I_a', clase: 'issue', estado: enCurso, pendiente: cliente, pendienteDesde: desde, asignados: ['ana'] },
    { id: 'PVTI_b', contenidoId: 'I_b', clase: 'issue', estado: enCurso, pendiente: cliente, pendienteDesde: desde, asignados: [] },
  ];
  const g = new AlmacenGitHub({ token: 't', config: { org: 'o', proyecto: 1 } });
  g.meta = { campos: a.campos };
  const comentados = [];
  g.q = async (query, vars) => {
    if (/query Comentarios/.test(query)) {
      const cuerpo = vars.id === 'I_a' ? `ya avisado ${marca(desde, 1)}` : 'otra cosa';
      return { node: { comments: { nodes: [{ id: 'c', body: cuerpo, createdAt: desde, author: { login: 'x' } }] } } };
    }
    if (/mutation Comentar/.test(query)) {
      comentados.push(vars);
      return { addComment: { commentEdge: { node: { id: 'n', body: vars.cuerpo, createdAt: desde, author: { login: 'yo' } } } } };
    }
    throw new Error(`operación inesperada: ${query.slice(0, 40)}`);
  };
  assert.equal(await g.recordar(tareas), 1);
  assert.deepEqual(comentados.map((c) => c.id), ['I_b']);
  assert.match(comentados[0].cuerpo, /^⏰ \*\*Recordatorio de Cordada:\*\*/);
  assert.match(comentados[0].cuerpo, /Equipo: ¿le escribimos o la movemos\?/);
});

test('de GitHub se leen la hora en que se marcó la espera y el último comentario', () => {
  const campos = { pendiente: { id: 'F_p', opciones: [{ id: 'o_c', nombre: 'Cliente' }] } };
  const t = normalizarItem({
    id: 'PVTI', isArchived: false, type: 'ISSUE',
    fieldValues: { nodes: [{ optionId: 'o_c', updatedAt: '2026-12-01T10:00:00Z', field: { id: 'F_p' } }] },
    content: {
      id: 'I', number: 3, title: 'x', body: '', url: 'u', issueState: 'OPEN', assignees: { nodes: [] },
      comments: { totalCount: 4, nodes: [{ author: { login: 'bruno' }, createdAt: '2026-12-02T09:00:00Z', body: 'listo' }] },
    },
  }, campos);
  assert.equal(t.pendiente, 'o_c');
  assert.equal(t.pendienteDesde, '2026-12-01T10:00:00Z');
  assert.deepEqual(t.ultimoComentario, { autor: 'bruno', fecha: '2026-12-02T09:00:00Z', texto: 'listo' });
  assert.equal(t.comentarios, 4);
});
