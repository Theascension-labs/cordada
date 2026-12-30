'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AlmacenGitHub, normalizarItem, leerCampos } = require('../lib/github');

// Un GitHub de mentira: responde por nombre de operación y apunta el orden en que se llaman.
function falsoGitHub({ estado = 'o5', abierta = false, tipo = 'ISSUE', releerSinCliente = false, fallaAnadir = false, readme = '' } = {}) {
  const ops = [];
  const s = { estado, abierta, readme, sinListar: false, quitada: false, itemFalla: false, ponerFalla: false, cerrarFalla: 0, laCierraGitHub: false, movio: [], alMirar: () => {} };
  const cambioDe = (login, tablero = 'P') => ({ actor: { login }, project: { id: tablero } });
  // El automatismo «lo cerrado pasa a Hecho», que llega tarde y deja la issue como esté.
  s.llegaElAutomatismo = () => { s.estado = 'o5'; s.movio.push(cambioDe('github-project-automation')); };
  s.laTermina = (login) => { s.estado = 'o5'; s.movio.push(cambioDe(login)); };
  s.otroTablero = () => s.movio.push(cambioDe('github-project-automation', 'OTRO'));
  const campos = [
    { id: 'F_st', name: 'Status', dataType: 'SINGLE_SELECT', options: [
      { id: 'o1', name: 'Bandeja', color: 'YELLOW', description: '' },
      { id: 'o2', name: 'Por hacer', color: 'GRAY', description: '' },
      { id: 'o3', name: 'En curso', color: 'BLUE', description: '' },
      { id: 'o4', name: 'En revisión', color: 'ORANGE', description: '' },
      { id: 'o5', name: 'Hecho', color: 'GREEN', description: '' },
    ] },
    { id: 'F_cl', name: 'Cliente', dataType: 'SINGLE_SELECT', options: [
      { id: 'c1', name: 'Café Norte', color: 'BLUE', description: '' },
      { id: 'c2', name: 'Gimnasio Atlas', color: 'GREEN', description: 'app' },
    ] },
    { id: 'F_fe', name: 'Fecha límite', dataType: 'DATE' },
    { id: 'F_title', name: 'Title', dataType: 'TITLE' },
  ];
  const item = () => ({
    id: 'PVTI_1', isArchived: false, type: tipo,
    fieldValues: { nodes: [{ optionId: s.estado, field: { id: 'F_st' } }, { date: '2026-12-08', field: { id: 'F_fe' } }, {}] },
    content: {
      id: 'I_1', number: 7, title: 'Tarea', body: '', url: 'https://github.com/o/r/issues/7',
      createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', closedAt: null,
      issueState: s.abierta ? 'OPEN' : 'CLOSED', author: { login: 'a' }, repository: { nameWithOwner: 'o/r' },
      assignees: { nodes: [{ login: 'a' }] }, comments: { totalCount: 2 },
    },
  });
  const respuestas = {
    Meta: () => ({
      viewer: { login: 'a', name: null, avatarUrl: null },
      organization: {
        id: 'O', login: 'o',
        membersWithRole: { nodes: [{ id: 'U_a', login: 'a', name: null, avatarUrl: null }] },
        repositories: { nodes: [{
          id: 'R', name: 'r', nameWithOwner: 'o/r', description: null, url: 'https://github.com/o/r', isPrivate: true,
          isArchived: false, pushedAt: null, issues: { totalCount: 0 }, pullRequests: { totalCount: 0 }, defaultBranchRef: null,
        }] },
        projectV2: { id: 'P', title: 'Tareas', url: 'u', readme: s.readme, fields: { nodes: campos } },
      },
    }),
    Items: () => ({ organization: { projectV2: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: s.sinListar ? [] : [item()] } } } }),
    Item: () => (s.itemFalla ? { __error: 'Something went wrong' } : { node: s.quitada ? null : item() }),
    LeerApodos: () => ({ viewer: { login: 'a' }, node: { readme: s.readme } }),
    GuardarApodos: (v) => { s.readme = v.readme; return { updateProjectV2: { projectV2: { id: 'P' } } }; },
    PonerValor: (v) => {
      if (s.ponerFalla) return { __error: 'Something went wrong' };
      if (v.campo === 'F_st') { s.estado = v.valor.singleSelectOptionId; s.movio.push(cambioDe('a')); }
      return { updateProjectV2ItemFieldValue: { projectV2Item: { id: 'PVTI_1' } } };
    },
    QuienMovio: async () => {
      const nodes = [...s.movio];
      await s.alMirar();
      return { node: { timelineItems: { nodes } } };
    },
    Cerrar: () => {
      if (s.cerrarFalla > 0) {
        s.cerrarFalla--;
        if (s.laCierraGitHub) s.abierta = false;
        return { __error: 'Could not close the issue.' };
      }
      s.abierta = false;
      return { closeIssue: { issue: { id: 'I_1' } } };
    },
    Reabrir: () => { s.abierta = true; return { reopenIssue: { issue: { id: 'I_1' } } }; },
    EditarIssue: () => ({ updateIssue: { issue: { id: 'I_1' } } }),
    Campos: () => ({ node: { fields: { nodes: releerSinCliente ? campos.filter((c) => c.id !== 'F_cl') : campos } } }),
    CrearIssue: () => ({ createIssue: { issue: { id: 'I_9', number: 9, url: 'https://github.com/o/r/issues/9' } } }),
    Anadir: () => (fallaAnadir ? { __error: 'Resource not accessible by integration' } : { addProjectV2ItemById: { item: { id: 'PVTI_1' } } }),
    Opciones: (v) => ({
      updateProjectV2Field: { projectV2Field: { id: 'F_cl', options: v.opciones.map((o, i) => ({ id: o.id || `nuevo${i}`, name: o.name, color: o.color, description: o.description })) } },
    }),
  };
  const fetchFalso = async (_url, init) => {
    // La API REST (la lista de releases de los adjuntos, para el clip de las tarjetas): ninguna.
    if (!String(_url).endsWith('/graphql')) return { status: 200, ok: true, json: async () => [] };
    const { query, variables } = JSON.parse(init.body);
    const nombre = query.match(/(?:query|mutation)\s+(\w+)/)[1];
    ops.push({ nombre, variables });
    if (!respuestas[nombre]) throw new Error(`operación inesperada: ${nombre}`);
    const data = await respuestas[nombre](variables);
    if (data && data.__error) return { status: 200, ok: true, json: async () => ({ data: null, errors: [{ type: 'FORBIDDEN', message: data.__error }] }) };
    return { status: 200, ok: true, json: async () => ({ data }) };
  };
  return { ops, s, fetchFalso };
}

