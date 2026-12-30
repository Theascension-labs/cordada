'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ContadorTokens, inicioSemana, claveSemana, claveMes, leerLinea, mezclarHistorial, limpiarHistorial, MAX_SEMANAS, idEquipo, juntarEquipos } = require('../lib/tokens');
const { AlmacenConSesion, contadorDe } = require('../lib/sesion');

const linea = (id, req, ts, u) => JSON.stringify({ type: 'assistant', requestId: req, timestamp: ts, message: { id, usage: u, content: [{ type: 'text', text: 'secreto' }] } });

test('la semana empieza el lunes a las 00:00', () => {
  assert.equal(claveSemana(new Date(2026, 11, 2, 15)), '2026-11-30'); // miércoles
  assert.equal(claveSemana(new Date(2026, 11, 6, 23)), '2026-11-30'); // domingo
  assert.equal(claveSemana(new Date(2026, 11, 7, 0, 1)), '2026-12-07'); // lunes
  assert.equal(inicioSemana(new Date(2026, 11, 2)).getDay(), 1);
});

test('una línea sin uso, rota o de usuario no cuenta', () => {
  assert.equal(leerLinea('no es json "usage"'), null);
  assert.equal(leerLinea(JSON.stringify({ type: 'user', timestamp: '2026-12-02T10:00:00Z', message: { usage: {} } })), null);
  assert.equal(leerLinea(JSON.stringify({ type: 'assistant', message: { id: 'm' } })), null);
});

test('cuenta los tokens de la semana, junta las respuestas repetidas y deja fuera las de la semana pasada', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordada-tokens-'));
  try {
    const sub = path.join(dir, 'proyecto', 'sesion', 'subagents');
    fs.mkdirSync(sub, { recursive: true });
    const u = { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 30, cache_read_input_tokens: 40 };
    fs.writeFileSync(path.join(dir, 'proyecto', 'a.jsonl'), [
      linea('m1', 'r1', '2026-12-01T10:00:00Z', u),
      linea('m1', 'r1', '2026-12-01T10:00:01Z', u), // la misma respuesta, repetida
      linea('m0', 'r0', '2026-11-28T10:00:00Z', u), // semana pasada
      '{"type":"user","message":{"content":"hola"}}',
      'basura',
    ].join('\n'));
    fs.writeFileSync(path.join(sub, 'b.jsonl'), linea('m2', 'r2', '2026-12-02T09:00:00Z', { input_tokens: 1, output_tokens: 2 }));
    const contador = new ContadorTokens({ carpeta: dir, ahora: () => new Date(2026, 11, 2, 12) });
    const c = await contador.contar();
    assert.equal(c.semana, '2026-11-30');
    assert.equal(c.total, 100 + 3);
    assert.equal(c.cacheLeida, 40);
    assert.equal(c.salida, 22);
    // El histórico sí lleva la semana pasada, y los meses van por su cuenta (el 28/11 es noviembre; el 1 y el 2, diciembre).
    assert.deepEqual(c.semanas, { '2026-11-23': [100, 40], '2026-11-30': [103, 40] });
    assert.deepEqual(c.meses, { '2026-11': [100, 40], '2026-12': [103, 40] });
    assert.deepEqual(await contador.contar(), c); // otra vez, sin releer nada, lo mismo
    // Un archivo que desaparece (Claude Code borra los viejos) deja de contar en lo contado; lo publicado lo guarda el tablero.
    fs.rmSync(path.join(sub, 'b.jsonl'));
    assert.equal((await contador.contar()).total, 100);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sin carpeta de Claude Code, cero', async () => {
  const c = await new ContadorTokens({ carpeta: path.join(os.tmpdir(), 'no-existe-cordada'), ahora: () => new Date(2026, 11, 2) }).contar();
  assert.equal(c.total, 0);
  assert.deepEqual(c.semanas, {});
});

test('los meses van por la hora del ordenador', () => {
  assert.equal(claveMes(new Date(2026, 11, 1, 0, 30)), '2026-12');
  assert.equal(claveMes(new Date(2026, 10, 30, 23, 59)), '2026-11');
});

