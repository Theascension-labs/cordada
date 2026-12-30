'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { AlmacenDemo } = require('../lib/demo');
const { AlmacenGitHub } = require('../lib/github');
const { crearManejador } = require('../lib/api');

test('dividir por persona: una tarea por responsable, con los mismos campos, y cada una se mueve sola', async () => {
  const a = new AlmacenDemo();
  const enCurso = a.idOpcion('estado', 'En curso');
  const enRevision = a.idOpcion('estado', 'En revisión');
  const cliente = a.idOpcion('cliente', 'Gimnasio Atlas');
  const t = await a.crear({ titulo: 'Version V6', estado: enCurso, cliente, fecha: '2026-12-05', asignados: ['bruno', 'nora'] });
  const [original, otra] = await a.dividir(t.id);
  assert.equal(original.id, t.id);
  assert.deepEqual(original.asignados, ['nora'], 'la original se queda con quien divide');
  assert.equal(original.titulo, 'Version V6', 'el título no lleva nombres: quién la lleva lo dicen sus responsables');
  assert.deepEqual(otra.asignados, ['bruno']);
  assert.equal(otra.titulo, 'Version V6');
  for (const k of ['estado', 'cliente', 'fecha', 'repo']) assert.equal(otra[k], original[k], k);
  assert.match(original.cuerpo, new RegExp(`Dividida por persona en Cordada: #${otra.numero} \\(BRUNO\\)`));
  assert.match(otra.cuerpo, new RegExp(`Parte de #${original.numero}`));
  await a.actualizar(original.id, { estado: enRevision });
  const d = await a.datos();
  assert.equal(d.tareas.find((x) => x.id === otra.id).estado, enCurso, 'mover la mía no mueve la del otro');
});

test('no se divide una tarea con un solo responsable', async () => {
  const a = new AlmacenDemo();
  const t = await a.crear({ titulo: 'Sola', asignados: ['bruno'] });
  await assert.rejects(a.dividir(t.id), /al menos dos responsables/);
});