function conFetch(fetchFalso, fn) {
  return async () => {
    const original = global.fetch;
    global.fetch = fetchFalso;
    try {
      await fn();
    } finally {
      global.fetch = original;
    }
  };
}

const config = { org: 'o', proyecto: 1, repoGeneral: 'r', tokens: true, equipo: { a: { apodo: 'NORA', color: 'flare' } } };
const mutaciones = (ops) => ops.map((o) => o.nombre).filter((n) => !['Meta', 'Items', 'Item', 'Campos', 'LeerApodos', 'QuienMovio'].includes(n));

{
  const g = falsoGitHub({ estado: 'o5', abierta: false });
  test('sacar de Hecho una issue cerrada: primero se reabre, después se pone el estado', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    const t = await almacen.actualizar('PVTI_1', { estado: 'o3' });
    assert.deepEqual(mutaciones(g.ops), ['Reabrir', 'PonerValor']);
    assert.equal(t.abierta, true);
    assert.equal(t.estado, 'o3');
  }));
}

{
  const g = falsoGitHub({ estado: 'o3', abierta: true });
  test('pasar a Hecho una issue abierta: primero el estado, después se cierra', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    const t = await almacen.actualizar('PVTI_1', { estado: 'o5' });
    assert.deepEqual(mutaciones(g.ops), ['PonerValor', 'Cerrar']);
    assert.equal(t.abierta, false);
  }));
}