test('al mezclar el histórico, de cada periodo se queda la cifra mayor, y lo que no se entiende se ignora', () => {
  const previo = { s: { '2026-11-23': [500, 400], '2026-11-30': [10, 0] }, m: { '2026-11': [900, 800] } };
  const nuevo = { s: { '2026-11-23': [100, 90], '2026-11-30': [80, 70], 'basura': [1, 1], '2026-12-07': ['x'] }, m: { '2026-11': [950, 10], '2026-12': [-5, 0] } };
  assert.deepEqual(mezclarHistorial(previo, nuevo), {
    s: { '2026-11-23': [500, 400], '2026-11-30': [80, 70] },
    m: { '2026-11': [950, 10] },
  });
  assert.deepEqual(limpiarHistorial(null), { s: {}, m: {} });
  assert.deepEqual(limpiarHistorial({ s: [1, 2], m: 'x' }), { s: {}, m: {} });
  // La caché nunca pasa del total.
  assert.deepEqual(limpiarHistorial({ s: { '2026-11-30': [10, 50] } }).s['2026-11-30'], [10, 10]);
});

test('el histórico se queda con las semanas más recientes, para que el README no crezca sin fin', () => {
  const s = {};
  const d = new Date(2020, 0, 6);
  for (let i = 0; i < MAX_SEMANAS + 10; i++) {
    s[claveSemana(d)] = [i + 1, 0];
    d.setDate(d.getDate() + 7);
  }
  const r = mezclarHistorial({}, { s });
  const claves = Object.keys(r.s);
  assert.equal(claves.length, MAX_SEMANAS);
  assert.equal(claves[0], Object.keys(s).sort()[10]);
});

test('tus tokens se cuentan cada 5 minutos y en segundo plano, y solo se publican si cambian', async () => {
  let ahora = new Date(2026, 11, 2, 9).getTime();
  let total = 500;
  let cuentas = 0;
  const publicadas = [];
  const almacen = {
    datos: async () => ({
      yo: { login: 'a' }, personas: [{ login: 'a', tokens: null }, { login: 'b', tokens: { total: 7, cache: 1 } }],
      historialTokens: { a: { s: { '2026-11-23': [300, 0] }, m: {} }, b: { s: { '2026-11-30': [7, 1] }, m: {} } },
    }),
    publicarTokens: async (c) => { publicadas.push(c.total); },
  };
  const s = new AlmacenConSesion({
    config: {}, leerToken: () => 't', nuevo: () => almacen, ahora: () => ahora,
    contador: {
      contar: async () => {
        cuentas++;
        return { semana: 'x', total, cacheLeida: 100, semanas: { '2026-11-23': [200, 0], '2026-11-30': [total, 100] }, meses: { '2026-12': [total, 100] } };
      },
    },
  });
  const minutos = (n) => { ahora += n * 60 * 1000; };
  const vuelta = () => new Promise((r) => setImmediate(r));
  let d = await s.datos();
  assert.equal(d.personas[0].tokens, null); // la primera carga no espera a la cuenta
  await vuelta();
  d = await s.datos();
  assert.deepEqual(d.personas[0].tokens, { total: 500, cache: 100 });
  assert.deepEqual(d.personas[1].tokens, { total: 7, cache: 1 });
  // Tu histórico, mezclado con lo publicado (la semana del 23, la mayor); el de los demás, tal cual.
  assert.deepEqual(d.historialTokens.a, { s: { '2026-11-23': [300, 0], '2026-11-30': [500, 100] }, m: { '2026-12': [500, 100] } });
  assert.deepEqual(d.historialTokens.b.s, { '2026-11-30': [7, 1] });
  total = 900;
  minutos(1); // una sincronización al minuto: no se vuelve a contar
  d = await s.datos();
  await vuelta();
  assert.equal(d.personas[0].tokens.total, 500);
  assert.equal(cuentas, 1);
  minutos(4); // a los 5 minutos, sí
  await s.datos();
  await vuelta();
  d = await s.datos();
  assert.equal(d.personas[0].tokens.total, 900);
  minutos(5); // la misma cifra: se cuenta, pero no se vuelve a publicar
  await s.datos();
  await vuelta();
  assert.equal(cuentas, 3);
  assert.deepEqual(publicadas, [500, 900]);
});

test('si contar falla, el tablero carga igual, sin tu cifra', async () => {
  const s = new AlmacenConSesion({
    config: {}, leerToken: () => 't', ahora: () => 0,
    nuevo: () => ({ datos: async () => ({ yo: { login: 'a' }, personas: [{ login: 'a', tokens: null }] }), publicarTokens: async () => { throw new Error('no'); } }),
    contador: { contar: async () => { throw new Error('disco'); } },
  });
  const original = console.error;
  console.error = () => {};
  try {
    await s.datos();
    await new Promise((r) => setImmediate(r));
    const d = await s.datos();
    assert.equal(d.personas[0].tokens, null);
  } finally {
    console.error = original;
  }
});

