'use strict';

// Almacén sobre GitHub: cada tarea es una issue de un repo de la organización, metida en el tablero
// (un Project de GitHub) que guarda estado, cliente, fase, prioridad, tipo y fecha límite.

const { CAMPOS, NOMBRES_ESTADO, PALETA, planificarOpciones, esHecho, mismoNombre, motivoRechazo, completarCambios } = require('./campos');
const { vencidas, yaRecordado, textoRecordatorio } = require('./recordatorios');
const { leerBloque, escribirBloque, leerApodos, leerApodosSinFallar, escribirApodos, limpiarApodo, ApodosIlegibles } = require('./apodos');
const { claveSemana, juntarEquipos, limpiarHistorial, mezclarHistorial } = require('./tokens');

const API = 'https://api.github.com/graphql';

class ErrorHub extends Error {
  constructor(mensaje, status = 500, codigo = null) {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
  }
}

async function gql(token, query, variables = {}, { permitirNoEncontrado = false } = {}) {
  let r;
  try {
    r = await fetch(API, {
      method: 'POST',
      headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'cordada' },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new ErrorHub('No hay conexión con GitHub. Revisa internet y vuelve a intentarlo.', 503, 'sin-conexion');
  }
  if (r.status === 401) throw new ErrorHub('GitHub no reconoce tu sesión.', 401, 'sin-sesion');
  const datos = await r.json().catch(() => null);
  if (!datos) throw new ErrorHub(`GitHub respondió ${r.status} sin datos.`, 502);
  const errores = (datos.errors || []).filter((e) => !(permitirNoEncontrado && e.type === 'NOT_FOUND'));
  if (errores.length) {
    const e = errores[0];
    if (e.type === 'INSUFFICIENT_SCOPES') {
      throw new ErrorHub('Tu sesión de GitHub no tiene permiso para usar tableros.', 403, 'sin-permiso-proyectos');
    }
    throw new ErrorHub(`GitHub: ${e.message}`, 502, e.type || null);
  }
  return datos.data;
}

const VALORES_ITEM = `
  id isArchived type
  fieldValues(first: 20) {
    nodes {
      ... on ProjectV2ItemFieldSingleSelectValue { optionId updatedAt field { ... on ProjectV2FieldCommon { id } } }
      ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2FieldCommon { id } } }
    }
  }
  content {
    ... on Issue {
      id number title body url createdAt updatedAt closedAt issueState: state stateReason
      author { login } repository { nameWithOwner }
      assignees(first: 10) { nodes { login } }
      comments(last: 1) { totalCount nodes { author { login } createdAt body } }
    }
    ... on PullRequest {
      id number title body url createdAt updatedAt closedAt prState: state
      author { login } repository { nameWithOwner }
      assignees(first: 10) { nodes { login } }
      comments(last: 1) { totalCount nodes { author { login } createdAt body } }
    }
    ... on DraftIssue {
      id title body createdAt updatedAt creator { login }
      assignees(first: 10) { nodes { login } }
    }
  }`;

const Q = {
  meta: `query Meta($org: String!, $num: Int!, $hay: Boolean!) {
    viewer { login name avatarUrl }
    organization(login: $org) {
      id login
      membersWithRole(first: 50) { nodes { id login name avatarUrl } }
      repositories(first: 50, orderBy: { field: PUSHED_AT, direction: DESC }) {
        nodes {
          id name nameWithOwner description url isPrivate isArchived pushedAt
          issues(states: OPEN) { totalCount }
          pullRequests(states: OPEN) { totalCount }
          defaultBranchRef { target { ... on Commit { messageHeadline committedDate author { name user { login } } } } }
        }
      }
      projectV2(number: $num) @include(if: $hay) {
        id title url readme
        fields(first: 30) {
          nodes {
            ... on ProjectV2FieldCommon { id name dataType }
            ... on ProjectV2SingleSelectField { options { id name color description } }
          }
        }
      }
    }
  }`,
  items: `query Items($org: String!, $num: Int!, $after: String) {
    organization(login: $org) {
      projectV2(number: $num) {
        items(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${VALORES_ITEM} } }
      }
    }
  }`,
  item: `query Item($id: ID!) { node(id: $id) { ... on ProjectV2Item { ${VALORES_ITEM} } } }`,
  quienMovio: `query QuienMovio($id: ID!) {
    node(id: $id) { ... on Issue { timelineItems(last: 10, itemTypes: [PROJECT_V2_ITEM_STATUS_CHANGED_EVENT]) {
      nodes { ... on ProjectV2ItemStatusChangedEvent { actor { login } project { id } } }
    } } }
  }`,
  campos: `query Campos($id: ID!) {
    node(id: $id) {
      ... on ProjectV2 {
        fields(first: 30) {
          nodes {
            ... on ProjectV2FieldCommon { id name dataType }
            ... on ProjectV2SingleSelectField { options { id name color description } }
          }
        }
      }
    }
  }`,
  leerApodos: `query LeerApodos($id: ID!) { viewer { login } node(id: $id) { ... on ProjectV2 { readme } } }`,
  comentarios: `query Comentarios($id: ID!) {
    node(id: $id) {
      ... on Issue { comments(last: 50) { nodes { id body createdAt author { login avatarUrl } } } }
      ... on PullRequest { comments(last: 50) { nodes { id body createdAt author { login avatarUrl } } } }
    }
  }`,
};

const M = {
  crearIssue: `mutation CrearIssue($repo: ID!, $titulo: String!, $cuerpo: String, $asignados: [ID!]) {
    createIssue(input: { repositoryId: $repo, title: $titulo, body: $cuerpo, assigneeIds: $asignados }) { issue { id number url } }
  }`,
  anadir: `mutation Anadir($proyecto: ID!, $contenido: ID!) {
    addProjectV2ItemById(input: { projectId: $proyecto, contentId: $contenido }) { item { id } }
  }`,
  ponerValor: `mutation PonerValor($proyecto: ID!, $item: ID!, $campo: ID!, $valor: ProjectV2FieldValue!) {
    updateProjectV2ItemFieldValue(input: { projectId: $proyecto, itemId: $item, fieldId: $campo, value: $valor }) { projectV2Item { id } }
  }`,
  quitarValor: `mutation QuitarValor($proyecto: ID!, $item: ID!, $campo: ID!) {
    clearProjectV2ItemFieldValue(input: { projectId: $proyecto, itemId: $item, fieldId: $campo }) { projectV2Item { id } }
  }`,
  editarIssue: `mutation EditarIssue($id: ID!, $titulo: String, $cuerpo: String, $asignados: [ID!]) {
    updateIssue(input: { id: $id, title: $titulo, body: $cuerpo, assigneeIds: $asignados }) { issue { id } }
  }`,
  editarBorrador: `mutation EditarBorrador($id: ID!, $titulo: String, $cuerpo: String, $asignados: [ID!]) {
    updateProjectV2DraftIssue(input: { draftIssueId: $id, title: $titulo, body: $cuerpo, assigneeIds: $asignados }) { draftIssue { id } }
  }`,
  cerrar: `mutation Cerrar($id: ID!) { closeIssue(input: { issueId: $id, stateReason: COMPLETED }) { issue { id } } }`,
  reabrir: `mutation Reabrir($id: ID!) { reopenIssue(input: { issueId: $id }) { issue { id } } }`,
  comentar: `mutation Comentar($id: ID!, $cuerpo: String!) {
    addComment(input: { subjectId: $id, body: $cuerpo }) { commentEdge { node { id body createdAt author { login avatarUrl } } } }
  }`,
  opciones: `mutation Opciones($campo: ID!, $opciones: [ProjectV2SingleSelectFieldOptionInput!]) {
    updateProjectV2Field(input: { fieldId: $campo, singleSelectOptions: $opciones }) {
      projectV2Field { ... on ProjectV2SingleSelectField { id options { id name color description } } }
    }
  }`,
  crearProyecto: `mutation CrearProyecto($owner: ID!, $titulo: String!) {
    createProjectV2(input: { ownerId: $owner, title: $titulo }) { projectV2 { id number url } }
  }`,
  crearCampo: `mutation CrearCampo($proyecto: ID!, $nombre: String!, $tipo: ProjectV2CustomFieldType!, $opciones: [ProjectV2SingleSelectFieldOptionInput!]) {
    createProjectV2Field(input: { projectId: $proyecto, name: $nombre, dataType: $tipo, singleSelectOptions: $opciones }) {
      projectV2Field { ... on ProjectV2FieldCommon { id name } }
    }
  }`,
  guardarApodos: `mutation GuardarApodos($id: ID!, $readme: String!) {
    updateProjectV2(input: { projectId: $id, readme: $readme }) { projectV2 { id } }
  }`,
  enlazar: `mutation Enlazar($proyecto: ID!, $repo: ID!) {
    linkProjectV2ToRepository(input: { projectId: $proyecto, repositoryId: $repo }) { repository { id } }
  }`,
};

// Campos del Project de GitHub -> { estado: {id, opciones}, cliente: {...}, ..., fecha: {id} }
function leerCampos(nodos) {
  const campos = {};
  const buscar = (nombres) => nodos.find((n) => n && n.name && nombres.some((x) => mismoNombre(x, n.name)));
  const estado = buscar(NOMBRES_ESTADO);
  if (estado) campos.estado = { id: estado.id, nombre: estado.name, opciones: opciones(estado.options) };
  for (const def of CAMPOS) {
    const n = buscar([def.nombre]);
    if (!n) continue;
    campos[def.clave] = n.options
      ? { id: n.id, nombre: n.name, opciones: opciones(n.options) }
      : { id: n.id, nombre: n.name };
  }
  return campos;
}

function opciones(lista = []) {
  return lista.map((o) => ({ id: o.id, nombre: o.name, color: o.color, descripcion: o.description || '' }));
}

function normalizarItem(n, campos) {
  if (!n || n.isArchived || !n.content || !n.content.id) return null;
  const porId = {};
  for (const [clave, c] of Object.entries(campos)) porId[c.id] = clave;
  const valores = {};
  for (const v of (n.fieldValues && n.fieldValues.nodes) || []) {
    const clave = v && v.field && porId[v.field.id];
    if (!clave) continue;
    if ('optionId' in v) {
      valores[clave] = v.optionId;
      if (clave === 'pendiente') valores.pendienteDesde = v.updatedAt || null; // desde cuándo espera: para las 72 h
    }
    else if ('date' in v) valores[clave] = v.date ? String(v.date).slice(0, 10) : null;
  }
  const c = n.content;
  const ultimo = c.comments && c.comments.nodes && c.comments.nodes[0];
  const clase = n.type === 'DRAFT_ISSUE' ? 'borrador' : n.type === 'PULL_REQUEST' ? 'pr' : 'issue';
  const situacion = c.issueState || c.prState || 'OPEN';
  return {
    id: n.id,
    contenidoId: c.id,
    clase,
    numero: c.number ?? null,
    repo: (c.repository && c.repository.nameWithOwner) || null,
    url: c.url || null,
    titulo: c.title || '',
    cuerpo: c.body || '',
    abierta: situacion === 'OPEN',
    asignados: ((c.assignees && c.assignees.nodes) || []).map((a) => a.login),
    autor: (c.author && c.author.login) || (c.creator && c.creator.login) || null,
    creada: c.createdAt || null,
    actualizada: c.updatedAt || null,
    cerrada: c.closedAt || null,
    // Por qué se cerró: una issue, COMPLETED (hecha), NOT_PLANNED o DUPLICATE (no se hizo); un PR cerrado sin fusionar,
    // SIN_FUSIONAR. El Historial deja fuera todo lo que no se hizo, aunque el tablero lo pase a Hecho al cerrarse.
    motivoCierre: c.stateReason || (c.prState === 'CLOSED' ? 'SIN_FUSIONAR' : null),
    comentarios: (c.comments && c.comments.totalCount) || 0,
    estado: valores.estado || null,
    cliente: valores.cliente || null,
    fase: valores.fase || null,
    prioridad: valores.prioridad || null,
    tipo: valores.tipo || null,
    fecha: valores.fecha || null,
    pendiente: valores.pendiente || null,
    pendienteDesde: valores.pendienteDesde || null,
    // El último comentario, para las notificaciones (el texto, recortado).
    ultimoComentario: ultimo ? {
      autor: (ultimo.author && ultimo.author.login) || null,
      fecha: ultimo.createdAt,
      texto: String(ultimo.body || '').slice(0, 280),
    } : null,
  };
}

// apodos: los nombres que cada uno se ha puesto en el panel de perfil (README del tablero); mandan sobre hub.config.json.
function normalizarPersona(m, equipo = {}, apodos = {}) {
  const extra = equipo[m.login] || {};
  const deSiempre = extra.apodo || m.login;
  return {
    id: m.id,
    login: m.login,
    nombre: m.name || m.login,
    avatar: m.avatarUrl || null,
    apodo: apodos[m.login] || deSiempre,
    apodoDeSiempre: deSiempre,
    color: extra.color || null,
  };
}

// A quien no tiene color en hub.config.json le toca uno de los que quedan libres, siempre en el mismo orden de usuarios.
const COLORES_PERSONA = ['violeta', 'arc', 'aqua', 'tangerine', 'rosa', 'sun', 'flare'];
function repartirColores(personas) {
  const usados = new Set(personas.map((p) => p.color).filter(Boolean));
  const libres = COLORES_PERSONA.filter((c) => !usados.has(c));
  const paleta = libres.length ? libres : COLORES_PERSONA;
  personas.filter((p) => !p.color).sort((a, b) => (a.login < b.login ? -1 : 1))
    .forEach((p, i) => { p.color = paleta[i % paleta.length]; });
}

// Tokens publicados en el README del tablero -> { login: { total, cache } }, solo los de esta semana.
function tokensDeLaSemana(readme) {
  let todos;
  try {
    todos = leerBloque(readme, 'tokens');
  } catch {
    return {};
  }
  const semana = claveSemana();
  const r = {};
  for (const [login, v] of Object.entries(todos)) {
    if (v && v.s === semana && Number.isFinite(v.t) && v.t >= 0) r[login] = { total: v.t, cache: Number.isFinite(v.c) ? v.c : 0 };
  }
  return r;
}

// El histórico de tokens publicado en el README -> { login: { s: { semana: [total, caché] }, m: { mes: [total, caché] } } }.
// Lleva dentro la semana en curso de la línea `tokens`, que es la que escriben también las Cordadas de antes del
// histórico. Si una línea está rota, se ignora: el histórico sale vacío, pero el tablero carga.
function historialDeTokens(readme) {
  const r = {};
  try {
    for (const [login, v] of Object.entries(leerBloque(readme, 'historial-tokens'))) r[login] = limpiarHistorial(v);
  } catch { /* línea rota: sin histórico */ }
  let semana = {};
  try {
    semana = leerBloque(readme, 'tokens');
  } catch { /* línea rota */ }
  for (const [login, v] of Object.entries(semana)) {
    if (!v || typeof v.s !== 'string' || !Number.isFinite(v.t)) continue;
    r[login] = mezclarHistorial(r[login], { s: { [v.s]: [v.t, v.c] } });
  }
  return r;
}

// Lo que ha publicado cada ordenador de una persona -> { equipo: { s, m } }. Una línea rota se ignora: el tablero carga.
function tokensDeEquipos(readme, login) {
  try {
    return leerBloque(readme, 'tokens-equipos')[login] || {};
  } catch {
    return {};
  }
}

function normalizarRepo(r) {
  const commit = r.defaultBranchRef && r.defaultBranchRef.target;
  return {
    id: r.id,
    nombre: r.name,
    completo: r.nameWithOwner,
    descripcion: r.description || '',
    url: r.url,
    privado: r.isPrivate,
    ultimoPush: r.pushedAt,
    issuesAbiertas: r.issues.totalCount,
    prsAbiertos: r.pullRequests.totalCount,
    ultimoCommit: commit && commit.messageHeadline
      ? {
          mensaje: commit.messageHeadline,
          fecha: commit.committedDate,
          autor: (commit.author && commit.author.user && commit.author.user.login) || (commit.author && commit.author.name) || null,
        }
      : null,
  };
}

function nombresParaGitHub(nombre) {
  return String(nombre || '').trim().replace(/\s+/g, ' ');
}

const CLAVES_CAMPO = ['estado', 'cliente', 'fase', 'prioridad', 'tipo', 'fecha', 'pendiente'];

// Dividir solo entre las personas que se confirmaron en pantalla: si los responsables han cambiado entre la
// confirmación y el envío, no se toca nada. Sin lista, se divide entre los que haya.
function comprobarConfirmados(confirmados, actuales, apodo) {
  if (!Array.isArray(confirmados)) return;
  const ordenada = (xs) => JSON.stringify([...xs].sort());
  const iguales = ordenada(confirmados) === ordenada(actuales);
  if (iguales) return;
  const ahora = actuales.map(apodo).join(', ') || 'nadie';
  throw new ErrorHub(`Sus responsables han cambiado desde que lo confirmaste (ahora: ${ahora}). No he dividido nada: revísala y vuelve a pulsar.`, 409, 'responsables-cambiados');
}

// Las notas que deja «Dividir» en la descripción: en la original, la lista de sus partes; en cada copia, de cuál sale.
const NOTA_DIVIDIDA = 'Dividida por persona en Cordada:';
const notaCopia = (numero) => `Parte de #${numero}, dividida por persona en Cordada.`;
const ES_NOTA_COPIA = /^Parte de #\d+, dividida por persona en Cordada\.$/;

// Las copias abiertas que ya tiene una tarea dividida, por responsable (login -> copia; si hay dos, la de número más
// bajo). Así dividir otra vez no duplica: quien ya tiene la suya no recibe otra. Una copia
// cerrada no cuenta: lo que se divide después es trabajo nuevo.
// public/app.js lleva la misma búsqueda para avisar en la confirmación; el servidor es el que manda.
function copiasAbiertas(original, tareas) {
  const marca = notaCopia(original.numero);
  const copias = new Map();
  const suyas = tareas
    .filter((t) => t.id !== original.id && t.clase === 'issue' && t.abierta && t.repo === original.repo && String(t.cuerpo || '').includes(marca))
    .sort((a, b) => a.numero - b.numero);
  for (const t of suyas) for (const login of t.asignados) if (!copias.has(login)) copias.set(login, t);
  return copias;
}

// La descripción sin las notas de una división anterior. La original lleva una sola lista, la de sus partes de ahora;
// una copia, además, no hereda de qué salía la original (copia = true).
function sinNotasDeDivision(cuerpo, copia = false) {
  return String(cuerpo || '').split('\n')
    .filter((l) => !l.startsWith(NOTA_DIVIDIDA) && !(copia && ES_NOTA_COPIA.test(l.trim())))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Quién se queda la original: quien divide, si es de ellos, o el primero; pero nunca alguien que ya tiene su copia
// mientras otro no la tenga (si divide Irene, que ya tiene la suya, la original sigue con quien no tiene otra).
function elegirQueda(asignados, yo, copias) {
  const libres = asignados.filter((l) => !copias.has(l));
  const entre = libres.length ? libres : asignados;
  return entre.includes(yo) ? yo : entre[0];
}

const conNota = (cuerpo, nota) => (cuerpo ? `${cuerpo}\n\n${nota}` : nota);

// Lo que se escribe al dividir: el texto de cada copia nueva y el de la original, con todas sus partes abiertas (las
// que ya había y las nuevas), por número.
function textosDivision(actual, copias, nuevas, apodo) {
  const partes = [...new Set([...copias.values(), ...nuevas])].sort((a, b) => a.numero - b.numero);
  const enlaces = partes.map((p) => `#${p.numero} (${p.asignados.map(apodo).join(', ')})`).join(', ');
  return {
    copia: conNota(sinNotasDeDivision(actual.cuerpo, true), notaCopia(actual.numero)),
    original: conNota(sinNotasDeDivision(actual.cuerpo), `${NOTA_DIVIDIDA} ${enlaces}.`),
  };
}

// GitHub va unos segundos por detrás de lo que se acaba de hacer (medido el 30-12-2026).
// Tarda de 2 a 4 s en listar en el tablero una tarea nueva: durante este rato, la que falte se lee por su id.
const RECIENTE = 10 * 60 * 1000;
// Y su automatismo «lo cerrado pasa a Hecho» llega a veces de 11 a 18 s después de cerrarla, aunque ya se haya reabierto:
// a estos segundos de reabrirla se mira si la ha pisado.
const MIRAR = [20, 45, 90];

class AlmacenGitHub {
  constructor({ token, config, mirar = MIRAR }) {
    this.token = token;
    this.cfg = config;
    this.modo = 'github';
    this.meta = null;
    this.recientes = new Map(); // lo creado desde aquí: id en el tablero -> cuándo
    this.mirar = mirar;
    this.sacadas = new Map(); // lo reabierto hace un momento desde aquí: id en el tablero -> { estado elegido }
  }

  q(query, variables, opciones) {
    return gql(this.token, query, variables, opciones);
  }

  async datos() {
    if (!this.cfg.org) throw new ErrorHub('Cordada aún no sabe cuál es tu organización.', 409, 'sin-proyecto');
    const hay = Boolean(this.cfg.proyecto);
    const d = await this.q(Q.meta, { org: this.cfg.org, num: this.cfg.proyecto || 0, hay }, { permitirNoEncontrado: true });
    const org = d.organization;
    if (!org) throw new ErrorHub(`No encuentro la organización ${this.cfg.org}, o tu cuenta no está en ella.`, 404, 'sin-org');
    const apodos = leerApodosSinFallar(hay && org.projectV2 ? org.projectV2.readme : '');
    const readmeTablero = hay && org.projectV2 ? org.projectV2.readme : '';
    // Apagados, no sale ninguna cifra, aunque el tablero guarde las de cuando estaban encendidos.
    const conTokens = this.cfg.tokens === true;
    const tokens = conTokens ? tokensDeLaSemana(readmeTablero) : {};
    const historialTokens = conTokens ? historialDeTokens(readmeTablero) : {};
    const personas = org.membersWithRole.nodes.map((m) => ({ ...normalizarPersona(m, this.cfg.equipo, apodos), tokens: tokens[m.login] || null }))
      .sort((a, b) => a.apodo.localeCompare(b.apodo, 'es'));
    repartirColores(personas);
    const repos = org.repositories.nodes.filter((r) => !r.isArchived).map(normalizarRepo);
    const yo = { login: d.viewer.login, nombre: d.viewer.name || d.viewer.login, avatar: d.viewer.avatarUrl };
    const base = { modo: 'github', org: org.login, orgId: org.id, repoGeneral: this.cfg.repoGeneral, conTokens, yo, personas, repos, historialTokens, tokensEquipos: conTokens ? tokensDeEquipos(readmeTablero, yo.login) : {} };
    const proyecto = hay ? org.projectV2 : null;
    if (!proyecto) {
      this.meta = null;
      throw new ErrorHub(
        hay ? `El tablero número ${this.cfg.proyecto} no existe en ${org.login}.` : 'El tablero del equipo aún no está creado.',
        409, 'sin-proyecto',
      );
    }
    const campos = leerCampos(proyecto.fields.nodes);
    if (!campos.estado) throw new ErrorHub('El tablero no tiene campo de estado (Status).', 409, 'sin-proyecto');
    this.meta = { proyectoId: proyecto.id, campos, personas, repos, yo: d.viewer.login };
    const [tareas, recuento] = await Promise.all([this.items(campos), this.recuentoAdjuntos()]);
    await this.devolverSacadas(tareas);
    for (const t of tareas) t.adjuntos = recuento ? (recuento.get(this.etiquetaAdjuntos(t)) || 0) : null;
    return { ...base, proyecto: { titulo: proyecto.title, url: proyecto.url }, campos, tareas, generado: new Date().toISOString() };
  }

  async items(campos) {
    const tareas = [];
    let after = null;
    for (let pagina = 0; pagina < 10; pagina++) {
      const d = await this.q(Q.items, { org: this.cfg.org, num: this.cfg.proyecto, after });
      const items = d.organization.projectV2.items;
      for (const n of items.nodes) {
        const t = normalizarItem(n, campos);
        if (t) tareas.push(t);
      }
      if (!items.pageInfo.hasNextPage) break;
      after = items.pageInfo.endCursor;
    }
    return [...tareas, ...await this.sinListar(tareas)];
  }

  // Al deshacer un «Hecho», el automatismo de GitHub puede llegar después y devolver la tarea a Hecho, con la issue
  // abierta. Lo mira el servidor y no la pantalla: quien deshace puede cambiar de pestaña al momento.
  vigilar(id, estado) {
    const ya = this.sacadas.get(id);
    if (ya) { ya.estado = estado; return; }
    const esta = { estado };
    this.sacadas.set(id, esta);
    this.mirar.forEach((segundos, i) => setTimeout(async () => {
      try {
        await this.devolverSacadas([await this.item(id)]);
      } catch { /* sin conexión, o ya no está en el tablero: queda la comprobación siguiente */ }
      if (i === this.mirar.length - 1 && this.sacadas.get(id) === esta) this.sacadas.delete(id);
    }, segundos * 1000).unref());
  }

  // Solo se corrige lo que movió el automatismo y sigue abierto: si la ha terminado una persona, se respeta.
  async devolverSacadas(tareas) {
    for (const t of tareas) {
      const s = this.sacadas.get(t.id);
      if (!s || !t.abierta || !this.esEstadoHecho(t.estado)) continue;
      try {
        if (!await this.laMovioGitHub(t.contenidoId) || this.sacadas.get(t.id) !== s) continue;
        const { estado } = s;
        await this.ponerCampos(t.id, { estado });
        t.estado = estado;
      } catch { /* se enseña lo que dice GitHub, y lo intenta la comprobación siguiente */ }
    }
  }

  // Si el último cambio de estado en este tablero lo hizo un automatismo de GitHub. Se sabe por el autor: el campo
  // wasAutomated de GitHub viene a false también en esos (visto el 30-12-2026).
  async laMovioGitHub(issueId) {
    const d = await this.q(Q.quienMovio, { id: issueId });
    const cambios = d.node.timelineItems.nodes.filter((n) => n.project && n.project.id === this.meta.proyectoId);
    const ultimo = cambios[cambios.length - 1];
    return Boolean(ultimo && ultimo.actor && ultimo.actor.login === 'github-project-automation');
  }

  // Lo creado hace un momento que la lista aún no trae. Sin esto, un refresco justo después de crear una tarea la esconde
  // hasta el siguiente, y quien no la ve la crea otra vez.
  async sinListar(tareas) {
    const listadas = new Set(tareas.map((t) => t.id));
    for (const [id, cuando] of this.recientes) if (Date.now() - cuando > RECIENTE) this.recientes.delete(id);
    const faltan = [...this.recientes.keys()].filter((id) => !listadas.has(id));
    const leidas = await Promise.all(faltan.map((id) => this.item(id).catch((e) => {
      if (e.codigo === 'sin-tarea' || e.codigo === 'NOT_FOUND') return null; // ya no está en el tablero
      throw e;
    })));
    return leidas.filter(Boolean);
  }

  async asegurarMeta() {
    if (!this.meta) await this.datos();
    return this.meta;
  }

  async item(id) {
    const meta = await this.asegurarMeta();
    const d = await this.q(Q.item, { id });
    const t = normalizarItem(d.node, meta.campos);
    if (!t) throw new ErrorHub('Esa tarea ya no está en el tablero.', 404, 'sin-tarea');
    return t;
  }

  idsPersonas(logins) {
    if (!Array.isArray(logins)) return undefined;
    return logins.map((login) => {
      const p = this.meta.personas.find((x) => x.login === login);
      if (!p) throw new ErrorHub(`${login} no está en la organización: no se le puede asignar.`, 400);
      return p.id;
    });
  }

  opcion(clave, id) {
    const campo = this.meta.campos[clave];
    if (!campo) throw new ErrorHub(`El tablero no tiene el campo ${clave}. Ejecuta el setup.`, 409);
    if (!campo.opciones) return null;
    const o = campo.opciones.find((x) => x.id === id);
    if (!o) throw new ErrorHub(`Esa opción de ${campo.nombre} ya no existe. Recarga la página.`, 400);
    return o;
  }

  // Comprueba todos los cambios antes de mandar nada a GitHub, para no dejar una tarea a medias.
  validarCampos(cambios) {
    for (const clave of CLAVES_CAMPO) {
      if (!(clave in cambios)) continue;
      if (!this.meta.campos[clave]) throw new ErrorHub(`El tablero no tiene el campo ${clave}. Ejecuta el setup.`, 409);
      const valor = cambios[clave];
      if (valor === null || valor === '') continue;
      if (clave === 'fecha') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) throw new ErrorHub('La fecha límite tiene que ser AAAA-MM-DD.', 400);
      } else {
        this.opcion(clave, valor);
      }
    }
  }

  async ponerCampos(itemId, cambios) {
    const { proyectoId, campos } = this.meta;
    for (const clave of CLAVES_CAMPO) {
      if (!(clave in cambios)) continue;
      const campo = campos[clave];
      const valor = cambios[clave];
      if (valor === null || valor === '') {
        await this.q(M.quitarValor, { proyecto: proyectoId, item: itemId, campo: campo.id });
      } else if (clave === 'fecha') {
        await this.q(M.ponerValor, { proyecto: proyectoId, item: itemId, campo: campo.id, valor: { date: valor } });
      } else {
        await this.q(M.ponerValor, { proyecto: proyectoId, item: itemId, campo: campo.id, valor: { singleSelectOptionId: valor } });
      }
    }
  }

  esEstadoHecho(id) {
    const o = id && this.meta.campos.estado.opciones.find((x) => x.id === id);
    return Boolean(o && esHecho(o.nombre));
  }

  async crear(e) {
    await this.asegurarMeta();
    const titulo = String(e.titulo || '').trim();
    if (!titulo) throw new ErrorHub('La tarea necesita un título.', 400);
    const nombreRepo = e.repo || this.cfg.repoGeneral;
    const repo = this.meta.repos.find((r) => r.nombre === nombreRepo || r.completo === nombreRepo);
    if (!repo) throw new ErrorHub(`No encuentro el repo ${nombreRepo} en ${this.cfg.org}.`, 400);
    const asignados = this.idsPersonas(e.asignados || []);
    const estado = e.estado || this.meta.campos.estado.opciones[0].id;
    const cambios = { estado };
    for (const clave of ['cliente', 'fase', 'prioridad', 'tipo', 'fecha', 'pendiente']) if (e[clave]) cambios[clave] = e[clave];
    this.validarCampos(cambios);
    const motivo = motivoRechazo({}, cambios, this.meta.campos);
    if (motivo) throw new ErrorHub(motivo, 400);

    const r = await this.q(M.crearIssue, { repo: repo.id, titulo, cuerpo: e.cuerpo || '', asignados });
    const issue = r.createIssue.issue;
    let itemId = null;
    try {
      const a = await this.q(M.anadir, { proyecto: this.meta.proyectoId, contenido: issue.id });
      itemId = a.addProjectV2ItemById.item.id;
      this.recientes.set(itemId, Date.now());
      await this.ponerCampos(itemId, cambios);
      if (this.esEstadoHecho(estado)) await this.cerrar(itemId, issue.id);
    } catch (err) {
      // La issue ya existe: decirlo, para que nadie la cree otra vez.
      const donde = itemId ? 'está en el tablero, pero sin todos sus campos' : 'no ha entrado en el tablero';
      throw new ErrorHub(`La issue #${issue.number} se ha creado en ${repo.nombre} (${issue.url}), pero ${donde}: ${err.message}`, err.status || 502, 'creada-a-medias');
    }
    return this.item(itemId);
  }

  // Al pasar a Hecho, GitHub también cierra la issue por su cuenta. Si coinciden, a uno de los dos le responde «Could not
  // close the issue»: antes de darlo por fallido se mira si ya está cerrada y, si no, se intenta otra vez.
  async cerrar(itemId, issueId) {
    for (const ultimo of [false, true]) {
      try {
        await this.q(M.cerrar, { id: issueId });
        return;
      } catch (e) {
        if (!(await this.item(itemId)).abierta) return;
        if (ultimo) throw e;
      }
    }
  }

  async actualizar(itemId, cambiosPedidos) {
    const actual = await this.item(itemId);
    const cambios = completarCambios(actual, cambiosPedidos, this.meta.campos);
    const texto = {};
    if ('titulo' in cambios) {
      texto.titulo = String(cambios.titulo || '').trim();
      if (!texto.titulo) throw new ErrorHub('La tarea necesita un título.', 400);
    }
    if ('cuerpo' in cambios) texto.cuerpo = String(cambios.cuerpo || '');
    if ('asignados' in cambios) texto.asignados = this.idsPersonas(cambios.asignados || []);
    if (Object.keys(texto).length && actual.clase === 'pr') {
      throw new ErrorHub('Los pull requests se editan en GitHub.', 400);
    }
    this.validarCampos(cambios);
    const motivo = motivoRechazo(actual, cambios, this.meta.campos);
    if (motivo) throw new ErrorHub(motivo, 400);

    const pasaAHecho = 'estado' in cambios && this.esEstadoHecho(cambios.estado);
    const saleDeHecho = 'estado' in cambios && !pasaAHecho;
    // Reabrir antes de poner el estado, y cerrar después: así el automatismo de GitHub no pisa el estado elegido.
    if (actual.clase === 'issue' && saleDeHecho && !actual.abierta) await this.q(M.reabrir, { id: actual.contenidoId });
    if (pasaAHecho) this.sacadas.delete(itemId);
    await this.ponerCampos(itemId, cambios);
    if (saleDeHecho && actual.clase === 'issue' && (!actual.abierta || this.sacadas.has(itemId))) this.vigilar(itemId, cambios.estado);
    if (Object.keys(texto).length) {
      const m = actual.clase === 'borrador' ? M.editarBorrador : M.editarIssue;
      await this.q(m, { id: actual.contenidoId, ...texto });
    }
    if (actual.clase === 'issue' && pasaAHecho && actual.abierta) await this.cerrar(itemId, actual.contenidoId);
    return this.item(itemId);
  }

  async comentarios(itemId) {
    const t = await this.item(itemId);
    if (t.clase === 'borrador') return [];
    const d = await this.q(Q.comentarios, { id: t.contenidoId });
    return ((d.node && d.node.comments && d.node.comments.nodes) || []).map(normalizarComentario);
  }

  async comentar(itemId, cuerpo) {
    const texto = String(cuerpo || '').trim();
    if (!texto) throw new ErrorHub('El comentario está vacío.', 400);
    const t = await this.item(itemId);
    if (t.clase === 'borrador') throw new ErrorHub('Los borradores no admiten comentarios: conviértelo en issue en GitHub.', 400);
    const d = await this.q(M.comentar, { id: t.contenidoId, cuerpo: texto });
    return normalizarComentario(d.addComment.commentEdge.node);
  }

  // Adjuntos: archivos de una release en borrador del repo general, una por tarea (lib/adjuntos.js explica por qué).
  almacenAdjuntos() {
    if (!this.adj) {
      const { Adjuntos } = require('./adjuntos'); // aquí y no arriba: adjuntos.js usa ErrorHub de este archivo
      this.adj = new Adjuntos({ token: this.token, org: this.cfg.org, repo: this.cfg.repoGeneral });
    }
    return this.adj;
  }

  etiquetaAdjuntos(t) {
    return t.repo && t.numero ? require('./adjuntos').etiqueta(t) : null;
  }

  // Para el clip de las tarjetas. Si falla (sin permiso en el repo de los adjuntos) o tarda más de 5 s, el tablero carga
  // igual, sin clips: null en vez de un número. El clip nunca retiene la carga del tablero.
  async recuentoAdjuntos(espera = 5000) {
    let reloj;
    const tarde = new Promise((resolve) => { reloj = setTimeout(() => resolve('tarde'), espera); });
    try {
      const r = await Promise.race([this.almacenAdjuntos().recuento(), tarde]);
      if (r === 'tarde') throw new Error(`GitHub ha tardado más de ${espera / 1000} s en dar la lista de releases.`);
      return r;
    } catch (e) {
      if (this.errorRecuento !== e.message) console.error('[adjuntos] sin recuento para las tarjetas:', e.message); // una vez, no cada 30 s
      this.errorRecuento = e.message;
      return null;
    } finally {
      clearTimeout(reloj);
    }
  }

  async tareaConAdjuntos(itemId) {
    const t = await this.item(itemId);
    if (t.clase === 'borrador' || !t.repo || !t.numero) {
      throw new ErrorHub('Los borradores no admiten adjuntos: conviértelo en issue en GitHub.', 400);
    }
    return t;
  }

  async adjuntos(itemId) {
    return this.almacenAdjuntos().listar(await this.tareaConAdjuntos(itemId));
  }

  // Sube el archivo y deja un comentario en la tarea para que les suene la campana a los demás. Si el comentario falla,
  // el archivo ya está subido: se devuelve igual, sin comentario.
  async adjuntar(itemId, archivo) {
    const { textoAdjunto } = require('./adjuntos');
    const t = await this.tareaConAdjuntos(itemId);
    const adjunto = await this.almacenAdjuntos().subir(t, archivo);
    let comentario = null;
    try {
      const d = await this.q(M.comentar, { id: t.contenidoId, cuerpo: textoAdjunto(adjunto) });
      comentario = normalizarComentario(d.addComment.commentEdge.node);
    } catch (e) {
      console.error(`[adjuntos] #${t.numero}: subido, pero sin comentario: ${e.message}`);
    }
    return { adjunto, comentario };
  }

  async descargarAdjunto(itemId, id) {
    return this.almacenAdjuntos().descargar(await this.tareaConAdjuntos(itemId), id);
  }

  async quitarAdjunto(itemId, id) {
    return this.almacenAdjuntos().quitar(await this.tareaConAdjuntos(itemId), id);
  }

  // Una tarea con varios responsables pasa a ser una por persona, cada una con su estado (p. ej. Android y Apple
  // en la misma tarea). La original se queda con quien divide, si es de ellos, o con el primero;
  // para cada uno de los demás se crea otra issue en el mismo repo con los mismos campos. Quedan enlazadas por número.
  // Devuelve todas, la original primero.
  async dividir(itemId, { asignados: confirmados } = {}) {
    const meta = await this.asegurarMeta();
    const actual = await this.item(itemId);
    if (actual.clase !== 'issue') throw new ErrorHub('Solo se puede dividir una issue.', 400);
    if (actual.asignados.length < 2) throw new ErrorHub('Para dividirla por persona tiene que tener al menos dos responsables.', 400);
    const apodo = (l) => (meta.personas.find((p) => p.login === l) || { apodo: l }).apodo;
    comprobarConfirmados(confirmados, actual.asignados, apodo);
    // Recién leídas de GitHub, no de la página: quien ya tiene su copia abierta no recibe otra.
    const copias = copiasAbiertas(actual, await this.items(meta.campos));
    const queda = elegirQueda(actual.asignados, meta.yo, copias);
    const otros = actual.asignados.filter((l) => l !== queda);
    const campos = {};
    for (const clave of ['estado', 'cliente', 'fase', 'prioridad', 'tipo', 'fecha', 'pendiente']) if (actual[clave]) campos[clave] = actual[clave];
    const nuevas = [];
    const partesNuevas = []; // { numero, asignados } con quien se pidió, por si GitHub tarda en enseñar el responsable
    for (const login of otros.filter((l) => !copias.has(l))) {
      try {
        const nueva = await this.crear({
          titulo: actual.titulo, cuerpo: textosDivision(actual, copias, [], apodo).copia,
          repo: actual.repo, asignados: [login], ...campos,
        });
        nuevas.push(nueva);
        partesNuevas.push({ numero: nueva.numero, asignados: [login] });
      } catch (e) {
        const hechas = nuevas.length ? `ya se crearon ${nuevas.map((n) => `#${n.numero}`).join(', ')}; ` : '';
        throw new ErrorHub(`Dividida a medias: ${hechas}${e.message}`, e.status || 502);
      }
    }
    let original;
    try {
      original = await this.actualizar(itemId, { asignados: [queda], cuerpo: textosDivision(actual, copias, partesNuevas, apodo).original });
    } catch (e) {
      // Las nuevas ya existen: decirlo, para que nadie vuelva a dividir y las duplique.
      const enlaces = partesNuevas.map((n) => `#${n.numero} (${apodo(n.asignados[0])})`).join(', ');
      const hechas = nuevas.length ? `ya se crearon ${enlaces}; ` : '';
      throw new ErrorHub(`Dividida a medias: ${hechas}falta quitar a los demás de #${actual.numero}: ${e.message}`, e.status || 502);
    }
    return [original, ...nuevas];
  }

  // Recordatorio de las 72 h: en cada tarea que ha cumplido un plazo nuevo pendiente del cliente, mira sus últimos
  // comentarios y, si nadie lo ha dejado ya (marca oculta), comenta mencionando a sus responsables. Devuelve cuántos dejó.
  async recordar(tareas, ahora = Date.now()) {
    const meta = await this.asegurarMeta();
    let dejados = 0;
    for (const { tarea, n, desde } of vencidas(tareas, meta.campos, ahora)) {
      try { // una issue que no admite comentarios (p. ej. bloqueada) no frena las demás
        const d = await this.q(Q.comentarios, { id: tarea.contenidoId });
        const comentarios = ((d.node && d.node.comments && d.node.comments.nodes) || []).map(normalizarComentario);
        if (yaRecordado(comentarios, desde, n)) continue;
        await this.q(M.comentar, { id: tarea.contenidoId, cuerpo: textoRecordatorio(tarea, n, desde) });
        dejados += 1;
      } catch (e) {
        console.error(`[recordatorios] #${tarea.numero}: ${e.message}`);
      }
    }
    return dejados;
  }

  // Las escrituras en el README del tablero van de una en una: cada una lo relee y lo reescribe entero.
  enCola(fn) {
    const siguiente = (this.colaReadme || Promise.resolve()).catch(() => {}).then(fn);
    this.colaReadme = siguiente;
    return siguiente;
  }

  // Publica en el README del tablero los tokens de quien tiene la app abierta (solo los suyos): los de esta semana, en la
  // línea `tokens`, y su histórico por semanas y meses, en `historial-tokens`, mezclado con lo que ya había (de cada
  // periodo, la cifra mayor). Lo de este ordenador va además en `tokens-equipos`, y las otras dos llevan la suma de todos
  // los suyos. Si alguna de las tres líneas está rota, lanza y no se escribe nada.
  publicarTokens(cuenta) {
    return this.enCola(async () => {
      const meta = await this.asegurarMeta();
      const d = await this.q(Q.leerApodos, { id: meta.proyectoId });
      const login = d.viewer.login;
      const readme = (d.node && d.node.readme) || '';
      const todos = leerBloque(readme, 'tokens');
      const historial = leerBloque(readme, 'historial-tokens');
      const porEquipo = leerBloque(readme, 'tokens-equipos');
      const junto = juntarEquipos(historialDeTokens(readme)[login], porEquipo[login], cuenta);
      todos[login] = { s: cuenta.semana, t: junto.semana.total, c: junto.semana.cache };
      if (cuenta.semanas || cuenta.meses) historial[login] = junto.historial;
      let nuevo = escribirBloque(readme, 'tokens', todos);
      if (historial[login]) nuevo = escribirBloque(nuevo, 'historial-tokens', historial);
      if (Object.keys(junto.equipos).length) {
        porEquipo[login] = junto.equipos;
        nuevo = escribirBloque(nuevo, 'tokens-equipos', porEquipo);
      }
      await this.q(M.guardarApodos, { id: meta.proyectoId, readme: nuevo });
      return todos[login];
    });
  }

  cambiarApodo(apodo) {
    return this.enCola(() => this.cambiarApodoAhora(apodo));
  }

  // Cambia el nombre de quien tiene la app abierta, y solo el suyo. Un nombre vacío vuelve al de hub.config.json.
  async cambiarApodoAhora(apodo) {
    const limpio = limpiarApodo(apodo);
    const meta = await this.asegurarMeta();
    // README recién leído de GitHub: otro puede haber cambiado su nombre hace un minuto y no se le pisa.
    const d = await this.q(Q.leerApodos, { id: meta.proyectoId });
    const login = d.viewer.login;
    const readme = (d.node && d.node.readme) || '';
    let apodos;
    try {
      apodos = leerApodos(readme);
    } catch (e) {
      if (e instanceof ApodosIlegibles) {
        throw new ErrorHub('La línea de nombres del README del tablero está rota: arréglala o bórrala en GitHub y vuelve a intentarlo.', 409);
      }
      throw e;
    }
    if (limpio) apodos[login] = limpio;
    else delete apodos[login];
    await this.q(M.guardarApodos, { id: meta.proyectoId, readme: escribirApodos(readme, apodos) });
    const p = meta.personas.find((x) => x.login === login);
    const deSiempre = (p && p.apodoDeSiempre) || (this.cfg.equipo[login] || {}).apodo || login;
    if (p) p.apodo = limpio || deSiempre;
    return { login, apodo: limpio || deSiempre, apodoDeSiempre: deSiempre };
  }

  async anadirCliente(nombre) {
    const limpio = nombresParaGitHub(nombre);
    if (!limpio) throw new ErrorHub('El cliente necesita un nombre.', 400);
    const meta = await this.asegurarMeta();
    if (!meta.campos.cliente) throw new ErrorHub('El tablero no tiene el campo Cliente. Ejecuta el setup.', 409);
    // Opciones recién leídas de GitHub, no las de la caché: otro puede haber añadido un cliente hace un minuto.
    const d = await this.q(Q.campos, { id: meta.proyectoId });
    const campo = d.node && d.node.fields.nodes.find((n) => n && n.id === meta.campos.cliente.id);
    // Sin la lista actual no se escribe nada: mandar una lista incompleta borraría clientes y sus valores.
    if (!campo || !Array.isArray(campo.options)) throw new ErrorHub('No he podido leer la lista de clientes de GitHub. Recarga y vuelve a intentarlo.', 502);
    const existentes = campo.options;
    if (existentes.some((o) => mismoNombre(o.name, limpio))) throw new ErrorHub(`${limpio} ya está en la lista de clientes.`, 409);
    const lista = planificarOpciones(existentes, []);
    lista.push({ name: limpio, color: PALETA[existentes.length % PALETA.length], description: '' });
    const r = await this.q(M.opciones, { campo: meta.campos.cliente.id, opciones: lista });
    const nuevas = opciones(r.updateProjectV2Field.projectV2Field.options);
    meta.campos.cliente.opciones = nuevas;
    return nuevas.find((o) => mismoNombre(o.nombre, limpio));
  }
}

function normalizarComentario(c) {
  return {
    id: c.id,
    cuerpo: c.body || '',
    fecha: c.createdAt,
    autor: (c.author && c.author.login) || 'alguien',
    avatar: (c.author && c.author.avatarUrl) || null,
  };
}

module.exports = { AlmacenGitHub, ErrorHub, gql, historialDeTokens, Q, M, leerCampos, normalizarItem, normalizarPersona, normalizarRepo, comprobarConfirmados, copiasAbiertas, sinNotasDeDivision, textosDivision, elegirQueda, repartirColores };