{
  const g = falsoGitHub({ estado: 'o3', abierta: true });
  test('añadir un cliente manda todas las opciones existentes con su id, y la nueva al final', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    const nueva = await almacen.anadirCliente('  Marina   Estudio ');
    const envio = g.ops.find((o) => o.nombre === 'Opciones').variables;
    assert.equal(envio.campo, 'F_cl');
    assert.deepEqual(envio.opciones.map((o) => o.id), ['c1', 'c2', undefined]);
    assert.equal(envio.opciones[1].description, 'app');
    assert.equal(envio.opciones[2].name, 'Marina Estudio');
    assert.equal(nueva.nombre, 'Marina Estudio');
    await assert.rejects(almacen.anadirCliente('café norte'), /ya está/);
  }));
}

{
  const g = falsoGitHub();
  test('no se puede asignar a alguien de fuera de la organización', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await assert.rejects(almacen.actualizar('PVTI_1', { asignados: ['intruso'] }), /no está en la organización/);
    assert.deepEqual(mutaciones(g.ops), []);
  }));
}

{
  const g = falsoGitHub({ releerSinCliente: true });
  test('si al releer no aparece el campo Cliente, no se manda ninguna lista (borraría a todos)', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await assert.rejects(almacen.anadirCliente('Nuevo'), /No he podido leer/);
    assert.deepEqual(mutaciones(g.ops), []);
  }));
}

{
  const g = falsoGitHub({ estado: 'o5', abierta: false });
  test('una opción que no existe se rechaza antes de reabrir nada', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await assert.rejects(almacen.actualizar('PVTI_1', { estado: 'o3', cliente: 'no-existe' }), /ya no existe/);
    assert.deepEqual(mutaciones(g.ops), []);
  }));
}

{
  const g = falsoGitHub({ fallaAnadir: true });
  test('si la issue se crea pero no entra en el tablero, el error dice cuál es', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await assert.rejects(almacen.crear({ titulo: 'Algo', repo: 'r' }), (e) => {
      assert.match(e.message, /#9 se ha creado en r/);
      assert.equal(e.codigo, 'creada-a-medias');
      return true;
    });
  }));
}

// GitHub tarda unos segundos en listar en el tablero lo recién creado.
{
  const g = falsoGitHub({ estado: 'o1', abierta: true });
  const ids = async (almacen) => (await almacen.datos()).tareas.map((t) => t.id);
  test('una tarea recién creada no desaparece mientras GitHub no la lista, ni sale dos veces cuando ya la lista', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    g.s.sinListar = true;
    assert.deepEqual(await ids(almacen), []);
    await almacen.crear({ titulo: 'Algo', repo: 'r' });
    assert.deepEqual(await ids(almacen), ['PVTI_1']);
    g.s.sinListar = false;
    assert.deepEqual(await ids(almacen), ['PVTI_1']);
    // Otra copia de GitHub puede ir por detrás de la que respondió antes.
    g.s.sinListar = true;
    assert.deepEqual(await ids(almacen), ['PVTI_1']);
  }));
}

{
  const g = falsoGitHub({ estado: 'o1', abierta: true });
  test('una recién creada que alguien quita del tablero no vuelve, y pasado un rato manda la lista', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await almacen.crear({ titulo: 'Algo', repo: 'r' });
    g.s.sinListar = true;
    g.s.quitada = true;
    assert.deepEqual((await almacen.datos()).tareas, []);
    g.s.quitada = false;
    for (const id of almacen.recientes.keys()) almacen.recientes.set(id, Date.now() - 11 * 60 * 1000);
    assert.deepEqual((await almacen.datos()).tareas, []);
  }));
}

{
  const g = falsoGitHub({ estado: 'o1', abierta: true });
  test('si la recién creada no se puede leer, falla la lectura entera: la pantalla conserva lo que tenía', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await almacen.crear({ titulo: 'Algo', repo: 'r' });
    g.s.sinListar = true;
    g.s.itemFalla = true;
    await assert.rejects(almacen.datos(), /Something went wrong/);
  }));
}

