'use strict';

// El setup entero contra un GitHub de mentira que sigue las reglas del de verdad: al cambiar las opciones de un campo se
// sustituye la lista entera (la que llega sin su id es nueva), y un campo de opciones no se puede crear vacío.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main } = require('../scripts/setup');
const { ESTADOS, CAMPOS } = require('../lib/campos');

const ORIGEN = () => ({ org: 'mi-equipo', repo: 'cordada-equipo' });

function falsoGitHub(cambios = {}) {
  const g = { miembro: true, privado: true, personal: false, permiso: true, cortarEn: null, perderEn: null, tableros: [], escrituras: [], ...cambios };
  let n = 0;
  const conIds = (lista) => lista.map((o) => ({ id: o.id || `o${++n}`, name: o.name, color: o.color, description: o.description || '' }));
  const campo = (id) => g.tableros.flatMap((t) => t.campos).find((c) => c.id === id);
  const lecturas = {
    Org: () => (g.personal ? null : {
      id: 'O', login: 'Mi-Equipo', viewerIsAMember: g.miembro,
      repository: { id: 'R', nameWithOwner: 'Mi-Equipo/cordada-equipo', isPrivate: g.privado },
    }),
    Proyecto: ({ num }) => {
      const t = g.tableros.find((x) => x.number === num);
      return { projectV2: t ? { ...t, repositories: { nodes: t.repos }, fields: { nodes: t.campos } } : null };
    },
  };
  const escrituras = {
    CrearProyecto: ({ titulo }) => {
      const numero = g.tableros.length + 7;
      const deSerie = conIds([{ name: 'Todo', color: 'GREEN' }, { name: 'In Progress', color: 'YELLOW' }, { name: 'Done', color: 'PURPLE' }]);
      const t = { id: `P${numero}`, number: numero, url: `https://github.com/orgs/Mi-Equipo/projects/${numero}`, title: titulo, repos: [],
        campos: [{ id: 'F_titulo', name: 'Title', dataType: 'TITLE' }, { id: 'F_estado', name: 'Status', dataType: 'SINGLE_SELECT', options: deSerie }] };
      g.tableros.push(t);
      return { createProjectV2: { projectV2: t } };
    },
    Opciones: (v) => { campo(v.campo).options = conIds(v.opciones); return { updateProjectV2Field: { projectV2Field: campo(v.campo) } }; },
    CrearCampo: (v) => {
      assert.ok(v.tipo !== 'SINGLE_SELECT' || v.opciones.length > 0, 'GitHub no crea un campo de opciones vacío');
      const c = { id: `F${++n}`, name: v.nombre, dataType: v.tipo, ...(v.opciones ? { options: conIds(v.opciones) } : {}) };
      g.tableros.find((t) => t.id === v.proyecto).campos.push(c);
      return { createProjectV2Field: { projectV2Field: c } };
    },
    Enlazar: (v) => { g.tableros.find((t) => t.id === v.proyecto).repos.push({ id: v.repo }); return { linkProjectV2ToRepository: { repository: { id: v.repo } } }; },
  };
  g.fetch = async (_url, { body }) => {
    const { query, variables } = JSON.parse(body);
    const nombre = query.match(/(?:query|mutation)\s+(\w+)/)[1];
    const responder = (json) => ({ status: 200, ok: true, json: async () => json });
    if (lecturas[nombre]) {
      const organization = lecturas[nombre](variables);
      return responder({ data: { organization }, ...(organization ? {} : { errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to an Organization' }] }) });
    }
    if (!g.permiso) return responder({ errors: [{ type: 'INSUFFICIENT_SCOPES', message: 'Your token has not been granted the required scopes' }] });
    g.escrituras.push(nombre);
    if (g.escrituras.length === g.cortarEn) throw new TypeError('fetch failed'); // no llega a GitHub
    const data = escrituras[nombre](variables);
    if (g.escrituras.length === g.perderEn) throw new TypeError('fetch failed'); // llega y se aplica, pero se pierde la respuesta
    return responder({ data });
  };
  return g;
}

// Un hub.config.json como el del repo, y el setup contra ese GitHub, sin escribir en la consola.
function montar(t, g) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordada-setup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ruta = path.join(dir, 'hub.config.json');
  fs.writeFileSync(ruta, JSON.stringify({ org: null, proyecto: null, repoGeneral: 'cordada', tokens: false, equipo: {} }));
  const setup = async (opciones = {}) => {
    const antes = { fetch: global.fetch, log: console.log };
    global.fetch = g.fetch;
    console.log = () => {};
    try {
      await main({ ruta, token: 't', origen: ORIGEN, ...opciones });
    } finally {
      global.fetch = antes.fetch;
      console.log = antes.log;
    }
  };
  const poner = (cambios) => fs.writeFileSync(ruta, JSON.stringify({ ...JSON.parse(fs.readFileSync(ruta, 'utf8')), ...cambios }));
  return { setup, poner, texto: () => fs.readFileSync(ruta, 'utf8'), config: () => JSON.parse(fs.readFileSync(ruta, 'utf8')) };
}

function comprobarTablero(g) {
  assert.equal(g.tableros.length, 1, 'un solo tablero');
  const [t] = g.tableros;
  const estado = t.campos.find((c) => c.name === 'Status');
  assert.deepEqual(estado.options.map((o) => o.name), ESTADOS.map((e) => e.nombre));
  assert.deepEqual([1, 2, 4].map((i) => estado.options[i].id), ['o1', 'o2', 'o3'], 'los estados de serie conservan su id');
  for (const def of CAMPOS) {
    const suyos = t.campos.filter((c) => c.name === def.nombre);
    assert.equal(suyos.length, 1, `${def.nombre}, una vez`);
    if (def.opciones) for (const o of def.opciones) assert.ok(suyos[0].options.some((x) => x.name === o.nombre), `${def.nombre}: ${o.nombre}`);
  }
  assert.deepEqual(t.repos, [{ id: 'R' }]);
}

test('de cero: crea el tablero entero y deja hub.config.json listo; repetirlo no escribe nada', async (t) => {
  const g = falsoGitHub();
  const m = montar(t, g);
  await m.setup();
  comprobarTablero(g);
  const c = m.config();
  assert.deepEqual([c.org, c.repoGeneral, c.proyecto, c.tokens], ['Mi-Equipo', 'cordada-equipo', 7, false]);

  const clientes = g.tableros[0].campos.find((x) => x.name === 'Cliente').options;
  clientes.push({ id: 'suyo', name: 'Un cliente del equipo', color: 'PINK', description: '' });
  const foto = JSON.stringify(g.tableros);
  g.escrituras.length = 0;
  await m.setup();
  assert.deepEqual(g.escrituras, []);
  assert.equal(JSON.stringify(g.tableros), foto);
});

test('si se corta a medias, repetirlo lo termina sin duplicar nada', async (t) => {
  const entero = falsoGitHub();
  await montar(t, entero).setup();
  for (const corte of ['cortarEn', 'perderEn']) {
    // Perder la respuesta justo al crear el tablero es otro caso: el de la prueba siguiente.
    for (let i = corte === 'perderEn' ? 2 : 1; i <= entero.escrituras.length; i++) {
      const g = falsoGitHub({ [corte]: i });
      const m = montar(t, g);
      await assert.rejects(m.setup(), /No hay conexión/, `${corte} ${i}`);
      g[corte] = null;
      await m.setup();
      comprobarTablero(g);
    }
  }
});

test('si se pierde la respuesta al crear el tablero, dice dónde mirarlo, y con su número se termina ese mismo', async (t) => {
  const g = falsoGitHub({ perderEn: 1 });
  const m = montar(t, g);
  await assert.rejects(m.setup(), /github\.com\/orgs\/Mi-Equipo\/projects.*"proyecto"/);
  assert.equal(g.tableros.length, 1, 'GitHub sí lo creó');
  g.perderEn = null;
  m.poner({ proyecto: g.tableros[0].number });
  await m.setup();
  comprobarTablero(g);
});

test('sin el permiso de tableros lo dice, y al darlo se termina', async (t) => {
  const g = falsoGitHub({ permiso: false });
  const m = montar(t, g);
  await assert.rejects(m.setup(), (e) => e.codigo === 'sin-permiso-proyectos');
  g.permiso = true;
  await m.setup();
  comprobarTablero(g);
});

test('donde no debe montarse, lo explica y no escribe nada, ni en GitHub ni en hub.config.json', async (t) => {
  const casos = [
    ['la organización es de otros (p. ej. un clon del repo original)', { miembro: false }, {}, /no está en la organización Mi-Equipo/],
    ['es una cuenta personal', { personal: true }, {}, /no una cuenta personal/],
    ['el repo de las tareas es público', { privado: false }, {}, /es público/],
    ['no hay remoto', {}, { origen: () => null }, /No sé cuál es tu organización/],
    ['no hay sesión', {}, { token: null }, /gh auth login/],
  ];
  for (const [nombre, github, opciones, mensaje] of casos) {
    const g = falsoGitHub(github);
    const m = montar(t, g);
    const antes = m.texto();
    await assert.rejects(m.setup(opciones), mensaje, nombre);
    assert.deepEqual(g.escrituras, [], nombre);
    assert.equal(m.texto(), antes, nombre);
  }
});

test('un repo público a propósito, con su opción, sí', async (t) => {
  const g = falsoGitHub({ privado: false });
  await montar(t, g).setup({ repoPublico: true });
  comprobarTablero(g);
});