test('solo se cuentan con "tokens": true, y nunca con CORDADA_SIN_TOKENS=1', () => {
  const crear = () => 'contador';
  assert.equal(contadorDe({ tokens: true }, {}, crear), 'contador');
  assert.equal(contadorDe({ tokens: true }, { CORDADA_SIN_TOKENS: '1' }, crear), null);
  for (const tokens of [undefined, null, false, 'true', 'false', 1]) assert.equal(contadorDe({ tokens }, {}, crear), null, String(tokens));
});

test('sin contador no se cuenta ni se publica nada', async () => {
  const s = new AlmacenConSesion({
    config: {}, leerToken: () => 't',
    nuevo: () => ({ datos: async () => ({ yo: { login: 'a' }, personas: [{ login: 'a', tokens: null }] }), publicarTokens: async () => { throw new Error('no'); } }),
  });
  const d = await s.datos();
  assert.equal(d.personas[0].tokens, null);
});

const PC = 'aaaaaaaaaaaa';
const PORTATIL = 'bbbbbbbbbbbb';
const cuentaDe = (equipo, t) => ({ equipo, semana: '2026-12-28', total: t, cacheLeida: 0, semanas: { '2026-12-21': [300, 200], '2026-12-28': [t, 0] }, meses: { '2026-12': [300 + t, 200] } });

test('los tokens de tus ordenadores se suman, y publicar dos veces no los duplica', () => {
  const a = juntarEquipos({}, {}, cuentaDe(PC, 10));
  const b = juntarEquipos(a.historial, a.equipos, cuentaDe(PORTATIL, 5));
  assert.deepEqual(b.historial, { s: { '2026-12-21': [600, 400], '2026-12-28': [15, 0] }, m: { '2026-12': [615, 400] } });
  assert.deepEqual(b.semana, { total: 15, cache: 0 });
  const otra = juntarEquipos(b.historial, b.equipos, cuentaDe(PORTATIL, 5));
  assert.deepEqual(otra, b);
  assert.equal(juntarEquipos(b.historial, b.equipos, cuentaDe(PC, 20)).semana.total, 25);
});

test('lo que ya sumaba una semana no se cuenta dos veces cuando publica el otro ordenador', () => {
  const previo = { s: { '2026-12-21': [440, 0] }, m: {} }; // 300 de este ordenador y 140 del otro
  const a = juntarEquipos(previo, {}, cuentaDe(PC, 10));
  assert.equal(a.historial.s['2026-12-21'][0], 440);
  const portatil = { ...cuentaDe(PORTATIL, 0), semanas: { '2026-12-21': [140, 0] } };
  assert.equal(juntarEquipos(a.historial, a.equipos, portatil).historial.s['2026-12-21'][0], 440);
});

test('sin identificador, o con equipos ilegibles, se cuenta como antes', () => {
  const r = juntarEquipos({}, { x: 'mal', [PC]: null }, cuentaDe(null, 10));
  assert.deepEqual(r.equipos, { [PC]: { s: {}, m: {} } });
  assert.equal(r.semana.total, 10);
  assert.equal(r.historial.s['2026-12-21'][0], 300);
});

test('el identificador del ordenador se crea una vez; si el archivo está roto, no se inventa otro', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordada-equipo-'));
  const original = console.error;
  console.error = () => {};
  try {
    const f = path.join(dir, 'c', 'equipo');
    const id = idEquipo(f);
    assert.match(id, /^[0-9a-f]{12}$/);
    assert.equal(idEquipo(f), id);
    assert.deepEqual(fs.readdirSync(path.dirname(f)), ['equipo']);
    fs.writeFileSync(f, '');
    assert.equal(idEquipo(f), null);
    assert.equal(fs.readFileSync(f, 'utf8'), '');
  } finally {
    console.error = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tu cabecera suma lo del otro ordenador, y sin gasto esta semana se publica lo de la pasada', async () => {
  const publicadas = [];
  const s = new AlmacenConSesion({
    config: {}, leerToken: () => 't', ahora: () => 0,
    contador: { contar: async () => cuentaDe(PC, 0) },
    nuevo: () => ({
      datos: async () => ({ yo: { login: 'a' }, personas: [{ login: 'a', tokens: null }], historialTokens: {}, tokensEquipos: { [PORTATIL]: { s: { '2026-12-28': [7, 1] }, m: {} } } }),
      publicarTokens: async (c) => { publicadas.push(c.equipo); },
    }),
  });
  await s.datos();
  await new Promise((r) => setImmediate(r));
  const d = await s.datos();
  assert.deepEqual(publicadas, [PC]);
  assert.deepEqual(d.personas[0].tokens, { total: 7, cache: 1 });
  assert.equal(d.historialTokens.a.s['2026-12-21'][0], 300);
});