// El automatismo de GitHub que pasa lo cerrado a Hecho llega segundos después, aunque la tarea ya se haya reabierto.
{
  const g = falsoGitHub({ estado: 'o5', abierta: false });
  const leer = async (almacen) => (await almacen.datos()).tareas[0];
  test('deshacer un «Hecho» aguanta el automatismo tardío de GitHub', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await almacen.actualizar('PVTI_1', { estado: 'o4' });
    g.s.llegaElAutomatismo();
    assert.equal((await leer(almacen)).estado, 'o4');
    assert.equal(g.s.estado, 'o4', 'también en GitHub, no solo en la pantalla');
    // Si entre medias se mueve otra vez, vale el último estado elegido.
    await almacen.actualizar('PVTI_1', { estado: 'o3' });
    g.s.llegaElAutomatismo();
    assert.equal((await leer(almacen)).estado, 'o3');
    // Un commit que cierra la issue también la pasa a Hecho con el automatismo: cerrada, no se toca.
    g.s.llegaElAutomatismo();
    g.s.abierta = false;
    assert.equal((await leer(almacen)).estado, 'o5');
  }));
}

{
  const g = falsoGitHub({ estado: 'o5', abierta: true });
  test('una tarea en Hecho con la issue abierta que nadie ha sacado de ahí se queda como está', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    assert.equal((await almacen.datos()).tareas[0].estado, 'o5');
    assert.deepEqual(mutaciones(g.ops), []);
  }));
}

{
  const g = falsoGitHub({ estado: 'o5', abierta: false });
  test('si la corrección no se puede guardar, el tablero carga con lo que dice GitHub y lo intenta otra vez', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await almacen.actualizar('PVTI_1', { estado: 'o4' });
    g.s.llegaElAutomatismo();
    g.s.ponerFalla = true;
    assert.equal((await almacen.datos()).tareas[0].estado, 'o5');
    g.s.ponerFalla = false;
    assert.equal((await almacen.datos()).tareas[0].estado, 'o4');
  }));
}

{
  const g = falsoGitHub({ estado: 'o5', abierta: false });
  test('el servidor lo corrige solo, aunque la pantalla no vuelva a preguntar, y después lo olvida', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config, mirar: [0.02, 0.06, 0.1] });
    await almacen.actualizar('PVTI_1', { estado: 'o4' });
    g.s.llegaElAutomatismo();
    g.s.itemFalla = true; // y GitHub falla en la primera comprobación
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(g.s.estado, 'o5');
    g.s.itemFalla = false;
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(g.s.estado, 'o4');
    // Pasada la última comprobación, manda el tablero.
    g.s.llegaElAutomatismo();
    assert.equal((await almacen.datos()).tareas[0].estado, 'o5');
    assert.equal(almacen.sacadas.size, 0);
  }));
}

// Quien la termina de verdad después del deshacer manda, aunque la app mire antes de que GitHub cierre la issue.
for (const [caso, termina] of [
  ['una persona, en el tablero de GitHub', (s) => s.laTermina('b')],
  ['una persona, y el automatismo actuó en otro tablero', (s) => { s.laTermina('b'); s.otroTablero(); }],
  ['quien deshizo, justo mientras la app mira', (s, almacen) => { s.llegaElAutomatismo(); s.alMirar = () => almacen.actualizar('PVTI_1', { estado: 'o5' }); }],
]) {
  const g = falsoGitHub({ estado: 'o5', abierta: false });
  test(`tras deshacer un «Hecho», se respeta si la termina ${caso}`, conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await almacen.actualizar('PVTI_1', { estado: 'o4' });
    termina(g.s, almacen);
    assert.equal((await almacen.datos()).tareas[0].estado, 'o5');
    assert.equal(g.s.estado, 'o5');
  }));
}