test('con GitHub: crea una issue por cada otro responsable y deja la original para quien divide', async () => {
  const g = new AlmacenGitHub({ token: 't', config: { org: 'o', proyecto: 1 } });
  const meta = { yo: 'nor', personas: [{ login: 'nor', apodo: 'NORA' }, { login: 'bru', apodo: 'BRUNO' }, { login: 'ire', apodo: 'IRENE' }] };
  g.asegurarMeta = async () => meta;
  g.item = async () => ({
    id: 'PVTI_1', clase: 'issue', numero: 3, titulo: 'V6', cuerpo: 'Subir la V6', repo: 'o/app',
    asignados: ['bru', 'nor', 'ire'], estado: 'e1', cliente: 'c1', fase: null, prioridad: 'p1', tipo: null, fecha: '2026-12-05', pendiente: null,
  });
  const creadas = [];
  g.crear = async (e) => { creadas.push(e); return { id: `PVTI_n${creadas.length}`, numero: 10 + creadas.length, ...e }; };
  g.items = async () => [];
  let cambiosOriginal = null;
  g.actualizar = async (id, c) => { cambiosOriginal = c; return { id, ...c }; };
  const r = await g.dividir('PVTI_1');
  assert.deepEqual(creadas.map((e) => [e.titulo, e.asignados]), [['V6', ['bru']], ['V6', ['ire']]]);
  assert.deepEqual({ ...creadas[0], titulo: 0, cuerpo: 0, asignados: 0 },
    { titulo: 0, cuerpo: 0, asignados: 0, repo: 'o/app', estado: 'e1', cliente: 'c1', prioridad: 'p1', fecha: '2026-12-05' });
  assert.deepEqual(cambiosOriginal.asignados, ['nor']);
  assert.equal('titulo' in cambiosOriginal, false, 'el título de la original no se toca');
  assert.match(cambiosOriginal.cuerpo, /^Subir la V6\n\nDividida por persona en Cordada: #11 \(BRUNO\), #12 \(IRENE\)\.$/);
  assert.equal(r.length, 3);
});

test('si falla al final, el error nombra las tareas ya creadas (para no duplicarlas al reintentar)', async () => {
  const g = new AlmacenGitHub({ token: 't', config: { org: 'o', proyecto: 1 } });
  g.asegurarMeta = async () => ({ yo: 'nor', personas: [{ login: 'nor', apodo: 'NORA' }, { login: 'bru', apodo: 'BRUNO' }] });
  g.item = async () => ({ id: 'P', clase: 'issue', numero: 3, titulo: 'V6', cuerpo: '', repo: 'o/app', asignados: ['nor', 'bru'] });
  g.items = async () => [];
  g.crear = async (e) => ({ id: 'N', numero: 11, ...e });
  g.actualizar = async () => { throw new Error('GitHub: rate limit'); };
  await assert.rejects(g.dividir('P'), /ya se crearon #11 \(BRUNO\); falta quitar a los demás de #3: GitHub: rate limit/);
});

test('la API: POST /api/tareas/:id/dividir', async (t) => {
  const almacen = new AlmacenDemo();
  const servidor = http.createServer();
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const puerto = servidor.address().port;
  servidor.on('request', crearManejador({ almacen, puerto }));
  t.after(() => servidor.close());
  const tarea = (await almacen.datos()).tareas.find((x) => x.asignados.length >= 2);
  const r = await fetch(`http://127.0.0.1:${puerto}/api/tareas/${tarea.id}/dividir`, {
    method: 'POST', headers: { 'X-Hub': '1', 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(r.status, 201);
  const { tareas } = await r.json();
  assert.equal(tareas.length, tarea.asignados.length);
  assert.ok(tareas.every((x) => x.asignados.length === 1));
});

test('solo divide entre los responsables confirmados: si han cambiado, no toca nada', async () => {
  const a = new AlmacenDemo();
  const t = await a.crear({ titulo: 'V6', asignados: ['nora', 'bruno'] });
  await a.actualizar(t.id, { asignados: ['bruno', 'hugo'] }); // cambia entre la confirmación y el envío
  const antes = (await a.datos()).tareas.length;
  await assert.rejects(a.dividir(t.id, { asignados: ['nora', 'bruno'] }), /han cambiado desde que lo confirmaste \(ahora: BRUNO, HUGO\)/);
  assert.equal((await a.datos()).tareas.length, antes, 'no se ha creado ninguna tarea');
  assert.equal((await a.datos()).tareas.find((x) => x.id === t.id).titulo, 'V6', 'la original sigue igual');
  const [original] = await a.dividir(t.id, { asignados: ['hugo', 'bruno'] }); // el orden no importa
  assert.deepEqual(original.asignados, ['bruno']);
});

test('con GitHub: si los responsables no son los confirmados, no crea ni edita nada', async () => {
  const g = new AlmacenGitHub({ token: 't', config: { org: 'o', proyecto: 1 } });
  g.asegurarMeta = async () => ({ yo: 'nor', personas: [{ login: 'nor', apodo: 'NORA' }, { login: 'bru', apodo: 'BRUNO' }, { login: 'hug', apodo: 'HUGO' }] });
  g.item = async () => ({ id: 'P', clase: 'issue', numero: 3, titulo: 'V6', cuerpo: '', repo: 'o/app', asignados: ['bru', 'hug'] });
  let escrito = false;
  g.crear = async () => { escrito = true; };
  g.actualizar = async () => { escrito = true; };
  await assert.rejects(g.dividir('P', { asignados: ['nor', 'bru'] }), (e) => e.status === 409 && /ahora: BRUNO, HUGO/.test(e.message));
  assert.equal(escrito, false);
});

test('la API pasa los responsables confirmados', async (t) => {
  const almacen = new AlmacenDemo();
  const servidor = http.createServer();
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const puerto = servidor.address().port;
  servidor.on('request', crearManejador({ almacen, puerto }));
  t.after(() => servidor.close());
  const tarea = (await almacen.datos()).tareas.find((x) => x.asignados.length >= 2);
  const r = await fetch(`http://127.0.0.1:${puerto}/api/tareas/${tarea.id}/dividir`, {
    method: 'POST', headers: { 'X-Hub': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ asignados: ['nadie'] }),
  });
  assert.equal(r.status, 409);
});

test('la comprobación no se engaña con nombres repetidos', () => {
  const { comprobarConfirmados } = require('../lib/github');
  const apodo = (l) => l.toUpperCase();
  assert.throws(() => comprobarConfirmados(['a', 'a'], ['a', 'b'], apodo), /han cambiado/);
  assert.throws(() => comprobarConfirmados(['a', 'b'], ['a', 'a'], apodo), /han cambiado/);
  assert.doesNotThrow(() => comprobarConfirmados(['b', 'a'], ['a', 'b'], apodo));
  assert.doesNotThrow(() => comprobarConfirmados(undefined, ['a', 'b'], apodo), 'sin lista, como antes');
});

// Se divide, vuelven a poner a todos en la original y se divide otra vez: nadie puede acabar con dos copias.
test('dividir otra vez no duplica: quien ya tiene su copia abierta no recibe otra', async () => {
  const a = new AlmacenDemo();
  const t = await a.crear({ titulo: 'Tarifas', cuerpo: 'Revisar el PDF', asignados: ['nora', 'bruno', 'irene'] });
  const [, c1, c2] = await a.dividir(t.id);
  const antes = (await a.datos()).tareas.length;
  await a.actualizar(t.id, { asignados: ['nora', 'bruno', 'irene'] }); // se les vuelve a poner en la original
  const r = await a.dividir(t.id, { asignados: ['nora', 'bruno', 'irene'] });
  assert.equal(r.length, 1, 'no se ha creado ninguna');
  assert.equal((await a.datos()).tareas.length, antes);
  assert.deepEqual(r[0].asignados, ['nora'], 'pero a los demás se les quita de la original');
  assert.equal(r[0].cuerpo, `Revisar el PDF\n\nDividida por persona en Cordada: #${c1.numero} (BRUNO), #${c2.numero} (IRENE).`,
    'una sola lista de partes, no una por cada vez que se pulsó');

  await a.actualizar(t.id, { asignados: ['nora', 'bruno', 'hugo'] }); // y si entra alguien nuevo, solo él recibe la suya
  const [original, nueva, ...mas] = await a.dividir(t.id);
  assert.equal(mas.length, 0);
  assert.deepEqual(nueva.asignados, ['hugo']);
  assert.equal(nueva.cuerpo, `Revisar el PDF\n\nParte de #${t.numero}, dividida por persona en Cordada.`, 'la copia no hereda la lista de partes');
  assert.match(original.cuerpo, new RegExp(`: #${c1.numero} \\(BRUNO\\), #${c2.numero} \\(IRENE\\), #${nueva.numero} \\(HUGO\\)\\.$`));
  assert.equal(original.cuerpo.match(/Dividida por persona/g).length, 1);
});

test('una copia cerrada no cuenta: dividir después crea una nueva', async () => {
  const a = new AlmacenDemo();
  const t = await a.crear({ titulo: 'V7', asignados: ['nora', 'bruno'] });
  const [, copia] = await a.dividir(t.id);
  await a.actualizar(copia.id, { estado: a.idOpcion('estado', 'Hecho') });
  await a.actualizar(t.id, { asignados: ['nora', 'bruno'] });
  const [, otra] = await a.dividir(t.id);
  assert.ok(otra && otra.id !== copia.id);
  assert.deepEqual(otra.asignados, ['bruno']);
});

test('con GitHub: mira las copias en el tablero recién leído y solo crea las que faltan', async () => {
  const g = new AlmacenGitHub({ token: 't', config: { org: 'o', proyecto: 1 } });
  const meta = { yo: 'nor', campos: {}, personas: [{ login: 'nor', apodo: 'NORA' }, { login: 'bru', apodo: 'BRUNO' }, { login: 'ire', apodo: 'IRENE' }] };
  g.asegurarMeta = async () => meta;
  const nota = 'Parte de #12, dividida por persona en Cordada.';
  g.item = async () => ({
    id: 'P12', clase: 'issue', numero: 12, titulo: 'Tarifas', repo: 'o/hub', asignados: ['nor', 'bru', 'ire'],
    cuerpo: 'Revisar\n\nDividida por persona en Cordada: #29 (BRUNO).\n\nDividida por persona en Cordada: #23 (BRUNO).',
  });
  g.items = async () => [
    { id: 'P29', clase: 'issue', numero: 29, repo: 'o/hub', abierta: true, asignados: ['bru'], cuerpo: nota },
    { id: 'P23', clase: 'issue', numero: 23, repo: 'o/hub', abierta: false, asignados: ['ire'], cuerpo: nota }, // cerrada
    { id: 'P5', clase: 'issue', numero: 5, repo: 'o/otro', abierta: true, asignados: ['ire'], cuerpo: nota }, // otro repo
    { id: 'P120', clase: 'issue', numero: 40, repo: 'o/hub', abierta: true, asignados: ['ire'], cuerpo: 'Parte de #120, dividida por persona en Cordada.' },
  ];
  const creadas = [];
  g.crear = async (e) => { creadas.push(e); return { id: 'P31', numero: 31, ...e }; };
  let cambios = null;
  g.actualizar = async (id, c) => { cambios = c; return { id, numero: 12, ...c }; };
  const r = await g.dividir('P12', { asignados: ['nor', 'bru', 'ire'] });
  assert.deepEqual(creadas.map((e) => e.asignados), [['ire']], 'Bruno ya tiene la #29: solo se crea la de Irene');
  assert.equal(creadas[0].cuerpo, `Revisar\n\n${nota}`);
  assert.deepEqual(cambios.asignados, ['nor']);
  assert.equal(cambios.cuerpo, 'Revisar\n\nDividida por persona en Cordada: #29 (BRUNO), #31 (IRENE).');
  assert.equal(r.length, 2);
});

test('si divide alguien que ya tiene su copia, la original sigue con quien no tiene otra', async () => {
  const g = new AlmacenGitHub({ token: 't', config: { org: 'o', proyecto: 1 } });
  // Nora dividió la #12 (Irene recibió la #13 y Hugo la #14), les volvieron a poner, y ahora pulsa Irene.
  g.asegurarMeta = async () => ({ yo: 'ire', campos: {}, personas: [{ login: 'nor', apodo: 'NORA' }, { login: 'ire', apodo: 'IRENE' }, { login: 'hug', apodo: 'HUGO' }] });
  g.item = async () => ({ id: 'P12', clase: 'issue', numero: 12, titulo: 'T', cuerpo: '', repo: 'o/hub', asignados: ['nor', 'ire', 'hug'] });
  const nota = 'Parte de #12, dividida por persona en Cordada.';
  g.items = async () => [
    { id: 'P13', clase: 'issue', numero: 13, repo: 'o/hub', abierta: true, asignados: ['ire'], cuerpo: nota },
    { id: 'P14', clase: 'issue', numero: 14, repo: 'o/hub', abierta: true, asignados: ['hug'], cuerpo: nota },
  ];
  const creadas = [];
  g.crear = async (e) => { creadas.push(e); return { id: 'N', numero: 15, ...e }; };
  let cambios = null;
  g.actualizar = async (id, c) => { cambios = c; return { id, ...c }; };
  await g.dividir('P12', { asignados: ['nor', 'ire', 'hug'] });
  assert.equal(creadas.length, 0, 'nadie recibe otra: Nora tiene la original');
  assert.deepEqual(cambios.asignados, ['nor']);

  const { elegirQueda } = require('../lib/github');
  assert.equal(elegirQueda(['a', 'b'], 'b', new Map()), 'b', 'sin copias, quien divide');
  assert.equal(elegirQueda(['a', 'b'], 'x', new Map()), 'a', 'si no es de ellos, el primero');
  assert.equal(elegirQueda(['a', 'b'], 'a', new Map([['a', {}], ['b', {}]])), 'a', 'si todos tienen copia, como siempre');
});