// Al pasar a Hecho, GitHub cierra la issue por su cuenta a la vez que la app, y al segundo le responde con un error.
for (const [caso, falla, laCierraGitHub, cierres] of [
  ['GitHub la está cerrando a la vez: no es un error', 1, true, 1],
  ['GitHub falla una vez y sigue abierta: se intenta otra', 1, false, 2],
]) {
  const g = falsoGitHub({ estado: 'o3', abierta: true });
  test(`pasar a Hecho, ${caso}`, conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    Object.assign(g.s, { cerrarFalla: falla, laCierraGitHub });
    const t = await almacen.actualizar('PVTI_1', { estado: 'o5' });
    assert.deepEqual([t.estado, t.abierta], ['o5', false]);
    assert.equal(g.ops.filter((o) => o.nombre === 'Cerrar').length, cierres);
  }));
}

{
  const g = falsoGitHub({ estado: 'o3', abierta: true });
  test('pasar a Hecho, si GitHub no la cierra de ninguna manera, da el error', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    g.s.cerrarFalla = 9;
    await assert.rejects(almacen.actualizar('PVTI_1', { estado: 'o5' }), /Could not close the issue/);
  }));
}

test('normalizarItem lee estado y fecha, ignora valores sin campo y descarta archivadas', () => {
  const campos = leerCampos([
    { id: 'F_st', name: 'Status', options: [{ id: 'o1', name: 'Bandeja', color: 'YELLOW', description: '' }] },
    { id: 'F_fe', name: 'Fecha límite', dataType: 'DATE' },
  ]);
  const nodo = {
    id: 'PVTI', isArchived: false, type: 'DRAFT_ISSUE',
    fieldValues: { nodes: [{ optionId: 'o1', field: { id: 'F_st' } }, { date: '2026-12-08T00:00:00Z', field: { id: 'F_fe' } }, {}] },
    content: { id: 'DI', title: 'Borrador', body: null, createdAt: 'x', updatedAt: 'y', creator: { login: 'a' }, assignees: { nodes: [] } },
  };
  const t = normalizarItem(nodo, campos);
  assert.equal(t.clase, 'borrador');
  assert.equal(t.estado, 'o1');
  assert.equal(t.fecha, '2026-12-08');
  assert.equal(t.autor, 'a');
  assert.equal(t.abierta, true);
  assert.equal(normalizarItem({ ...nodo, isArchived: true }, campos), null);
  assert.equal(normalizarItem({ ...nodo, content: null }, campos), null);
});

test('normalizarItem guarda por qué se cerró una issue, para que el Historial deje fuera lo que no se hizo', () => {
  const campos = leerCampos([{ id: 'F_st', name: 'Status', options: [{ id: 'o5', name: 'Hecho', color: 'GREEN', description: '' }] }]);
  const issue = (stateReason) => normalizarItem({
    id: 'PVTI', isArchived: false, type: 'ISSUE', fieldValues: { nodes: [{ optionId: 'o5', field: { id: 'F_st' } }] },
    content: { id: 'I', number: 23, title: 'T', url: 'u', issueState: 'CLOSED', stateReason, closedAt: '2026-12-12T15:00:00Z',
      repository: { nameWithOwner: 'o/hub' }, assignees: { nodes: [{ login: 'ire' }] } },
  }, campos);
  assert.equal(issue('NOT_PLANNED').motivoCierre, 'NOT_PLANNED');
  assert.equal(issue('COMPLETED').motivoCierre, 'COMPLETED');
  assert.equal(issue(undefined).motivoCierre, null);
  const pr = (prState) => normalizarItem({
    id: 'PVTI2', isArchived: false, type: 'PULL_REQUEST', fieldValues: { nodes: [] },
    content: { id: 'P', number: 7, title: 'PR', url: 'u', prState, repository: { nameWithOwner: 'o/hub' }, assignees: { nodes: [] } },
  }, campos);
  assert.equal(pr('CLOSED').motivoCierre, 'SIN_FUSIONAR', 'un PR cerrado sin fusionar no se hizo');
  assert.equal(pr('MERGED').motivoCierre, null);
});

{
  const g = falsoGitHub({ readme: '# Tablero\n\n<!-- cordada:apodos {"b":"IRENE"} -->\n' });
  test('cambiar tu nombre: se guarda en el README del tablero, solo el tuyo, y conserva el de los demás', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    const r = await almacen.cambiarApodo('  El Bruno ');
    assert.deepEqual(r, { login: 'a', apodo: 'El Bruno', apodoDeSiempre: 'NORA' });
    assert.deepEqual(mutaciones(g.ops), ['GuardarApodos']);
    assert.match(g.s.readme, /^# Tablero/);
    assert.match(g.s.readme, /"b":"IRENE"/);
    assert.match(g.s.readme, /"a":"El Bruno"/);
    const d = await almacen.datos();
    assert.equal(d.personas.find((p) => p.login === 'a').apodo, 'El Bruno');
    const vuelta = await almacen.cambiarApodo('');
    assert.equal(vuelta.apodo, 'NORA');
    assert.doesNotMatch(g.s.readme, /"a":/);
    assert.match(g.s.readme, /"b":"IRENE"/);
  }));
}

{
  const g = falsoGitHub({ readme: '<!-- cordada:apodos {"b": -->' });
  test('si la línea de nombres está rota, no se escribe nada (borraría los de los demás)', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await assert.rejects(almacen.cambiarApodo('X'), /rota/);
    assert.deepEqual(mutaciones(g.ops), []);
  }));
}

{
  const { claveSemana } = require('../lib/tokens');
  const semana = claveSemana();
  const g = falsoGitHub({ readme: `# Tablero\n\n<!-- cordada:apodos {"b":"IRENE"} -->\n<!-- cordada:tokens {"b":{"s":"${semana}","t":42,"c":40},"c":{"s":"2000-01-03","t":9,"c":0}} -->\n` });
  test('publicar tus tokens solo toca los tuyos, y del tablero solo se leen los de esta semana', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await almacen.publicarTokens({ semana, total: 1000, cacheLeida: 900 });
    assert.deepEqual(mutaciones(g.ops), ['GuardarApodos']);
    assert.match(g.s.readme, /"b":"IRENE"/);
    const d = await almacen.datos();
    const por = Object.fromEntries(d.personas.map((p) => [p.login, p.tokens]));
    assert.deepEqual(por.a, { total: 1000, cache: 900 });
    assert.equal(g.s.readme.match(/cordada:tokens /g).length, 1);
  }));
}

{
  const { claveSemana } = require('../lib/tokens');
  const semana = claveSemana();
  const g = falsoGitHub({ readme: `<!-- cordada:tokens {"a":{"s":"${semana}","t":50,"c":40}} -->\n<!-- cordada:tokens-equipos {"a":{"aaaaaaaaaaaa":{"s":{"${semana}":[50,40]},"m":{}}}} -->\n` });
  test('con los tokens apagados no sale ninguna cifra, aunque el tablero guarde las de antes', conFetch(g.fetchFalso, async () => {
    for (const tokens of [false, undefined, 'true', 1]) {
      const d = await new AlmacenGitHub({ token: 't', config: { ...config, tokens } }).datos();
      assert.deepEqual([d.conTokens, d.personas[0].tokens, d.historialTokens, d.tokensEquipos], [false, null, {}, {}], String(tokens));
    }
    const d = await new AlmacenGitHub({ token: 't', config }).datos();
    assert.deepEqual([d.conTokens, d.personas[0].tokens], [true, { total: 50, cache: 40 }]);
  }));
}

{
  const { claveSemana } = require('../lib/tokens');
  const semana = claveSemana();
  const historial = { b: { s: { '2026-11-23': [5, 1] }, m: {} }, a: { s: { '2026-11-23': [800, 700] }, m: { '2026-11': [3000, 2000] } } };
  const g = falsoGitHub({ readme: `# Tablero\n\n<!-- cordada:tokens {"b":{"s":"${semana}","t":42,"c":40}} -->\n<!-- cordada:historial-tokens ${JSON.stringify(historial)} -->\n` });
  test('publicar tu histórico solo toca el tuyo, y de cada periodo se queda la cifra mayor', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await almacen.publicarTokens({
      semana, total: 1000, cacheLeida: 900,
      semanas: { '2026-11-23': [10, 0], [semana]: [1000, 900] }, // la del 23 ya no está entera en los registros
      meses: { '2026-11': [10, 0], '2026-12': [1000, 900] },
    });
    assert.deepEqual(mutaciones(g.ops), ['GuardarApodos']);
    assert.equal(g.s.readme.match(/cordada:historial-tokens /g).length, 1);
    const d = await almacen.datos();
    assert.deepEqual(d.historialTokens.a.s, { '2026-11-23': [800, 700], [semana]: [1000, 900] });
    assert.deepEqual(d.historialTokens.a.m, { '2026-11': [3000, 2000], '2026-12': [1000, 900] });
    // b aún no publica histórico (una Cordada de antes): su semana en curso sale de la línea `tokens`.
    assert.deepEqual(d.historialTokens.b.s, { '2026-11-23': [5, 1], [semana]: [42, 40] });
  }));
}

{
  const { claveSemana } = require('../lib/tokens');
  const semana = claveSemana();
  const g = falsoGitHub({ readme: `# Tablero\n\n<!-- cordada:tokens-equipos {"b":{"cccccccccccc":{"s":{"${semana}":[9,9]},"m":{}}}} -->\n` });
  test('dos ordenadores de la misma persona se publican sumados, sin tocar los de los demás', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    const de = (equipo, t) => ({ equipo, semana, total: t, cacheLeida: 0, semanas: { [semana]: [t, 0] }, meses: {} });
    await almacen.publicarTokens(de('aaaaaaaaaaaa', 100));
    await almacen.publicarTokens(de('bbbbbbbbbbbb', 40));
    await almacen.publicarTokens(de('aaaaaaaaaaaa', 110));
    const d = await almacen.datos();
    assert.deepEqual(d.personas.find((p) => p.login === 'a').tokens, { total: 150, cache: 0 });
    assert.deepEqual(d.historialTokens.a.s[semana], [150, 0]);
    assert.deepEqual(Object.keys(d.tokensEquipos), ['aaaaaaaaaaaa', 'bbbbbbbbbbbb']);
    assert.match(g.s.readme, /"b":\{"cccccccccccc"/);
    assert.equal(g.s.readme.match(/cordada:tokens-equipos /g).length, 1);
  }));
}

{
  const { claveSemana } = require('../lib/tokens');
  const semana = claveSemana();
  const g = falsoGitHub({ readme: `<!-- cordada:tokens {"a":{"s":"${semana}","t":50,"c":40}} -->\n` });
  test('un ordenador sin gasto esta semana no borra lo que publicó otro con una Cordada de antes', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await almacen.publicarTokens({ equipo: 'aaaaaaaaaaaa', semana, total: 0, cacheLeida: 0, semanas: { '2026-11-23': [5, 1] }, meses: {} });
    const d = await almacen.datos();
    assert.deepEqual(d.personas.find((p) => p.login === 'a').tokens, { total: 50, cache: 40 });
  }));
}

{
  const g = falsoGitHub({ readme: '<!-- cordada:tokens-equipos {"a": -->' });
  test('si la línea de los equipos está rota, no se publica nada y el tablero carga', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await assert.rejects(almacen.publicarTokens({ semana: 'x', total: 1, cacheLeida: 0 }), /rota/);
    assert.deepEqual(mutaciones(g.ops), []);
    assert.deepEqual((await almacen.datos()).tokensEquipos, {});
  }));
}

{
  const g = falsoGitHub({ readme: '<!-- cordada:historial-tokens {"a": -->' });
  test('si la línea del histórico está rota, no se publica nada y el tablero carga sin histórico', conFetch(g.fetchFalso, async () => {
    const almacen = new AlmacenGitHub({ token: 't', config });
    await assert.rejects(almacen.publicarTokens({ semana: 'x', total: 1, cacheLeida: 0, semanas: {}, meses: {} }), /rota/);
    assert.deepEqual(mutaciones(g.ops), []);
    const d = await almacen.datos();
    assert.deepEqual(d.historialTokens, {});
  }));
}
