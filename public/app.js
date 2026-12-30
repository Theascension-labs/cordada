// Cordada, el tablero del equipo: la interfaz. Solo habla con el servidor local (/api); el servidor habla con GitHub.
// Todo el texto que viene de GitHub se pinta con textContent, nunca como HTML.

const COLORES = {
  GRAY: 'var(--gris)', BLUE: 'var(--arc)', GREEN: 'var(--aqua)', YELLOW: 'var(--sun)',
  ORANGE: 'var(--tangerine)', RED: 'var(--flare)', PINK: 'var(--rosa)', PURPLE: 'var(--violeta)',
};
const COLORES_PERSONA = {
  flare: 'var(--flare)', arc: 'var(--arc)', aqua: 'var(--aqua)', sun: 'var(--sun)',
  rosa: 'var(--rosa)', violeta: 'var(--violeta)', tangerine: 'var(--tangerine)',
};
const VISTAS = ['tablero', 'mis-tareas', 'historial', 'tokens', 'clientes', 'repos'];
// Temas de la interfaz. Cada uno elige el suyo en el panel de perfil y se guarda en su navegador.
// Violeta es el de serie. Los colores de cada tema están en styles.css.
// muestra: fondo, panel y tres colores de acento, solo para la vista previa del panel.
const TEMAS = [
  { id: 'violeta', nombre: 'Violeta', texto: 'Oscuro, violeta y cian', muestra: ['#080711', '#171329', '#a72bff', '#22d9ff', '#ec35e8'] },
  { id: 'neon-verde', nombre: 'Neón verde', texto: 'Cyberpunk: verde terminal', muestra: ['#020d07', '#06180f', '#39ff14', '#00ffa3', '#e6ff3d'] },
  { id: 'neon-naranja', nombre: 'Neón naranja', texto: 'Cyberpunk: naranja y ámbar', muestra: ['#120700', '#1e0d02', '#ff7a00', '#ffd23d', '#36d6ff'] },
  { id: 'claro', nombre: 'Claro', texto: 'Blanco y gris, sobrio', muestra: ['#f4f5f7', '#ffffff', '#2563eb', '#d1352b', '#138a5e'] },
];
// Cuánto tiempo atrás enseña la bandeja de Hecho. Cada uno elige el suyo; se guarda en su navegador.
const PERIODOS_HECHAS = [
  { id: '7', dias: 7, texto: 'Última semana', frase: 'en la última semana' },
  { id: '14', dias: 14, texto: 'Últimos 14 días', frase: 'en los últimos 14 días' },
  { id: '30', dias: 30, texto: 'Último mes', frase: 'en el último mes' },
  { id: '90', dias: 90, texto: 'Últimos 3 meses', frase: 'en los últimos 3 meses' },
  { id: 'siempre', dias: null, texto: 'Siempre', frase: 'desde siempre' },
];
const SIN = '__sin';
// Las tarjetas de la bandeja de Hecho no van en ningún carril: se arrastran desde aquí.
const DESDE_HECHAS = '__hechas';
const CADA = 30000;

const E = {
  datos: null,
  error: null,
  sinConexion: null,
  vista: 'tablero',
  agrupar: leerPreferencia('agrupar', 'persona', ['persona', 'cliente', 'nada']),
  // Hacia dónde corre el flujo de estados: 'horizontal' (de izquierda a derecha) o 'vertical' (de arriba abajo).
  // Cada uno elige el suyo; se guarda en su navegador.
  orientacion: leerPreferencia('orientacion', 'horizontal', ['horizontal', 'vertical']),
  tema: leerPreferencia('tema', 'violeta', TEMAS.map((t) => t.id)),
  filtros: { texto: '', cliente: '', repo: '', prioridad: '' },
  // Hecho no es una columna más: va en una bandeja bajo el tablero, plegada o abierta. Se guarda en el navegador de cada uno.
  hechasAbiertas: leerPreferencia('hechas', 'plegada', ['plegada', 'abierta']) === 'abierta',
  // Dentro de la bandeja, lo hecho va por cliente (la empresa o proyecto de cada tarea) o todo junto.
  hechasAgrupar: leerPreferencia('hechasAgrupar', 'cliente', ['cliente', 'nada']),
  hechasPeriodo: leerPreferencia('hechasPeriodo', '14', PERIODOS_HECHAS.map((p) => p.id)),
  // Los clientes desplegados en la bandeja (por id; SIN es «Sin cliente»). De serie, todos plegados.
  hechasGrupos: new Set(leerLista('hechasGrupos')),
  ultimoAvance: 0,
  // Notificaciones: hasta cuándo ha visto cada uno los comentarios (en su navegador) y si la campana está abierta.
  avisos: null,
  avisosConocidos: null,
  campanaAbierta: false,
  persona: null,
  // El Historial: de quién se ve lo hecho (EQUIPO o un login) y desde cuándo; el periodo se guarda en su navegador.
  historialQuien: '__equipo',
  historialPeriodo: leerPreferencia('historialPeriodo', 'siempre', PERIODOS_HECHAS.map((p) => p.id)),
  // La vista Tokens: de quién (EQUIPO o un login), por semanas o por meses y cuántos atrás; se guarda en su navegador.
  tokensQuien: '__equipo',
  tokensTabla: false,
  tokensEscala: leerPreferencia('tokensEscala', 'semanas', ['semanas', 'meses']),
  tokensRango: {
    semanas: Number(leerPreferencia('tokensRango-semanas', '12', ['8', '12', '26', '52'])),
    meses: Number(leerPreferencia('tokensRango-meses', '12', ['6', '12', '24'])),
  },
  abierta: null,
  borrador: null,
  comentarios: null,
  adjuntos: null, // { id, lista, cargando, error }: los adjuntos de la tarea abierta
  subiendo: null, // { id, nombre, porcentaje, n, total }: la subida en curso
  quitar: null, // { id, adjunto }: el adjunto que se está confirmando quitar
  arrastrando: false,
  dividir: null, // { id, fase: 'confirmar' | 'enviando' }: la división en curso en el detalle
  ocupado: 0,
  version: 0,
  sincronizando: false,
  ultimaSinc: null,
};

/* ---------- utilidades ---------- */

const $ = (sel, raiz = document) => raiz.querySelector(sel);

function h(tag, props, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of hijos.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// append/replaceChildren convierten null en el texto "null": se filtra antes.
function presentes(...xs) {
  return xs.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false);
}

function icono(ruta) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', 'icono');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ruta);
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '1.4');
  p.setAttribute('stroke-linejoin', 'round');
  svg.append(p);
  return svg;
}
const ICONO_COMENTARIO = 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z';
const ICONO_CAMPANA = 'M8 2.2c-2 0-3.6 1.6-3.6 3.7v2.7L3 10.9h10l-1.4-2.3V5.9C11.6 3.8 10 2.2 8 2.2zM6.5 12.6a1.6 1.6 0 0 0 3 0';

function leerPreferencia(clave, porDefecto, permitidos) {
  try {
    const valor = localStorage.getItem(`hub.${clave}`);
    return permitidos.includes(valor) ? valor : porDefecto;
  } catch {
    return porDefecto;
  }
}
function leerLista(clave) {
  try {
    const v = JSON.parse(localStorage.getItem(`hub.${clave}`) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function guardarPreferencia(clave, valor) {
  try {
    localStorage.setItem(`hub.${clave}`, valor);
  } catch {
    // Sin almacenamiento local la preferencia dura hasta recargar.
  }
}

function plano(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function plural(n, uno, varios) {
  return `${n} ${n === 1 ? uno : varios}`;
}

/* ---------- fechas ---------- */

function diasHasta(f) {
  const [y, m, d] = f.split('-').map(Number);
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d) - hoy) / 86400000);
}

function fmtFecha(f) {
  const n = diasHasta(f);
  if (n === 0) return 'hoy';
  if (n === 1) return 'mañana';
  if (n === -1) return 'ayer';
  const [y, m, d] = f.split('-').map(Number);
  const opciones = { day: 'numeric', month: 'short' };
  if (y !== new Date().getFullYear()) opciones.year = 'numeric';
  return new Intl.DateTimeFormat('es-ES', opciones).format(new Date(y, m - 1, d)).replace('.', '');
}

const RTF = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
function relativo(iso) {
  const s = (new Date(iso) - Date.now()) / 1000;
  const abs = Math.abs(s);
  if (abs < 45) return 'ahora mismo';
  const unidades = [['minute', 60, 3600], ['hour', 3600, 86400], ['day', 86400, 2592000], ['month', 2592000, 31536000], ['year', 31536000, Infinity]];
  for (const [u, seg, max] of unidades) if (abs < max) return RTF.format(Math.round(s / seg), u);
  return '';
}

/* ---------- datos ---------- */

function campo(clave) {
  return (E.datos.campos && E.datos.campos[clave]) || null;
}
function opciones(clave) {
  const c = campo(clave);
  return (c && c.opciones) || [];
}
function opcion(clave, id) {
  return (id && opciones(clave).find((o) => o.id === id)) || null;
}
function colorOpcion(o) {
  return (o && COLORES[o.color]) || 'var(--gris)';
}
function estadoDe(t) {
  return t.estado || (opciones('estado')[0] || {}).id || null;
}
function esEstadoHecho(id) {
  const o = opcion('estado', id);
  return Boolean(o && ['hecho', 'done'].includes(plano(o.nombre)));
}
function esHecha(t) {
  return esEstadoHecho(estadoDe(t));
}
// La fase que sigue a la de la tarea, en el orden del tablero: Bandeja, Por hacer, En curso, En revisión y Hecho.
function siguienteEstado(t) {
  const lista = opciones('estado');
  const i = lista.findIndex((o) => o.id === estadoDe(t));
  return i > -1 && i < lista.length - 1 ? lista[i + 1] : null;
}

/* ---------- pendiente de (solo En curso) ---------- */

const PLAZO_CLIENTE_MS = 72 * 3600 * 1000; // el mismo plazo que lib/campos.js
function enCurso(t) {
  const o = opcion('estado', estadoDe(t));
  return Boolean(o && plano(o.nombre) === 'en curso');
}
function esperaCliente(t) {
  const p = opcion('pendiente', t.pendiente);
  return t.clase === 'issue' && enCurso(t) && Boolean(p && plano(p.nombre) === 'cliente');
}
// Cuánto falta para las 72 h (o cuánto hace que vencieron) desde que se marcó «pendiente del cliente».
function cuentaAtras(t) {
  if (!t.pendienteDesde) return null;
  const resta = Date.parse(t.pendienteDesde) + PLAZO_CLIENTE_MS - Date.now();
  const horas = Math.floor(Math.abs(resta) / 3600000);
  const cuanto = horas ? `${horas} h` : 'menos de 1 h';
  return resta > 0 ? { vencida: false, texto: `faltan ${cuanto}` } : { vencida: true, texto: `vencida hace ${cuanto}` };
}
const FECHA_HORA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/* ---------- notificaciones de comentarios ---------- */

// Lo visto se guarda en el navegador de cada uno. La primera vez cuenta como visto todo lo de antes de ayer.
function leerAvisos() {
  try {
    const v = JSON.parse(localStorage.getItem('hub.avisos'));
    if (v && v.base && v.vistos) return v;
  } catch {
    // sin almacenamiento: empieza de cero
  }
  return { base: new Date(Date.now() - 86400000).toISOString(), vistos: {} };
}
function guardarAvisos() {
  try {
    localStorage.setItem('hub.avisos', JSON.stringify(E.avisos));
  } catch {
    // sin almacenamiento, lo visto dura hasta recargar
  }
}
function esRecordatorio(texto) {
  return String(texto || '').startsWith('⏰ **Recordatorio de Cordada:**');
}
// Tareas cuyo último comentario es nuevo para ti: de otro del equipo, o un recordatorio de las 72 h (aunque lo
// dejara tu propia Cordada). Da igual el estado de la tarea.
function avisosPendientes() {
  if (!E.datos || !E.avisos) return [];
  const yo = E.datos.yo.login;
  return E.datos.tareas.filter((t) => {
    const u = t.ultimoComentario;
    if (!u || !u.fecha || (u.autor === yo && !esRecordatorio(u.texto))) return false;
    const visto = Math.max(Date.parse(E.avisos.base), Date.parse(E.avisos.vistos[t.id] || 0) || 0);
    return Date.parse(u.fecha) > visto;
  }).sort((a, b) => Date.parse(b.ultimoComentario.fecha) - Date.parse(a.ultimoComentario.fecha));
}
function marcarVisto(t) {
  if (!t || !t.ultimoComentario || !E.avisos) return;
  E.avisos.vistos[t.id] = t.ultimoComentario.fecha;
  guardarAvisos();
}
function marcarTodoVisto() {
  E.avisos = { base: new Date().toISOString(), vistos: {} };
  guardarAvisos();
}
// El texto de un comentario tal como se lee: sin las marcas ocultas (<!-- … -->) ni los asteriscos del formato.
function textoComentario(texto) {
  return String(texto || '').replace(/<!--[\s\S]*?-->/g, '').replace(/\*\*/g, '').trim();
}
// Lo mismo en una línea corta, para la lista de la campana.
function extracto(texto) {
  return textoComentario(texto).replace(/\s+/g, ' ').slice(0, 140);
}
function periodoHechas() {
  return PERIODOS_HECHAS.find((p) => p.id === E.hechasPeriodo) || PERIODOS_HECHAS[1];
}
// Si una tarea hecha entra en el periodo que enseña la bandeja de Hecho (por cuándo se cerró).
function dentroDelPeriodo(t) {
  const { dias } = periodoHechas();
  const f = t.cerrada || t.actualizada;
  return !dias || !f || Date.now() - new Date(f) < dias * 86400000;
}
function persona(login) {
  return (E.datos.personas || []).find((p) => p.login === login) || { login, apodo: login, avatar: null, color: null };
}
function colorPersona(p) {
  return COLORES_PERSONA[p.color] || 'var(--gris)';
}
function tarea(id) {
  return E.datos.tareas.find((t) => t.id === id) || null;
}
function referencia(t) {
  if (t.clase === 'borrador') return 'Borrador';
  const repo = (t.repo || '').split('/')[1] || '';
  const prefijo = t.clase === 'pr' ? 'PR ' : '';
  return repo === E.datos.repoGeneral ? `${prefijo}#${t.numero}` : `${prefijo}${repo}#${t.numero}`;
}
function esPrioridadAlta(o) {
  const lista = opciones('prioridad');
  return Boolean(o) && lista.indexOf(o) > -1 && lista.indexOf(o) < 2;
}
function ordenPrioridad(t) {
  const i = opciones('prioridad').findIndex((o) => o.id === t.prioridad);
  return i === -1 ? 99 : i;
}
// Las tarjetas van por fecha límite: lo más cercano arriba (las vencidas, las primeras) y sin fecha al final.
// Con la misma fecha, manda la prioridad. Al cambiar una fecha, `aplicar` repinta y la tarjeta sube o baja sola.
function ordenar(lista) {
  return [...lista].sort((a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999')
    || ordenPrioridad(a) - ordenPrioridad(b)
    || (b.actualizada || '').localeCompare(a.actualizada || ''));
}

function filtradas() {
  const f = E.filtros;
  const texto = plano(f.texto.trim());
  return E.datos.tareas.filter((t) => {
    if (f.cliente && (f.cliente === SIN ? t.cliente : t.cliente !== f.cliente)) return false;
    if (f.repo && t.repo !== f.repo) return false;
    if (f.prioridad && t.prioridad !== f.prioridad) return false;
    if (texto && !plano(`${t.titulo} ${t.cuerpo} ${referencia(t)}`).includes(texto)) return false;
    return true;
  });
}

/* ---------- servidor ---------- */

async function pedir(metodo, ruta, cuerpo) {
  let r;
  try {
    r = await fetch(ruta, {
      method: metodo,
      headers: { 'X-Hub': '1', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
  } catch {
    throw Object.assign(new Error('La app local no responde. ¿Sigue abierta la ventana del servidor?'), { codigo: 'sin-servidor' });
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || `Error ${r.status}`), { codigo: d.codigo || null, status: r.status });
  return d;
}

const CODIGOS_PANTALLA = ['sin-sesion', 'sin-permiso-proyectos', 'sin-proyecto', 'sin-org'];

async function sincronizar() {
  if (E.sincronizando || E.ocupado || E.arrastrando) return;
  E.sincronizando = true;
  pintarSinc();
  const version = E.version;
  try {
    const datos = await pedir('GET', '/api/datos');
    // Si alguien guardó algo mientras llegaba esta respuesta, la respuesta ya es vieja: se descarta.
    if (version === E.version) {
      E.datos = datos;
      anunciarNuevos();
    }
    E.error = null;
    E.sinConexion = null;
    E.ultimaSinc = Date.now();
  } catch (e) {
    if (!E.datos || CODIGOS_PANTALLA.includes(e.codigo)) E.error = e;
    else E.sinConexion = e.message;
  } finally {
    E.sincronizando = false;
    pintar();
  }
}

function reemplazar(nueva) {
  E.version++;
  const i = E.datos.tareas.findIndex((t) => t.id === nueva.id);
  if (i === -1) E.datos.tareas.push(nueva);
  else {
    // La tarea que devuelve un cambio no trae cuántos adjuntos tiene (eso llega con la sincronización): se conserva.
    if (nueva.adjuntos === undefined) nueva.adjuntos = E.datos.tareas[i].adjuntos;
    E.datos.tareas[i] = nueva;
  }
}

// Tras cargar, subir o quitar adjuntos, la tarjeta enseña el número nuevo sin esperar a la siguiente sincronización
// (y una sincronización que ya iba de camino, con el número viejo, se descarta).
function contarAdjuntos(id) {
  E.version++;
  const t = tarea(id);
  if (t && E.adjuntos && E.adjuntos.id === id && !E.adjuntos.cargando && !E.adjuntos.error) t.adjuntos = E.adjuntos.lista.length;
}

async function aplicar(id, cambios, mensaje = 'Guardado', accion = null) {
  const t = tarea(id);
  if (!t) return;
  const antes = structuredClone(t);
  E.version++;
  Object.assign(t, cambios);
  if ('estado' in cambios) t.abierta = !esEstadoHecho(cambios.estado);
  E.ocupado++;
  pintar();
  try {
    const { tarea: nueva } = await pedir('PATCH', `/api/tareas/${encodeURIComponent(id)}`, cambios);
    reemplazar(nueva);
    avisar(mensaje, false, accion);
    return true;
  } catch (e) {
    reemplazar(antes);
    avisar(`No se ha guardado: ${e.message}`, true);
    return false;
  } finally {
    E.ocupado--;
    pintar();
  }
}

// accion: { texto, hacer }, un botón en el aviso (p. ej. «Deshacer»). Con botón, el aviso dura más, para que dé tiempo.
function avisar(texto, error = false, accion = null, ms = null) {
  const el = h('div', { class: `aviso${error ? ' aviso-error' : ''}`, role: error ? 'alert' : null }, h('span', { text: texto }));
  if (accion) {
    el.append(h('button', {
      type: 'button', class: 'aviso-accion', text: accion.texto,
      onclick: () => { el.remove(); accion.hacer(); },
    }));
  }
  $('#avisos').append(el);
  setTimeout(() => el.remove(), ms || (error ? 7000 : accion ? 6000 : 2600));
}

/* ---------- piezas ---------- */

function avatar(p, tam = 24) {
  const el = h('span', { class: 'avatar', title: p.apodo, style: { '--tam': `${tam}px`, '--anillo': colorPersona(p) } });
  if (p.avatar) {
    const src = `${p.avatar}${p.avatar.includes('?') ? '&' : '?'}s=${tam * 2}`;
    el.append(h('img', { src, alt: '', loading: 'lazy' }));
  } else {
    el.append(h('span', { class: 'iniciales', text: p.apodo.slice(0, 2) }));
  }
  return el;
}

function pila(logins) {
  if (!logins.length) return null;
  const nombres = logins.map((l) => persona(l).apodo).join(', ');
  return h('span', { class: 'pila', 'aria-label': `Asignada a ${nombres}`, title: nombres }, logins.map((l) => avatar(persona(l), 22)));
}

function chipOpcion(o) {
  return h('span', { class: 'chip' }, h('span', { class: 'punto', style: { '--c': colorOpcion(o) } }), o.nombre);
}

function fecha(t) {
  if (!t.fecha) return null;
  const n = diasHasta(t.fecha);
  const clase = esHecha(t) ? '' : n < 0 ? 'vencida' : n <= 2 ? 'pronto' : '';
  const titulo = n < 0 && !esHecha(t) ? `Vencida: era para el ${t.fecha}` : `Fecha límite: ${t.fecha}`;
  return h('span', { class: clase, title: titulo }, fmtFecha(t.fecha));
}

function barraSegmentos(clase, lista) {
  const conteo = opciones('estado').map((o) => ({ o, n: lista.filter((t) => estadoDe(t) === o.id).length }));
  return h('div', { class: clase, 'aria-hidden': 'true' },
    conteo.filter((c) => c.n).map((c) => h('span', { style: { '--c': colorOpcion(c.o), 'flex-grow': String(c.n) } })));
}

/* ---------- tablero ---------- */

function estructuraTablero() {
  const buscar = h('input', {
    class: 'control buscar', type: 'search', placeholder: 'Buscar tareas', 'aria-label': 'Buscar tareas', id: 'buscar',
    value: E.filtros.texto,
    oninput: (ev) => { E.filtros.texto = ev.target.value; pintarCuerpo(); },
  });
  const selector = (clave, etiqueta) => h('select', {
    class: 'control', 'aria-label': etiqueta, dataset: { filtro: clave },
    onchange: (ev) => { E.filtros[clave] = ev.target.value; pintarCuerpo(); },
  });
  // El título va fuera de la caja y como texto: dentro, con el mismo marco que los botones, parecía pulsable.
  const segmentado = (clave, etiqueta, opcionesSeg) => {
    const grupo = h('div', { class: 'segmentado', role: 'group', 'aria-label': etiqueta },
      opcionesSeg.map(([valor, texto, titulo]) => h('button', {
        type: 'button', dataset: { [clave]: valor }, 'aria-pressed': String(E[clave] === valor), text: texto, title: titulo || null,
        onclick: () => {
          E[clave] = valor;
          guardarPreferencia(clave, valor);
          for (const b of grupo.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset[clave] === valor));
          pintarCuerpo();
        },
      })));
    return h('div', { class: 'ajuste' }, h('span', { class: 'ajuste-titulo', 'aria-hidden': 'true', text: etiqueta }), grupo);
  };
  const agrupar = segmentado('agrupar', 'Agrupar', [['persona', 'Personas'], ['cliente', 'Clientes'], ['nada', 'Nada']]);
  const flujo = segmentado('orientacion', 'Flujo', [
    ['horizontal', 'Horizontal', 'Los estados de izquierda a derecha'],
    ['vertical', 'Vertical', 'Los estados de arriba abajo'],
  ]);
  return [
    h('div', { class: 'filtros' }, buscar, selector('cliente', 'Filtrar por cliente'), selector('repo', 'Filtrar por repo'),
      selector('prioridad', 'Filtrar por prioridad'), h('div', { class: 'ajustes' }, flujo, agrupar)),
    h('div', { class: 'tablero', id: 'cuerpo' }),
    bandejaHechas(),
  ];
}

// Hecho: una bandeja bajo el tablero, plegada o abierta, para que lo terminado no se amontone en las columnas.
// Se le puede soltar una tarjeta para darla por hecha, y sus tarjetas se arrastran de vuelta al tablero para reabrirlas.
function bandejaHechas() {
  const el = h('section', { class: 'hechas', id: 'hechas', 'aria-label': 'Hecho' });
  el.addEventListener('dragover', (ev) => { ev.preventDefault(); el.dataset.encima = ''; });
  el.addEventListener('dragleave', (ev) => { if (!el.contains(ev.relatedTarget)) delete el.dataset.encima; });
  el.addEventListener('drop', (ev) => {
    ev.preventDefault();
    delete el.dataset.encima;
    E.arrastrando = false;
    const hecho = estadoHecho();
    let datos;
    try {
      datos = JSON.parse(ev.dataTransfer.getData('text/plain'));
    } catch {
      return;
    }
    // Sin cambiar de carril: solo pasa a Hecho, y sigue siendo de quien era.
    if (hecho) mover(datos.id, datos.desde, datos.desde, hecho.id);
  });
  return el;
}

function estadoHecho() {
  return opciones('estado').find((o) => esEstadoHecho(o.id)) || null;
}

// forzar: repintar aunque el selector de periodo tenga el foco. Sin eso, una sincronización (cada 30 s) no lo toca:
// cambiarlo de sitio cerraría su desplegable mientras alguien está eligiendo.
function pintarHechas(forzar = false) {
  const caja = $('#hechas');
  if (!caja) return;
  const hecho = estadoHecho();
  caja.hidden = !hecho;
  if (!hecho) return;
  if (!forzar && document.activeElement && document.activeElement.id === 'hechas-periodo') return;
  const enfocado = caja.contains(document.activeElement) ? document.activeElement.id : null;
  const listaVieja = $('.hechas-lista', caja);
  const arriba = listaVieja ? listaVieja.scrollTop : 0;

  const periodo = periodoHechas();
  const visibles = filtradas().filter((t) => esHecha(t) && dentroDelPeriodo(t))
    .sort((a, b) => (b.cerrada || b.actualizada || '').localeCompare(a.cerrada || a.actualizada || ''));
  const abierta = E.hechasAbiertas;

  const cabeza = h('button', {
    type: 'button', class: 'hechas-cabeza', id: 'hechas-cabeza', 'aria-expanded': String(abierta),
    style: { '--color-estado': colorOpcion(hecho) },
    onclick: () => {
      E.hechasAbiertas = !E.hechasAbiertas;
      guardarPreferencia('hechas', E.hechasAbiertas ? 'abierta' : 'plegada');
      pintarHechas();
    },
  },
  h('span', { class: 'hechas-flecha', 'aria-hidden': 'true', text: '▸' }),
  h('span', { class: 'punto', style: { '--c': colorOpcion(hecho) } }),
  hecho.nombre,
  h('span', { class: 'cuenta', text: String(visibles.length) }),
  // Abierta, el periodo ya lo dice su selector.
  abierta ? null : h('span', { class: 'hechas-pista', text: periodo.frase }));

  const pista = h('span', { class: 'hechas-pista hechas-soltar', text: 'Suelta aquí una tarea para darla por hecha' });
  const fila = h('div', { class: 'hechas-fila' }, cabeza, pista,
    abierta ? h('div', { class: 'hechas-ajustes' }, selectorPeriodo(), visibles.length ? agruparHechas() : null) : null);
  const lista = abierta ? h('div', { class: 'hechas-lista' }, contenidoHechas(visibles)) : null;
  caja.replaceChildren(...presentes(fila, lista));
  if (lista) lista.scrollTop = arriba;
  if (enfocado && document.getElementById(enfocado)) document.getElementById(enfocado).focus({ preventScroll: true });
}

function selectorPeriodo() {
  const sel = h('select', {
    class: 'control', id: 'hechas-periodo', 'aria-label': 'Qué terminadas enseñar',
    onchange: (ev) => {
      E.hechasPeriodo = ev.target.value;
      guardarPreferencia('hechasPeriodo', E.hechasPeriodo);
      pintarHechas(true);
    },
  }, PERIODOS_HECHAS.map((p) => h('option', { value: p.id, text: p.texto })));
  sel.value = E.hechasPeriodo;
  return sel;
}

function agruparHechas() {
  const grupo = h('div', { class: 'segmentado', role: 'group', 'aria-label': 'Agrupar lo hecho' },
    [['cliente', 'Clientes'], ['nada', 'Nada']].map(([valor, texto]) => h('button', {
      type: 'button', id: `hechas-agrupar-${valor}`, 'aria-pressed': String(E.hechasAgrupar === valor), text: texto,
      onclick: () => {
        E.hechasAgrupar = valor;
        guardarPreferencia('hechasAgrupar', valor);
        pintarHechas();
      },
    })));
  return h('div', { class: 'ajuste' }, h('span', { class: 'ajuste-titulo', 'aria-hidden': 'true', text: 'Agrupar' }), grupo);
}

// Lo hecho, todo junto o por cliente: en el orden de la lista de clientes y «Sin cliente» al final. Una tarea con un
// cliente que ya no existe va a «Sin cliente», para que no desaparezca. Cada cliente se pliega y se despliega.
function contenidoHechas(visibles) {
  if (!visibles.length) {
    const p = periodoHechas();
    return h('div', { class: 'hechas-vacio', text: p.dias ? `Nada terminado ${p.frase}.` : 'Aún no hay nada terminado.' });
  }
  const c = { tipo: 'hechas', clave: DESDE_HECHAS };
  const tarjetas = (lista) => h('div', { class: 'hechas-tarjetas' }, lista.map((t) => tarjeta(t, c)));
  if (E.hechasAgrupar !== 'cliente') return tarjetas(visibles);
  const grupos = [
    ...opciones('cliente').map((o) => ({ o, lista: visibles.filter((t) => t.cliente === o.id) })),
    { o: null, lista: visibles.filter((t) => !opcion('cliente', t.cliente)) },
  ].filter((g) => g.lista.length);
  return grupos.map((g) => {
    const clave = g.o ? g.o.id : SIN;
    const desplegado = E.hechasGrupos.has(clave);
    return h('section', { class: 'hechas-grupo', 'aria-label': g.o ? g.o.nombre : 'Sin cliente' },
      h('h3', { class: 'hechas-grupo-titulo' }, h('button', {
        type: 'button', class: 'hechas-grupo-boton', id: `hechas-grupo-${clave}`, 'aria-expanded': String(desplegado),
        onclick: () => {
          if (desplegado) E.hechasGrupos.delete(clave);
          else E.hechasGrupos.add(clave);
          guardarPreferencia('hechasGrupos', JSON.stringify([...E.hechasGrupos]));
          pintarHechas();
        },
      },
      h('span', { class: 'hechas-flecha', 'aria-hidden': 'true', text: '▸' }),
      h('span', { class: 'muestra', style: { '--c': g.o ? colorOpcion(g.o) : 'var(--gris)' } }),
      g.o ? g.o.nombre : 'Sin cliente',
      h('span', { class: 'cuenta', text: String(g.lista.length) }))),
      desplegado ? tarjetas(g.lista) : null);
  });
}

function actualizarFiltros() {
  const rellenar = (sel, todas, lista) => {
    if (!sel || document.activeElement === sel) return;
    const valor = E.filtros[sel.dataset.filtro];
    sel.replaceChildren(h('option', { value: '', text: todas }), ...lista.map(([v, t]) => h('option', { value: v, text: t })));
    sel.value = lista.some(([v]) => v === valor) ? valor : '';
    E.filtros[sel.dataset.filtro] = sel.value;
  };
  const vista = $('#vista');
  rellenar($('[data-filtro="cliente"]', vista), 'Todos los clientes',
    [...opciones('cliente').map((o) => [o.id, o.nombre]), [SIN, 'Sin cliente']]);
  const reposConTareas = [...new Set(E.datos.tareas.map((t) => t.repo).filter(Boolean))];
  rellenar($('[data-filtro="repo"]', vista), 'Todos los repos', reposConTareas.map((r) => [r, r.split('/')[1]]));
  rellenar($('[data-filtro="prioridad"]', vista), 'Cualquier prioridad', opciones('prioridad').map((o) => [o.id, o.nombre]));
}

function carriles(lista) {
  if (E.agrupar === 'persona') {
    const yo = E.datos.yo.login;
    const logins = new Set(E.datos.personas.map((p) => p.login));
    for (const t of lista) for (const l of t.asignados) logins.add(l);
    const orden = [...logins].sort((a, b) => (a === yo ? -1 : b === yo ? 1 : persona(a).apodo.localeCompare(persona(b).apodo, 'es')));
    return [
      ...orden.map((login) => ({ clave: login, tipo: 'persona', p: persona(login), tareas: lista.filter((t) => t.asignados.includes(login)) })),
      { clave: SIN, tipo: 'nadie', tareas: lista.filter((t) => !t.asignados.length) },
    ];
  }
  if (E.agrupar === 'cliente') {
    const filas = opciones('cliente').map((o) => ({ clave: o.id, tipo: 'cliente', o, tareas: lista.filter((t) => t.cliente === o.id) }));
    const sin = lista.filter((t) => !t.cliente);
    return [...filas, { clave: SIN, tipo: 'sin-cliente', tareas: sin }];
  }
  return [{ clave: SIN, tipo: 'todas', tareas: lista }];
}

// «Tokens quemados»: los de Claude Code desde el lunes. Cada uno los publica desde su ordenador cada 5 minutos.
const COMPACTO = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 });
const ENTERO = new Intl.NumberFormat('es-ES');
function tokensQuemados(p) {
  if (!p.tokens || !p.tokens.total) return null;
  const { total, cache } = p.tokens;
  return h('span', {
    class: 'tokens',
    title: `${ENTERO.format(total)} tokens de Claude Code desde el lunes, ${ENTERO.format(cache)} de ellos leídos de la caché. Se actualiza cada 5 minutos.`,
    text: `🔥 ${COMPACTO.format(total)} tokens quemados`,
  });
}

function cabezaCarril(c) {
  const abiertas = c.tareas.filter((t) => !esHecha(t));
  const sub = h('div', { class: 'carril-sub', text: plural(abiertas.length, 'abierta', 'abiertas') });
  let quien;
  if (c.tipo === 'persona') {
    quien = h('div', { class: 'carril-quien' }, avatar(c.p, 30),
      h('div', { class: 'carril-nombre' }, h('span', { class: 'apodo', text: c.p.apodo }), tokensQuemados(c.p)));
  }
  else if (c.tipo === 'cliente') quien = h('div', { class: 'carril-quien' }, h('span', { class: 'muestra', style: { '--c': colorOpcion(c.o) } }), h('span', { class: 'carril-cliente', text: c.o.nombre }));
  else quien = h('div', { class: 'carril-cliente', text: c.tipo === 'nadie' ? 'Sin asignar' : 'Sin cliente' });
  return h('div', { class: 'cabeza-carril', style: c.tipo === 'persona' ? { '--anillo': colorPersona(c.p) } : null }, quien, sub, barraSegmentos('carga', abiertas));
}

function tarjeta(t, c) {
  const prio = opcion('prioridad', t.prioridad);
  const cli = opcion('cliente', t.cliente);
  const hecha = esHecha(t);
  // En la fila de una persona, las suyas solas no llevan cara, y las compartidas llevan la de todos, empezando por la
  // suya. Si solo salían los demás, una tarea de dos parecería solo del otro.
  const gente = c.tipo !== 'persona' ? t.asignados
    : t.asignados.length > 1 ? [c.clave, ...t.asignados.filter((l) => l !== c.clave)] : [];
  const espera = esperaCliente(t) ? cuentaAtras(t) : null;
  const pend = enCurso(t) ? opcion('pendiente', t.pendiente) : null;
  const clases = ['tarjeta', hecha && 'tarjeta-hecha', espera && 'tarjeta-cliente', espera && espera.vencida && 'tarjeta-vencida'];
  const el = h('div', {
    class: clases.filter(Boolean).join(' '),
    role: 'button',
    tabindex: '0',
    draggable: 'true',
    'aria-current': E.abierta === t.id ? 'true' : null,
    dataset: { id: t.id },
    onclick: () => abrirTarea(t.id),
    onkeydown: (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrirTarea(t.id); }
    },
    ondragstart: (ev) => {
      ev.dataTransfer.setData('text/plain', JSON.stringify({ id: t.id, desde: c.clave }));
      ev.dataTransfer.effectAllowed = 'move';
      E.arrastrando = true;
      el.classList.add('arrastrando');
    },
    ondragend: () => {
      E.arrastrando = false;
      el.classList.remove('arrastrando');
    },
  });
  if (esPrioridadAlta(prio)) {
    el.dataset.prioridad = prio.nombre;
    el.style.setProperty('--c-prioridad', colorOpcion(prio));
  }
  const meta = h('div', { class: 'meta' },
    espera ? h('span', {
      class: `chip-cliente${espera.vencida ? ' vencida' : ''}`,
      title: `Pendiente del cliente desde el ${FECHA_HORA.format(new Date(t.pendienteDesde))}. A las 72 h, Cordada deja un recordatorio a sus responsables.`,
      text: `${espera.vencida ? '⏰' : '⏳'} Cliente, ${espera.texto}`,
    }) : pend ? h('span', { class: 'chip', title: 'Pendiente de nosotros', text: pend.nombre }) : null,
    esPrioridadAlta(prio) ? h('span', { class: 'prioridad-alta', text: prio.nombre }) : null,
    // El cliente no se repite en la tarjeta si ya lo dice su fila (o su grupo, en la bandeja de Hecho).
    cli && (c.tipo === 'hechas' ? E.hechasAgrupar !== 'cliente' : E.agrupar !== 'cliente') ? chipOpcion(cli) : null,
    fecha(t),
    t.comentarios ? h('span', { class: 'chip', title: plural(t.comentarios, 'comentario', 'comentarios') }, icono(ICONO_COMENTARIO), String(t.comentarios)) : null,
    t.adjuntos ? h('span', { class: 'chip', title: plural(t.adjuntos, 'archivo adjunto', 'archivos adjuntos') }, '📎', String(t.adjuntos)) : null);
  el.append(...presentes(
    h('div', { class: 'tarjeta-titulo', text: t.titulo }),
    meta.childNodes.length ? meta : null,
    h('div', { class: 'pie-tarjeta' }, h('span', { class: 'meta', text: referencia(t) }),
      h('div', { class: 'pie-derecha' }, pila(gente), botonAvanzar(t))),
  ));
  return el;
}

// El botón de la tarjeta que la pasa a la fase siguiente. Las de Hecho no lo llevan: ya no hay más.
function botonAvanzar(t) {
  const sig = esHecha(t) ? null : siguienteEstado(t);
  if (!sig) return null;
  const final = esEstadoHecho(sig.id);
  return h('button', {
    type: 'button',
    class: `avanzar${final ? ' avanzar-final' : ''}`,
    title: `Pasar a ${sig.nombre}`,
    'aria-label': `Pasar «${t.titulo}» a ${sig.nombre}`,
    style: { '--c': colorOpcion(sig) },
    draggable: 'false',
    text: `${final ? '✓' : '→'} ${sig.nombre}`,
    onclick: (ev) => { ev.stopPropagation(); avanzar(t.id); },
    // Intro y espacio pulsan el botón, no abren la tarjeta.
    onkeydown: (ev) => ev.stopPropagation(),
  });
}

function avanzar(id) {
  const t = tarea(id);
  const sig = t && !esHecha(t) ? siguienteEstado(t) : null;
  // Al avanzar, la tarjeta salta a la columna siguiente y otra ocupa su sitio: un doble clic no debe mover esa otra.
  if (!sig || Date.now() - E.ultimoAvance < 700) return;
  E.ultimoAvance = Date.now();
  const antes = opcion('estado', estadoDe(t));
  aplicar(id, { estado: sig.id }, `Movida a ${sig.nombre}`, antes ? {
    texto: 'Deshacer',
    hacer: () => aplicar(id, { estado: antes.id }, `Vuelve a ${antes.nombre}`),
  } : null);
}

function celda(c, estado, lista) {
  const el = h('div', { class: 'celda', dataset: { carril: c.clave, estado: estado.id } });
  el.append(...ordenar(lista).map((t) => tarjeta(t, c)));
  el.addEventListener('dragover', (ev) => { ev.preventDefault(); el.dataset.encima = ''; });
  el.addEventListener('dragleave', () => delete el.dataset.encima);
  el.addEventListener('drop', (ev) => {
    ev.preventDefault();
    delete el.dataset.encima;
    E.arrastrando = false;
    let datos;
    try {
      datos = JSON.parse(ev.dataTransfer.getData('text/plain'));
    } catch {
      return;
    }
    mover(datos.id, datos.desde, c.clave, estado.id);
  });
  return el;
}

function mover(id, desde, hacia, estadoId) {
  const t = tarea(id);
  if (!t) return;
  const cambios = {};
  if (estadoDe(t) !== estadoId) cambios.estado = estadoId;
  if (desde !== hacia) {
    if (E.agrupar === 'persona') {
      // Desde la bandeja de Hecho no se sabe de qué fila venía: se añade la persona de destino y no se quita a nadie.
      if (hacia === SIN) cambios.asignados = [];
      else if (desde === DESDE_HECHAS) {
        if (!t.asignados.includes(hacia)) cambios.asignados = [...t.asignados, hacia];
      } else cambios.asignados = [...new Set([...t.asignados.filter((l) => l !== desde), hacia])];
    } else if (E.agrupar === 'cliente') {
      const cliente = hacia === SIN ? null : hacia;
      if (desde !== DESDE_HECHAS || cliente !== (t.cliente || null)) cambios.cliente = cliente;
    }
  }
  if (!Object.keys(cambios).length) return;
  const o = opcion('estado', cambios.estado);
  aplicar(id, cambios, o ? `Movida a ${o.nombre}` : 'Guardado');
}

function contenidoTablero() {
  // Hecho no tiene columna (ni fila, en vertical): va en su bandeja, debajo (pintarHechas).
  const estados = opciones('estado').filter((o) => !esEstadoHecho(o.id));
  const lista = filtradas();
  if (!E.datos.tareas.length) {
    return [h('div', { class: 'pagina' }, h('div', { class: 'vacio' }, 'Aún no hay tareas. Crea la primera con Nueva tarea o pulsando la tecla N.'))];
  }
  const filas = carriles(lista);
  const conCarril = E.agrupar !== 'nada';
  const cuenta = (o) => lista.filter((t) => estadoDe(t) === o.id).length;
  const delEstado = (c, o) => c.tareas.filter((t) => estadoDe(t) === o.id);

  if (E.orientacion === 'vertical') {
    // Traspuesto: una fila por estado, de arriba abajo, y una columna por persona (o cliente).
    const rejilla = h('div', {
      class: `rejilla vertical${conCarril ? '' : ' sin-carril'}`,
      style: { '--cols': String(conCarril ? filas.length : 1) },
    });
    if (conCarril) rejilla.append(h('div', { class: 'esquina' }), ...filas.map(cabezaCarril));
    for (const o of estados) {
      rejilla.append(cabezaEstado(o, cuenta(o), 'cabeza-fila'));
      for (const c of filas) rejilla.append(celda(c, o, delEstado(c, o)));
    }
    return [rejilla];
  }

  const rejilla = h('div', { class: `rejilla${conCarril ? ' con-carril' : ''}`, style: { '--cols': String(estados.length) } });
  if (conCarril) rejilla.append(h('div', { class: 'esquina' }));
  for (const o of estados) rejilla.append(cabezaEstado(o, cuenta(o), 'cabeza-col'));
  for (const c of filas) {
    if (conCarril) rejilla.append(cabezaCarril(c));
    for (const o of estados) rejilla.append(celda(c, o, delEstado(c, o)));
  }
  return [rejilla];
}

function cabezaEstado(o, n, clase) {
  return h('div', { class: clase, style: { '--color-estado': colorOpcion(o) }, title: o.descripcion || null },
    h('span', { class: 'punto', style: { '--c': colorOpcion(o) } }), o.nombre, h('span', { class: 'cuenta', text: String(n) }));
}

/* ---------- mis tareas ---------- */

function contenidoMisTareas() {
  const login = E.persona || E.datos.yo.login;
  const soyYo = login === E.datos.yo.login;
  const p = persona(login);
  const mias = E.datos.tareas.filter((t) => t.asignados.includes(login));
  const abiertas = mias.filter((t) => !esHecha(t));
  const grupos = [
    ['Atrasadas', abiertas.filter((t) => t.fecha && diasHasta(t.fecha) < 0)],
    ['Esta semana', abiertas.filter((t) => t.fecha && diasHasta(t.fecha) >= 0 && diasHasta(t.fecha) <= 7)],
    ['Más adelante', abiertas.filter((t) => t.fecha && diasHasta(t.fecha) > 7)],
    ['Sin fecha', abiertas.filter((t) => !t.fecha)],
  ];
  const primerEstado = (opciones('estado')[0] || {}).id;
  const sinDueno = E.datos.tareas.filter((t) => estadoDe(t) === primerEstado && !t.asignados.length);
  const hechas = mias.filter((t) => esHecha(t) && t.cerrada && Date.now() - new Date(t.cerrada) < 7 * 86400000);
  const atrasadas = grupos[0][1].length;

  const elegir = h('div', { class: 'personas', role: 'group', 'aria-label': 'Ver las tareas de' },
    E.datos.personas.map((x) => h('button', {
      type: 'button', class: 'persona-boton', 'aria-pressed': String(x.login === login),
      style: { '--anillo': colorPersona(x) },
      onclick: () => { E.persona = x.login; pintarCuerpo(); },
    }, avatar(x, 28), h('span', { class: 'apodo', text: x.apodo }))));

  const resumen = abiertas.length
    ? `${plural(abiertas.length, 'tarea abierta', 'tareas abiertas')}${atrasadas ? `, ${atrasadas} atrasada${atrasadas === 1 ? '' : 's'}` : ''}.`
    : 'Nada abierto.';

  return [h('div', { class: 'pagina' },
    elegir,
    h('h1', { text: soyYo ? 'Tus tareas' : `Tareas de ${p.apodo}` }),
    h('p', { class: 'entradilla', text: resumen }),
    sinDueno.length ? h('div', { class: 'nota' },
      h('span', { text: `${plural(sinDueno.length, 'petición espera', 'peticiones esperan')} en la bandeja sin nadie asignado.` }),
      h('button', { class: 'boton', type: 'button', text: 'Repartirlas en el tablero', onclick: () => { E.agrupar = 'persona'; irA('tablero'); } })) : null,
    abiertas.length ? null : h('div', { class: 'vacio', text: soyYo ? 'No tienes nada asignado. Mira la bandeja o crea una tarea.' : `${p.apodo} no tiene nada asignado.` }),
    grupos.filter(([, l]) => l.length).map(([titulo, l]) => h('section', { class: 'seccion' },
      h('h2', {}, titulo, h('span', { class: 'cuenta', text: String(l.length) })),
      h('div', { class: 'lista' }, ordenarPorFecha(l).map(fila)))),
    hechas.length ? h('details', { class: 'seccion' },
      h('summary', { text: `Hechas en los últimos 7 días (${hechas.length})` }),
      h('div', { class: 'lista' }, hechas.map(fila))) : null,
  )];
}

function ordenarPorFecha(lista) {
  return [...lista].sort((a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999') || ordenPrioridad(a) - ordenPrioridad(b));
}

function fila(t) {
  const est = opcion('estado', estadoDe(t));
  const cli = opcion('cliente', t.cliente);
  return h('button', { type: 'button', class: 'fila', onclick: () => abrirTarea(t.id) },
    h('span', { class: 'celda-suave solo-ancho' }, est ? chipOpcion(est) : null),
    h('span', { class: 'tarjeta-titulo' }, t.titulo,
      t.adjuntos ? h('span', { class: 'clip', title: plural(t.adjuntos, 'archivo adjunto', 'archivos adjuntos'), text: ' 📎' }) : null),
    h('span', { class: 'celda-suave solo-ancho' }, cli ? chipOpcion(cli) : null),
    h('span', { class: 'celda-suave' }, fecha(t)),
    h('span', { class: 'celda-suave solo-ancho', text: referencia(t) }));
}

/* ---------- historial ---------- */

// Todo lo terminado, del equipo entero o de cada uno, por meses, y una copia para descargar. Las tareas viven en
// GitHub como issues cerradas: esto las enseña y las copia, no las guarda aparte. Una issue cerrada como «no
// planeada» o duplicada no cuenta, porque no se hizo, aunque el tablero la pase a Hecho al cerrarse. Una tarea de
// varios cuenta para cada uno, y una vez para el equipo.
const EQUIPO = '__equipo';
const NO_HECHAS = new Set(['NOT_PLANNED', 'DUPLICATE', 'SIN_FUSIONAR']);
function cuandoSeHizo(t) {
  return t.cerrada || t.actualizada || '';
}
// El día en que se hizo, en la hora del navegador, como AAAA-MM-DD: el mes de la lista y la fecha del CSV salen de
// aquí, y no del ISO en UTC, que pondría en noviembre algo cerrado el 1 de diciembre a las 00:30.
function diaLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function contenidoHistorial() {
  const periodo = PERIODOS_HECHAS.find((p) => p.id === E.historialPeriodo) || PERIODOS_HECHAS[PERIODOS_HECHAS.length - 1];
  const enPeriodo = (t) => !periodo.dias || !cuandoSeHizo(t) || Date.now() - new Date(cuandoSeHizo(t)) < periodo.dias * 86400000;
  const cerradas = E.datos.tareas.filter((t) => esHecha(t) && enPeriodo(t));
  const sinHacer = cerradas.filter((t) => NO_HECHAS.has(t.motivoCierre)).length;
  const hechas = cerradas.filter((t) => !NO_HECHAS.has(t.motivoCierre))
    .sort((a, b) => cuandoSeHizo(b).localeCompare(cuandoSeHizo(a)));
  const quien = E.historialQuien === EQUIPO || E.datos.personas.some((p) => p.login === E.historialQuien) ? E.historialQuien : EQUIPO;
  const de = (login) => hechas.filter((t) => t.asignados.includes(login));
  const lista = quien === EQUIPO ? hechas : de(quien);
  const elegir = (valor) => () => { E.historialQuien = valor; pintarCuerpo(); };

  const botones = h('div', { class: 'personas', role: 'group', 'aria-label': 'Ver lo hecho por' },
    h('button', { type: 'button', class: 'persona-boton equipo-boton', 'aria-pressed': String(quien === EQUIPO), onclick: elegir(EQUIPO) },
      h('span', { class: 'apodo', text: 'Equipo' }), h('span', { class: 'cuenta', text: String(hechas.length) })),
    E.datos.personas.map((x) => h('button', {
      type: 'button', class: 'persona-boton', 'aria-pressed': String(x.login === quien),
      style: { '--anillo': colorPersona(x) }, onclick: elegir(x.login),
    }, avatar(x, 28), h('span', { class: 'apodo', text: x.apodo }), h('span', { class: 'cuenta', text: String(de(x.login).length) }))));

  const periodoSel = h('select', {
    class: 'control', 'aria-label': 'Desde cuándo',
    onchange: (ev) => {
      E.historialPeriodo = ev.target.value;
      guardarPreferencia('historialPeriodo', E.historialPeriodo);
      pintarCuerpo();
    },
  }, PERIODOS_HECHAS.map((p) => h('option', { value: p.id, text: p.texto })));
  periodoSel.value = periodo.id;

  const nombre = quien === EQUIPO ? 'el equipo' : quien === E.datos.yo.login ? 'ti' : persona(quien).apodo;
  const resumen = `${plural(lista.length, 'tarea hecha', 'tareas hechas')} por ${nombre} ${periodo.frase}.`
    + (quien === EQUIPO && sinHacer ? ` ${plural(sinHacer, 'cerrada sin hacerse', 'cerradas sin hacerse')} (descartadas o duplicadas) no ${sinHacer === 1 ? 'cuenta' : 'cuentan'}.` : '');

  const meses = new Map();
  for (const t of lista) {
    const clave = diaLocal(cuandoSeHizo(t)).slice(0, 7) || 'sin-fecha';
    if (!meses.has(clave)) meses.set(clave, []);
    meses.get(clave).push(t);
  }
  const nombreMes = (clave) => {
    if (clave === 'sin-fecha') return 'Sin fecha';
    const [a, m] = clave.split('-').map(Number);
    const texto = new Date(a, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  };

  return [h('div', { class: 'pagina' },
    botones,
    h('h1', { text: 'Historial' }),
    h('p', { class: 'entradilla', text: resumen }),
    h('div', { class: 'historial-ajustes' }, periodoSel,
      lista.length ? h('button', {
        class: 'boton', type: 'button', text: 'Descargar esta lista',
        title: 'Una copia en CSV, que abre Excel', onclick: () => descargarHistorial(lista, quien),
      }) : null),
    lista.length ? [...meses].map(([clave, ts]) => h('section', { class: 'seccion' },
      h('h2', {}, nombreMes(clave), h('span', { class: 'cuenta', text: String(ts.length) })),
      h('div', { class: 'lista' }, ts.map(filaHecha))))
      : h('div', { class: 'vacio', text: `Nada terminado ${periodo.frase}.` }),
  )];
}

function filaHecha(t) {
  const cli = opcion('cliente', t.cliente);
  const cuando = cuandoSeHizo(t);
  return h('button', { type: 'button', class: 'fila', onclick: () => abrirTarea(t.id) },
    h('span', { class: 'celda-suave solo-ancho', text: cuando ? new Date(cuando).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '' }),
    h('span', { class: 'tarjeta-titulo' }, t.titulo),
    h('span', { class: 'celda-suave solo-ancho' }, cli ? chipOpcion(cli) : null),
    h('span', { class: 'celda-suave' }, pila(t.asignados)),
    h('span', { class: 'celda-suave solo-ancho', text: referencia(t) }));
}

// La lista que se ve, en CSV con «;» y BOM, como lo abre Excel en España. Una celda que empieza por = + - @ va con un
// apóstrofo delante: Excel la leería como fórmula, y el título lo escribe cualquiera.
function descargarHistorial(lista, quien) {
  const celda = (v) => {
    const s = String(v ?? '');
    return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  const filas = [['Terminada', 'Tarea', 'Responsables', 'Cliente', 'Fase', 'Repo', 'Número', 'Enlace'],
    ...lista.map((t) => [diaLocal(cuandoSeHizo(t)), t.titulo, t.asignados.map((l) => persona(l).apodo).join(', '),
      (opcion('cliente', t.cliente) || {}).nombre || '', (opcion('fase', t.fase) || {}).nombre || '',
      (t.repo || '').split('/')[1] || '', t.numero ?? '', t.url || ''])];
  const csv = `\ufeff${filas.map((f) => f.map(celda).join(';')).join('\r\n')}\r\n`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const quienes = quien === EQUIPO ? 'equipo'
    : persona(quien).apodo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const a = h('a', { href: url, download: `cordada-historial-${quienes}-${diaLocal(new Date().toISOString())}.csv`, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ---------- tokens ---------- */

// Tokens: el histórico de los «tokens quemados» de Claude Code, por semanas y por meses, del equipo o de cada uno,
// con su gráfica y sus cifras. Cada Cordada cuenta los de su ordenador y publica en el README del tablero el total de
// cada semana y de cada mes (`historialTokens` en los datos); aquí solo se dibujan. El histórico empieza con lo que
// guarda Claude Code en cada ordenador (de serie, el último mes) y crece desde ahí.
const ESCALAS_TOKENS = {
  semanas: { rangos: [8, 12, 26, 52], deSerie: 12, nombre: 'semanas' },
  meses: { rangos: [6, 12, 24], deSerie: 12, nombre: 'meses' },
};
// En la gráfica, quien no tiene color en hub.config.json va en amarillo: el gris se confunde con la rejilla.
const colorSerie = (p) => COLORES_PERSONA[p.color] || 'var(--sun)';
const NOMBRE_MES = (a, m, largo) => {
  const t = new Date(a, m - 1, 1).toLocaleDateString('es-ES', largo ? { month: 'long', year: 'numeric' } : { month: 'short' });
  return t.charAt(0).toUpperCase() + t.slice(1).replace('.', '');
};

// Las claves de los últimos n periodos, del más antiguo al actual, en la hora del navegador (como las cuenta el servidor).
function periodosTokens(escala, n, hoy = new Date()) {
  const dos = (x) => String(x).padStart(2, '0');
  const r = [];
  if (escala === 'semanas') {
    const lunes = new Date(hoy);
    lunes.setHours(0, 0, 0, 0);
    lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7));
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(lunes);
      d.setDate(d.getDate() - 7 * i);
      r.push({
        clave: `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`,
        corto: d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', ''),
        largo: `Semana del ${d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}`,
        actual: i === 0,
      });
    }
  } else {
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
      const a = d.getFullYear();
      const m = d.getMonth() + 1;
      r.push({
        clave: `${a}-${dos(m)}`,
        corto: m === 1 || i === n - 1 ? `${NOMBRE_MES(a, m)} ${String(a).slice(2)}` : NOMBRE_MES(a, m),
        largo: NOMBRE_MES(a, m, true),
        actual: i === 0,
      });
    }
  }
  return r;
}

// Los tokens de una persona en un periodo: [total, caché], o null si no publicó nada para él.
function tokensDe(login, escala, clave) {
  const hist = (E.datos.historialTokens || {})[login];
  const serie = hist && hist[escala === 'semanas' ? 's' : 'm'];
  return (serie && serie[clave]) || null;
}

function contenidoTokens() {
  const escala = ESCALAS_TOKENS[E.tokensEscala] ? E.tokensEscala : 'semanas';
  const conf = ESCALAS_TOKENS[escala];
  const rango = conf.rangos.includes(E.tokensRango[escala]) ? E.tokensRango[escala] : conf.deSerie;
  const hist = E.datos.historialTokens || {};
  const conDatos = E.datos.personas.filter((p) => hist[p.login]);
  const quien = E.tokensQuien === EQUIPO || conDatos.some((p) => p.login === E.tokensQuien) ? E.tokensQuien : EQUIPO;
  const series = quien === EQUIPO ? conDatos : conDatos.filter((p) => p.login === quien);
  const elegir = (valor) => () => { E.tokensQuien = valor; pintarCuerpo(); };
  const semanaActual = (login) => { const v = tokensDe(login, 'semanas', periodosTokens('semanas', 1)[0].clave); return v ? v[0] : 0; };

  const botones = h('div', { class: 'personas', role: 'group', 'aria-label': 'Ver los tokens de' },
    h('button', { type: 'button', class: 'persona-boton equipo-boton', 'aria-pressed': String(quien === EQUIPO), onclick: elegir(EQUIPO), title: 'Esta semana, todo el equipo' },
      h('span', { class: 'apodo', text: 'Equipo' }),
      h('span', { class: 'cuenta', text: COMPACTO.format(conDatos.reduce((s, p) => s + semanaActual(p.login), 0)) })),
    conDatos.map((x) => h('button', {
      type: 'button', class: 'persona-boton', 'aria-pressed': String(x.login === quien), title: 'Esta semana',
      style: { '--anillo': colorPersona(x) }, onclick: elegir(x.login),
    }, avatar(x, 28), h('span', { class: 'apodo', text: x.apodo }), h('span', { class: 'cuenta', text: COMPACTO.format(semanaActual(x.login)) }))));

  const escalaBotones = h('div', { class: 'segmentado', role: 'group', 'aria-label': 'Agrupar por' },
    ['semanas', 'meses'].map((e) => h('button', {
      type: 'button', 'aria-pressed': String(e === escala), text: e === 'semanas' ? 'Por semanas' : 'Por meses',
      onclick: () => { E.tokensEscala = e; guardarPreferencia('tokensEscala', e); pintarCuerpo(); },
    })));
  const rangoSel = h('select', {
    class: 'control', 'aria-label': 'Cuánto tiempo atrás',
    onchange: (ev) => {
      E.tokensRango[escala] = Number(ev.target.value);
      guardarPreferencia(`tokensRango-${escala}`, ev.target.value);
      pintarCuerpo();
    },
  }, conf.rangos.map((n) => h('option', { value: String(n), text: `Últimas ${n} ${conf.nombre}` })));
  rangoSel.value = String(rango);

  const nombre = quien === EQUIPO ? 'el equipo' : quien === E.datos.yo.login ? 'ti' : persona(quien).apodo;
  const cabecera = [
    botones,
    h('h1', { text: 'Tokens' }),
    h('p', { class: 'entradilla', text: `Los tokens de Claude Code que ha quemado ${nombre}, por ${conf.nombre}. Cada Cordada cuenta los de su ordenador y los publica cada 5 minutos; el histórico empieza con lo que guarda Claude Code en cada ordenador (de serie, el último mes) y crece desde ahí. Solo salen cifras: nunca el texto de las conversaciones.` }),
  ];
  if (!conDatos.length) {
    return [h('div', { class: 'pagina' }, cabecera,
      h('div', { class: 'vacio', text: 'Aún no hay tokens publicados. Aparecen cuando alguien tiene Cordada abierta con esta versión.' }))];
  }

  const suma = (esc, clave) => {
    let total = 0;
    let cache = 0;
    let alguno = false;
    for (const p of series) {
      const v = tokensDe(p.login, esc, clave);
      if (v) { total += v[0]; cache += v[1]; alguno = true; }
    }
    return alguno ? { total, cache } : null;
  };
  const [semPasada2, semPasada, semActual] = periodosTokens('semanas', 3);
  const [mesPasado, mesActual] = periodosTokens('meses', 2);
  const ult4 = periodosTokens('semanas', 5).slice(0, 4).map((p) => suma('semanas', p.clave)).filter(Boolean);
  const pasada = suma('semanas', semPasada.clave);
  const antes = suma('semanas', semPasada2.clave);
  const cambio = pasada && antes && antes.total ? Math.round((pasada.total / antes.total - 1) * 100) : null;
  const ficha = (etiqueta, v, nota) => h('div', { class: 'ficha' },
    h('div', { class: 'ficha-etiqueta', text: etiqueta }),
    h('div', { class: 'ficha-valor', text: v == null ? '—' : COMPACTO.format(v), title: v == null ? 'Sin datos' : `${ENTERO.format(v)} tokens` }),
    nota ? h('div', { class: 'ficha-nota', text: nota }) : null);
  const mes = suma('meses', mesActual.clave);
  const fichas = h('div', { class: 'fichas' },
    ficha('Esta semana', (suma('semanas', semActual.clave) || {}).total, 'desde el lunes'),
    ficha('Semana pasada', pasada && pasada.total, cambio == null ? null : `${cambio > 0 ? '+' : cambio < 0 ? '−' : '±'}${Math.abs(cambio)} % sobre la anterior`),
    ficha(`En ${mesActual.largo.split(' ')[0].toLowerCase()}`, mes && mes.total, mesPasado && suma('meses', mesPasado.clave) ? `${COMPACTO.format(suma('meses', mesPasado.clave).total)} en ${mesPasado.largo.split(' ')[0].toLowerCase()}` : 'en lo que va de mes'),
    ficha('Media semanal', ult4.length ? Math.round(ult4.reduce((s, v) => s + v.total, 0) / ult4.length) : null,
      ult4.length ? `de las ${ult4.length === 1 ? 'última semana completa' : `últimas ${ult4.length} semanas completas`}` : null));

  const periodos = periodosTokens(escala, rango);
  const filas = periodos.map((p) => ({ ...p, partes: series.map((x) => ({ p: x, v: tokensDe(x.login, escala, p.clave) })) }));

  const ajustes = h('div', { class: 'historial-ajustes' }, escalaBotones, rangoSel);
  return [h('div', { class: 'pagina' },
    cabecera, fichas, ajustes,
    graficaTokens(filas, escala, quien === EQUIPO && series.length > 1),
    tablaTokens(filas, escala, series, quien === EQUIPO && series.length > 1))];
}

// Columnas apiladas por persona (o una sola serie), con su rejilla, su leyenda y un globo al pasar por encima.
function graficaTokens(filas, escala, apilada) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, ...hijos) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, v);
    for (const c of hijos.flat()) if (c) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return el;
  };
  const ANCHO = 760;
  const ALTO = 280;
  const M = { arriba: 12, derecha: 24, abajo: 28, izquierda: 52 };
  const area = { w: ANCHO - M.izquierda - M.derecha, h: ALTO - M.arriba - M.abajo };
  const totales = filas.map((f) => f.partes.reduce((t, x) => t + (x.v ? x.v[0] : 0), 0));
  const maximo = Math.max(...totales, 0);

  // Una escala redonda: 1, 2 o 5 por una potencia de diez, con 4 o 5 rayas.
  const paso = (() => {
    if (!maximo) return 1;
    const bruto = maximo / 4;
    const pot = 10 ** Math.floor(Math.log10(bruto));
    return [1, 2, 2.5, 5, 10].map((k) => k * pot).find((k) => k >= bruto);
  })();
  const tope = Math.max(paso, Math.ceil(maximo / paso) * paso);
  const y = (v) => M.arriba + area.h - (v / tope) * area.h;
  const hueco = area.w / filas.length;
  const ancho = Math.max(3, Math.min(24, hueco * 0.62));

  const rejilla = [];
  for (let v = 0; v <= tope + paso / 2; v += paso) {
    rejilla.push(s('line', { class: 'g-rejilla', x1: M.izquierda, x2: ANCHO - M.derecha, y1: y(v), y2: y(v) }));
    rejilla.push(s('text', { class: 'g-eje', x: M.izquierda - 8, y: y(v) + 4, 'text-anchor': 'end' }, v ? COMPACTO.format(v) : '0'));
  }

  // Columna con la punta redondeada (4 px) y la base recta.
  const columna = (x, y0, alto, redonda) => {
    const r = redonda ? Math.min(4, alto, ancho / 2) : 0;
    const y1 = y0 - alto;
    return `M${x},${y0}V${y1 + r}${r ? `Q${x},${y1} ${x + r},${y1}H${x + ancho - r}Q${x + ancho},${y1} ${x + ancho},${y1 + r}` : `H${x + ancho}`}V${y0}Z`;
  };
  const cada = Math.ceil(46 / hueco); // una etiqueta del eje cada «cada» columnas, para que no se pisen
  const globo = h('div', { class: 'g-globo', hidden: true, role: 'status' });
  const marcas = [];
  const zonas = [];
  filas.forEach((f, i) => {
    const x = M.izquierda + hueco * i + (hueco - ancho) / 2;
    const conValor = f.partes.filter((x2) => x2.v && x2.v[0] > 0);
    let base = y(0);
    const grupo = s('g', { class: f.actual ? 'g-columna g-actual' : 'g-columna' });
    conValor.forEach((parte, j) => {
      const alto = (parte.v[0] / tope) * area.h;
      const ultima = j === conValor.length - 1;
      const visible = Math.max(0, alto - (ultima ? 0 : 2)); // 2 px de hueco entre trozos
      if (visible > 0) grupo.append(s('path', { d: columna(x, base, visible, ultima), fill: colorSerie(parte.p) }));
      base -= alto;
    });
    marcas.push(grupo);
    if (i % cada === (filas.length - 1) % cada) {
      marcas.push(s('text', { class: 'g-eje', x: x + ancho / 2, y: ALTO - 8, 'text-anchor': 'middle' }, f.corto));
    }
    const zona = s('rect', { class: 'g-zona', x: M.izquierda + hueco * i, y: M.arriba, width: hueco, height: area.h });
    const mostrar = () => {
      for (const g of marcas) if (g.classList) g.classList.toggle('g-apagada', g !== grupo && g.classList.contains('g-columna'));
      globo.replaceChildren(...presentes(
        h('div', { class: 'g-globo-titulo', text: `${f.largo}${f.actual ? ' (en curso)' : ''}` }),
        apilada ? f.partes.map((x2) => h('div', { class: 'g-globo-fila' },
          h('span', { class: 'muestra', style: { '--c': colorSerie(x2.p) } }), h('span', { text: x2.p.apodo }),
          h('span', { class: 'g-globo-valor', text: x2.v ? COMPACTO.format(x2.v[0]) : '—' }))) : null,
        h('div', { class: 'g-globo-fila g-globo-total' }, h('span', { text: apilada ? 'Total' : 'Tokens' }),
          h('span', { class: 'g-globo-valor', text: conValor.length ? ENTERO.format(totales[i]) : 'sin datos' }))));
      globo.hidden = false;
      const izq = ((M.izquierda + hueco * (i + 0.5)) / ANCHO) * 100;
      globo.style.setProperty('left', `${izq}%`);
      globo.classList.toggle('g-globo-izquierda', izq > 60);
    };
    zona.addEventListener('pointerenter', mostrar);
    zonas.push(zona);
  });
  const svg = s('svg', { class: 'g-svg', viewBox: `0 0 ${ANCHO} ${ALTO}`, role: 'img',
    'aria-label': `Tokens por ${escala === 'semanas' ? 'semana' : 'mes'}; las cifras están en la tabla de debajo` },
  rejilla, marcas, s('line', { class: 'g-base', x1: M.izquierda, x2: ANCHO - M.derecha, y1: y(0), y2: y(0) }), zonas);
  svg.addEventListener('pointerleave', () => {
    globo.hidden = true;
    for (const g of marcas) if (g.classList) g.classList.remove('g-apagada');
  });

  const leyenda = apilada ? h('div', { class: 'g-leyenda' },
    filas[0].partes.map((x2) => h('span', { class: 'g-leyenda-item' }, h('span', { class: 'muestra', style: { '--c': colorSerie(x2.p) } }), x2.p.apodo))) : null;
  return h('section', { class: 'seccion grafica' },
    leyenda,
    h('div', { class: 'g-lienzo' }, svg, globo),
    h('p', { class: 'g-nota', text: `La última columna va a medias: es ${escala === 'semanas' ? 'la semana' : 'el mes'} en curso.` }));
}

// Las mismas cifras, en una tabla: lo más reciente arriba, con el número exacto al pasar por encima.
function tablaTokens(filas, escala, series, apilada) {
  const celda = (v) => h('td', { class: 'num', text: v ? COMPACTO.format(v[0]) : '—', title: v ? `${ENTERO.format(v[0])} tokens, ${ENTERO.format(v[1])} de ellos leídos de la caché` : 'Sin datos' });
  // Abierta o cerrada se recuerda: la sincronización de cada 30 s repinta la vista y, si no, la cerraría.
  return h('details', { class: 'seccion', open: E.tokensTabla, ontoggle: (ev) => { E.tokensTabla = ev.target.open; } },
    h('summary', { text: 'Ver las cifras' }),
    h('div', { class: 'tabla-envoltura' }, h('table', { class: 'tabla-tokens' },
      h('thead', {}, h('tr', {},
        h('th', { text: escala === 'semanas' ? 'Semana' : 'Mes' }),
        series.map((p) => h('th', { class: 'num', text: p.apodo })),
        apilada ? h('th', { class: 'num', text: 'Equipo' }) : null)),
      h('tbody', {}, [...filas].reverse().map((f) => {
        const vs = f.partes.map((x) => x.v);
        const total = vs.some(Boolean) ? [vs.reduce((s, v) => s + (v ? v[0] : 0), 0), vs.reduce((s, v) => s + (v ? v[1] : 0), 0)] : null;
        return h('tr', {}, h('th', { scope: 'row', text: `${f.largo}${f.actual ? ' (en curso)' : ''}` }),
          vs.map(celda), apilada ? celda(total) : null);
      })))));
}

/* ---------- clientes ---------- */

function estructuraClientes() {
  const entrada = h('input', { class: 'control', placeholder: 'Nombre del cliente', 'aria-label': 'Nombre del cliente nuevo', maxlength: '60' });
  const boton = h('button', { class: 'boton', type: 'submit', text: 'Añadir cliente' });
  const form = h('form', {
    class: 'anadir',
    onsubmit: async (ev) => {
      ev.preventDefault();
      const nombre = entrada.value.trim();
      if (!nombre) return entrada.focus();
      boton.disabled = true;
      try {
        const { opcion: o } = await pedir('POST', '/api/clientes', { nombre });
        if (!opciones('cliente').some((x) => x.id === o.id)) E.datos.campos.cliente.opciones.push(o);
        entrada.value = '';
        avisar(`${o.nombre} añadido a los clientes`);
        pintarCuerpo();
      } catch (e) {
        avisar(`No se ha añadido: ${e.message}`, true);
      } finally {
        boton.disabled = false;
      }
    },
  }, entrada, boton);
  return [h('div', { class: 'pagina' },
    h('h1', { text: 'Clientes' }),
    h('p', { class: 'entradilla', text: 'Cómo va el trabajo de cada cliente. Un cliente nuevo aparece en el campo Cliente de todas las tareas.' }),
    form,
    h('div', { class: 'lista', id: 'cuerpo' }))];
}

function contenidoClientes() {
  const filas = [...opciones('cliente').map((o) => ({ o, tareas: E.datos.tareas.filter((t) => t.cliente === o.id) })),
    { o: null, tareas: E.datos.tareas.filter((t) => !t.cliente) }].filter((c) => c.o || c.tareas.length);
  if (!filas.length) return [h('div', { class: 'vacio', text: 'Aún no hay clientes. Añade el primero arriba.' })];
  return filas.map(({ o, tareas }) => {
    const abiertas = tareas.filter((t) => !esHecha(t));
    const hechas = tareas.length - abiertas.length;
    const proxima = ordenarPorFecha(abiertas.filter((t) => t.fecha))[0];
    const gente = [...new Set(abiertas.flatMap((t) => t.asignados))];
    const conteo = opciones('estado').filter((x) => !esEstadoHecho(x.id))
      .map((x) => ({ x, n: abiertas.filter((t) => estadoDe(t) === x.id).length })).filter((c) => c.n);
    return h('div', { class: 'cliente-fila' },
      h('div', {},
        h('div', { class: 'cliente-nombre' }, h('span', { class: 'muestra', style: { '--c': o ? colorOpcion(o) : 'var(--gris)' } }), o ? o.nombre : 'Sin cliente'),
        h('div', { class: 'carril-sub', text: `${plural(abiertas.length, 'abierta', 'abiertas')}, ${plural(hechas, 'hecha', 'hechas')}` })),
      h('div', {},
        barraSegmentos('barra-estados', abiertas),
        h('div', { class: 'leyenda' }, conteo.map((c) => h('span', { class: 'chip', style: { '--c': colorOpcion(c.x) }, text: `${c.x.nombre} ${c.n}` })))),
      h('div', { class: 'celda-suave', title: proxima ? proxima.titulo : null },
        proxima ? `Lo próximo: ${proxima.titulo}, ${fmtFecha(proxima.fecha)}` : abiertas.length ? 'Sin fechas puestas' : 'Nada pendiente'),
      h('div', { class: 'carril-quien' }, pila(gente),
        h('button', {
          class: 'boton', type: 'button', text: 'Ver en el tablero',
          onclick: () => { E.filtros.cliente = o ? o.id : SIN; irA('tablero'); },
        })));
  });
}

/* ---------- repos ---------- */

function contenidoRepos() {
  const repos = E.datos.repos;
  return [h('div', { class: 'pagina' },
    h('h1', { text: 'Repos' }),
    h('p', { class: 'entradilla', text: `Los repos de ${E.datos.org} en GitHub, del último movido al más quieto. Para que un repo salga aquí, tiene que estar dentro de la organización.` }),
    repos.length ? h('div', { class: 'lista' }, repos.map((r) => {
      const enTablero = E.datos.tareas.filter((t) => t.repo === r.completo && !esHecha(t)).length;
      const commit = r.ultimoCommit;
      return h('div', { class: 'repo-fila' },
        h('div', {},
          h('a', { class: 'repo-nombre', href: r.url, target: '_blank', rel: 'noopener noreferrer', text: r.nombre }),
          r.privado ? h('span', { class: 'privado', text: 'privado' }) : null,
          r.descripcion ? h('div', { class: 'carril-sub', text: r.descripcion }) : null),
        h('div', { class: 'celda-suave', title: commit ? commit.mensaje : null },
          commit ? `${commit.mensaje}, ${relativo(commit.fecha)}${commit.autor ? ` (${persona(commit.autor).apodo})` : ''}` : 'Sin commits'),
        h('div', { class: 'numeros' },
          h('span', {}, h('strong', { text: String(enTablero) }), ' en el tablero'),
          h('span', {}, h('strong', { text: String(r.issuesAbiertas) }), ' issues'),
          h('span', {}, h('strong', { text: String(r.prsAbiertos) }), ' PR')));
    })) : h('div', { class: 'vacio', text: 'La organización no tiene repos todavía.' }))];
}

/* ---------- detalle de una tarea ---------- */

function abrirTarea(id) {
  if (E.abierta !== id) E.comentarioBorrador = '';
  marcarVisto(tarea(id));
  E.campanaAbierta = false;
  pintarCampana();
  if (E.dividir && E.dividir.id !== id && E.dividir.fase === 'confirmar') E.dividir = null;
  E.abierta = id;
  E.borrador = null;
  E.comentarios = null;
  E.adjuntos = null;
  E.quitar = null;
  pintarCajon(true);
  pintarCuerpo();
  cargarComentarios(id);
  cargarAdjuntos(id);
  const titulo = $('#cajon .titulo-edit');
  if (titulo) titulo.focus({ preventScroll: true });
}

function cerrarCajon() {
  const id = E.abierta;
  E.abierta = null;
  E.borrador = null;
  if (E.dividir && E.dividir.fase === 'confirmar') E.dividir = null;
  pintarCajon(true);
  pintarCuerpo();
  const t = id && document.querySelector(`.tarjeta[data-id="${CSS.escape(id)}"]`);
  if (t) t.focus({ preventScroll: true });
}

async function cargarComentarios(id) {
  E.comentarios = { id, lista: [], cargando: true };
  try {
    const { comentarios } = await pedir('GET', `/api/tareas/${encodeURIComponent(id)}/comentarios`);
    if (E.abierta === id) E.comentarios = { id, lista: comentarios, cargando: false };
  } catch (e) {
    if (E.abierta === id) E.comentarios = { id, lista: [], cargando: false, error: e.message };
  }
  if (E.abierta === id) pintarCajon(true);
}

/* ---------- adjuntos ---------- */

// Los archivos viven en GitHub (lib/adjuntos.js): se suben desde aquí y cualquiera del equipo los descarga a su ordenador.
const LIMITE_ADJUNTO = 2 * 1024 ** 3 - 1; // el de GitHub: cada archivo, por debajo de 2 GiB
const DECIMAL = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

function tamano(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${DECIMAL.format(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${DECIMAL.format(bytes / 1024 ** 2)} MB`;
  return `${DECIMAL.format(bytes / 1024 ** 3)} GB`;
}

async function cargarAdjuntos(id) {
  const t = tarea(id);
  if (!t || t.clase === 'borrador') return;
  E.adjuntos = { id, lista: [], cargando: true };
  try {
    const { adjuntos } = await pedir('GET', `/api/tareas/${encodeURIComponent(id)}/adjuntos`);
    if (E.abierta === id) E.adjuntos = { id, lista: adjuntos, cargando: false };
  } catch (e) {
    if (E.abierta === id) E.adjuntos = { id, lista: [], cargando: false, error: e.message };
  }
  if (E.abierta === id) {
    contarAdjuntos(id);
    pintarCajon(true);
    pintarCuerpo();
  }
}

function hayArchivos(ev) {
  return Boolean(ev.dataTransfer && [...ev.dataTransfer.types].includes('Files'));
}

function textoSubida(s) {
  const cual = s.total > 1 ? ` (${s.n} de ${s.total})` : '';
  return `Subiendo «${s.nombre}»${cual}: ${s.porcentaje < 100 ? `${s.porcentaje} %` : 'terminando'}`;
}

// Con XMLHttpRequest y no con fetch para poder enseñar cuánto lleva subido.
function subirUno(id, archivo, alAvanzar) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/tareas/${encodeURIComponent(id)}/adjuntos`);
    x.setRequestHeader('X-Hub', '1');
    x.setRequestHeader('X-Nombre', encodeURIComponent(archivo.name));
    x.setRequestHeader('Content-Type', archivo.type || 'application/octet-stream');
    x.upload.onprogress = (ev) => { if (ev.lengthComputable) alAvanzar(Math.floor((ev.loaded / ev.total) * 100)); };
    x.onload = () => {
      let d = {};
      try { d = JSON.parse(x.responseText); } catch { /* sin JSON */ }
      if (x.status >= 200 && x.status < 300) resolve(d);
      else reject(new Error(d.error || `Error ${x.status}`));
    };
    x.onerror = () => reject(new Error('La app local no responde. ¿Sigue abierta la ventana del servidor?'));
    x.send(archivo);
  });
}

async function subirArchivos(id, archivos) {
  if (E.subiendo) return avisar('Espera a que termine la subida en curso.', true);
  const validos = archivos.filter((f) => {
    if (!f.size) avisar(`«${f.name}» está vacío: no lo subo.`, true);
    else if (f.size > LIMITE_ADJUNTO) avisar(`«${f.name}» pasa de 2 GB, el límite de GitHub.`, true);
    else return true;
    return false;
  });
  for (let i = 0; i < validos.length; i++) {
    const f = validos[i];
    E.subiendo = { id, nombre: f.name, porcentaje: 0, n: i + 1, total: validos.length };
    pintarCajon(true);
    try {
      const { adjunto, comentario } = await subirUno(id, f, (porcentaje) => {
        if (!E.subiendo) return;
        E.subiendo.porcentaje = porcentaje;
        const el = $('#progreso-adjunto');
        if (el) el.textContent = textoSubida(E.subiendo); // sin repintar el panel: no se pierde lo que estés escribiendo
      });
      if (E.adjuntos && E.adjuntos.id === id) E.adjuntos.lista.push(adjunto);
      const conClip = tarea(id);
      if (conClip) conClip.adjuntos = (conClip.adjuntos || 0) + 1;
      contarAdjuntos(id);
      if (comentario) {
        if (E.comentarios && E.comentarios.id === id) E.comentarios.lista.push(comentario);
        const t = tarea(id);
        if (t) t.comentarios += 1;
      }
      avisar(`Adjuntado «${adjunto.nombre}»`);
    } catch (e) {
      avisar(`No se ha subido «${f.name}»: ${e.message}`, true);
    }
  }
  E.subiendo = null;
  pintarCajon(true);
  pintarCuerpo();
}

// Un solo selector de archivos para toda la página, fuera del panel: si una sincronización repinta el panel con el
// selector abierto, el archivo elegido sigue llegando.
const selectorArchivos = h('input', { type: 'file', multiple: true, hidden: true });
let adjuntarA = null;
selectorArchivos.addEventListener('change', () => {
  const archivos = [...selectorArchivos.files];
  selectorArchivos.value = '';
  if (adjuntarA && archivos.length) subirArchivos(adjuntarA, archivos);
});
document.body.append(selectorArchivos);

// El enlace de descarga lleva un vale de un solo uso que da la API (ver lib/api.js): así el navegador lo baja directo a
// tu carpeta de descargas, sin pasar el archivo entero por la memoria de la página.
async function descargarAdjunto(id, a) {
  try {
    const { url } = await pedir('POST', `/api/tareas/${encodeURIComponent(id)}/adjuntos/${encodeURIComponent(a.id)}/descarga`, {});
    const enlace = h('a', { href: url, download: a.nombre, hidden: true });
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    avisar(`Descargando «${a.nombre}»`);
  } catch (e) {
    avisar(`No se ha descargado: ${e.message}`, true);
  }
}

async function quitarAdjunto(id, a) {
  E.quitar = null;
  try {
    await pedir('DELETE', `/api/tareas/${encodeURIComponent(id)}/adjuntos/${encodeURIComponent(a.id)}`, {});
    if (E.adjuntos && E.adjuntos.id === id) E.adjuntos.lista = E.adjuntos.lista.filter((x) => x.id !== a.id);
    const t = tarea(id);
    if (t && t.adjuntos) t.adjuntos -= 1;
    contarAdjuntos(id);
    avisar(`Quitado «${a.nombre}»`);
  } catch (e) {
    avisar(`No se ha quitado: ${e.message}`, true);
  }
  pintarCajon(true);
  pintarCuerpo();
}

function filaAdjunto(t, a) {
  const confirmando = E.quitar && E.quitar.id === t.id && E.quitar.adjunto === a.id;
  const quien = a.subidoPor ? persona(a.subidoPor).apodo : 'alguien';
  return h('li', { class: 'adjunto' },
    h('div', { class: 'adjunto-datos' },
      h('span', { class: 'adjunto-nombre', text: a.nombre, title: a.nombre }),
      h('span', { class: 'info', text: `${tamano(a.tamano)} · ${quien} · ${relativo(a.fecha)}` })),
    confirmando
      ? h('div', { class: 'acciones', role: 'group', 'aria-label': `Confirmar quitar ${a.nombre}` },
        h('span', { class: 'info', text: '¿Quitarlo para todos?' }),
        h('button', { class: 'boton', type: 'button', text: 'Sí, quitar', onclick: () => quitarAdjunto(t.id, a) }),
        h('button', { class: 'boton boton-plano', type: 'button', text: 'Cancelar', onclick: () => { E.quitar = null; pintarCajon(true); } }))
      : h('div', { class: 'acciones' },
        h('button', { class: 'boton', type: 'button', text: 'Descargar', onclick: () => descargarAdjunto(t.id, a) }),
        h('button', {
          class: 'boton boton-plano', type: 'button', text: 'Quitar', title: 'Quitar este adjunto de la tarea',
          onclick: () => { E.quitar = { id: t.id, adjunto: a.id }; pintarCajon(true); },
        })));
}

function seccionAdjuntos(t) {
  if (t.clase === 'borrador') {
    return h('section', { class: 'adjuntos' }, h('h3', { text: 'Adjuntos' }),
      h('p', { class: 'info', text: 'Es un borrador de GitHub: no admite adjuntos.' }));
  }
  const a = E.adjuntos && E.adjuntos.id === t.id ? E.adjuntos : { lista: [], cargando: true };
  const sub = E.subiendo && E.subiendo.id === t.id ? E.subiendo : null;
  const zona = h('section', {
    class: 'adjuntos',
    ondragover: (ev) => { if (hayArchivos(ev)) { ev.preventDefault(); zona.classList.add('soltar'); } },
    ondragleave: (ev) => { if (!zona.contains(ev.relatedTarget)) zona.classList.remove('soltar'); },
    ondrop: (ev) => {
      if (!hayArchivos(ev)) return;
      ev.preventDefault();
      zona.classList.remove('soltar');
      subirArchivos(t.id, [...ev.dataTransfer.files]);
    },
  },
  h('h3', { text: 'Adjuntos' }),
  a.cargando ? h('p', { class: 'info', text: 'Cargando adjuntos' })
    : a.error ? h('p', { class: 'info', text: `No se han podido cargar: ${a.error}` })
      : a.lista.length ? h('ul', { class: 'lista-adjuntos' }, a.lista.map((x) => filaAdjunto(t, x)))
        : h('p', { class: 'info', text: 'Sin adjuntos todavía.' }),
  sub ? h('p', { class: 'info', id: 'progreso-adjunto', role: 'status', text: textoSubida(sub) }) : null,
  h('div', { class: 'acciones-adjuntos' },
    h('button', {
      class: 'boton', type: 'button', text: 'Adjuntar archivos', disabled: Boolean(E.subiendo),
      onclick: () => { adjuntarA = t.id; selectorArchivos.click(); },
    }),
    h('span', { class: 'info', text: 'o arrástralos aquí. Todo el equipo podrá descargarlos.' })));
  return zona;
}

function selectCampo(clave, valor, alCambiar, { vacio = 'Sin asignar', id } = {}) {
  const c = campo(clave);
  const sel = h('select', { class: 'control', id, onchange: (ev) => alCambiar(ev.target.value || null) },
    clave === 'estado' ? null : h('option', { value: '', text: vacio }),
    opciones(clave).map((o) => h('option', { value: o.id, text: o.nombre })));
  sel.value = valor || '';
  if (!c) sel.disabled = true;
  return sel;
}

function campoEtiquetado(texto, control) {
  return h('label', { class: 'etiqueta' }, texto, control);
}

function selectorResponsables(actuales, alCambiar) {
  return h('div', { class: 'responsables', role: 'group', 'aria-label': 'Responsables' },
    E.datos.personas.map((p) => h('button', {
      type: 'button', class: 'responsable', 'aria-pressed': String(actuales.includes(p.login)),
      style: { '--anillo': colorPersona(p) },
      onclick: (ev) => {
        const marcado = ev.currentTarget.getAttribute('aria-pressed') === 'true';
        const nuevos = marcado ? actuales.filter((l) => l !== p.login) : [...actuales, p.login];
        alCambiar(nuevos, ev.currentTarget);
      },
    }, avatar(p, 22), p.apodo)));
}

// Una tarea con varios responsables se divide en una por persona, cada una con su estado (p. ej. Android y Apple).
// Se confirma dentro del panel, no con window.confirm. Las personas se fijan al pulsar «Dividir por persona», y son las
// que se enseñan y se mandan aunque una sincronización repinte el panel; el servidor no divide si ya no son esas.
// Quien ya tiene su copia abierta de esta tarea no recibe otra: la confirmación lo dice, y el servidor lo vuelve a mirar
// en GitHub antes de crear nada.
function botonDividir(t) {
  if (t.clase !== 'issue' || t.asignados.length < 2) return null;
  const fase = E.dividir && E.dividir.id === t.id ? E.dividir.fase : null;
  if (fase === 'enviando') {
    return h('p', { class: 'info dividir', role: 'status', text: `Dividiendo en ${E.dividir.asignados.length} tareas: tarda unos segundos.` });
  }
  if (fase === 'confirmar') {
    const confirmados = E.dividir.asignados;
    const { queda, copias, yaTienen } = planDivision(t, confirmados);
    const apodos = confirmados.map((l) => persona(l).apodo);
    const nuevas = confirmados.length - 1 - yaTienen.length;
    const uno = yaTienen.length === 1;
    const aviso = yaTienen.length
      ? ` Ya ${uno ? 'tiene' : 'tienen'} la suya: ${yaTienen.map((l) => `${persona(l).apodo} (#${copias.get(l).numero})`).join(', ')}. `
        + `No se ${uno ? 'le' : 'les'} crea otra; solo se ${uno ? 'le' : 'les'} quita de esta.`
      : '';
    const texto = nuevas
      ? `Pasará a ser ${apodos.length} tareas, una por persona (${apodos.join(', ')}), cada una con su estado y `
        + `con los mismos cliente, fase, prioridad y fecha.${aviso}`
      : `Esta tarea ya está dividida.${aviso} Se queda solo para ${persona(queda).apodo}.`;
    return h('div', { class: 'confirmar-dividir', role: 'group', 'aria-label': 'Confirmar la división' },
      h('p', { text: texto }),
      h('div', { class: 'acciones' },
        h('button', {
          class: 'boton boton-principal', type: 'button', text: nuevas ? `Dividir en ${apodos.length}` : `Dejarla solo para ${persona(queda).apodo}`,
          onclick: () => dividir(t, confirmados),
        }),
        h('button', { class: 'boton', type: 'button', text: 'Cancelar', onclick: () => { E.dividir = null; pintarCajon(true); } })));
  }
  return h('button', {
    class: 'boton dividir', type: 'button', text: 'Dividir por persona',
    title: 'Una tarea por responsable, cada una con su estado',
    onclick: () => { E.dividir = { id: t.id, fase: 'confirmar', asignados: [...t.asignados] }; pintarCajon(true); },
  });
}

// Lo mismo que copiasAbiertas y elegirQueda en lib/github.js, para avisar en la confirmación (el servidor es el que
// manda): las copias abiertas que ya tiene la tarea, por responsable, y quién se queda la original.
function planDivision(t, confirmados) {
  const marca = `Parte de #${t.numero}, dividida por persona en Cordada.`;
  const copias = new Map();
  E.datos.tareas
    .filter((x) => x.id !== t.id && x.clase === 'issue' && x.abierta && x.repo === t.repo && String(x.cuerpo || '').includes(marca))
    .sort((a, b) => a.numero - b.numero)
    .forEach((x) => x.asignados.forEach((l) => { if (!copias.has(l)) copias.set(l, x); }));
  const libres = confirmados.filter((l) => !copias.has(l));
  const entre = libres.length ? libres : confirmados;
  const queda = entre.includes(E.datos.yo.login) ? E.datos.yo.login : entre[0];
  const yaTienen = confirmados.filter((l) => l !== queda && copias.has(l));
  return { queda, copias, yaTienen };
}

// El aviso final, con lo que escribió el servidor: la original y la lista de partes de su descripción.
function textoDividida(original) {
  const prefijo = 'Dividida por persona en Cordada:';
  const nota = String(original.cuerpo || '').split('\n').find((l) => l.startsWith(prefijo));
  const suya = `#${original.numero} (${original.asignados.map((l) => persona(l).apodo).join(', ')})`;
  return `Dividida, una por persona: ${suya}${nota ? `, ${nota.slice(prefijo.length).trim().replace(/\.$/, '')}` : ''}`;
}

async function dividir(t, asignados) {
  E.dividir = { id: t.id, fase: 'enviando', asignados };
  E.ocupado++;
  pintarCajon(true);
  let cambiaron = false;
  try {
    const { tareas } = await pedir('POST', `/api/tareas/${encodeURIComponent(t.id)}/dividir`, { asignados });
    tareas.forEach(reemplazar);
    E.borrador = null; // un texto a medio editar pisaría la nota con los enlaces
    // Cada parte con su número y su persona, el rato suficiente para leerlo: así se ve que ha funcionado.
    avisar(textoDividida(tareas[0]), false, null, 9000);
  } catch (e) {
    cambiaron = e.codigo === 'responsables-cambiados';
    avisar(`No se ha dividido: ${e.message}`, true);
  } finally {
    if (E.dividir && E.dividir.id === t.id) E.dividir = null;
    E.ocupado--;
    pintar();
  }
  if (cambiaron) sincronizar(); // para que el panel enseñe a los responsables de ahora antes de volver a pulsar
}

// En el detalle de una tarea que espera al cliente: desde cuándo y qué pasa a las 72 h.
function avisoCliente(t) {
  if (!esperaCliente(t)) return null;
  const c = cuentaAtras(t);
  if (!c) return null;
  const desde = FECHA_HORA.format(new Date(t.pendienteDesde));
  const texto = c.vencida
    ? `Pendiente del cliente desde el ${desde}: las 72 h se cumplieron (${c.texto}). Cordada deja un recordatorio en GitHub a sus responsables, y lo repite cada 72 h mientras siga así.`
    : `Pendiente del cliente desde el ${desde} (${c.texto} para las 72 h). Si sigue así, Cordada dejará un recordatorio en GitHub a sus responsables.`;
  return h('p', { class: `aviso-cliente${c.vencida ? ' vencida' : ''}`, role: 'status', text: texto });
}

function pintarCajon(forzar = false) {
  const cajon = $('#cajon');
  const t = E.abierta && E.datos && tarea(E.abierta);
  if (!t) {
    cajon.hidden = true;
    cajon.replaceChildren();
    return;
  }
  const activo = document.activeElement;
  if (!forzar && cajon.contains(activo) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activo.tagName)) return;

  const esPr = t.clase === 'pr';
  const editable = !esPr;
  const b = E.borrador || {};
  const sucio = 'titulo' in b || 'cuerpo' in b;
  const marcarSucio = () => {
    const bar = $('#guardar-texto');
    if (bar) bar.hidden = !E.borrador;
  };

  const titulo = h('textarea', {
    class: 'titulo-edit', rows: '1', 'aria-label': 'Título', value: b.titulo ?? t.titulo, disabled: !editable,
    oninput: (ev) => { E.borrador = { ...E.borrador, titulo: ev.target.value }; marcarSucio(); },
  });
  const cuerpo = h('textarea', {
    class: 'control', rows: '6', placeholder: 'Qué hay que hacer, para quién y cómo sabremos que está hecho.',
    value: b.cuerpo ?? t.cuerpo, disabled: !editable,
    oninput: (ev) => { E.borrador = { ...E.borrador, cuerpo: ev.target.value }; marcarSucio(); },
  });
  const guardarTexto = h('div', { class: 'guardar-texto', id: 'guardar-texto', hidden: !sucio },
    h('button', {
      class: 'boton boton-principal', type: 'button', text: 'Guardar cambios',
      onclick: async () => {
        const cambios = {};
        if ('titulo' in E.borrador) cambios.titulo = E.borrador.titulo;
        if ('cuerpo' in E.borrador) cambios.cuerpo = E.borrador.cuerpo;
        const borrador = E.borrador;
        E.borrador = null;
        const ok = await aplicar(t.id, cambios, 'Cambios guardados');
        if (!ok) E.borrador = borrador;
        pintarCajon(true);
      },
    }),
    h('button', { class: 'boton', type: 'button', text: 'Descartar', onclick: () => { E.borrador = null; pintarCajon(true); } }));

  const cambiar = (clave) => (valor) => aplicar(t.id, { [clave]: valor });
  const fechaInput = h('input', {
    class: 'control', type: 'date', value: t.fecha || '',
    onchange: (ev) => aplicar(t.id, { fecha: ev.target.value || null }),
  });

  const c = E.comentarios && E.comentarios.id === t.id ? E.comentarios : { lista: [], cargando: true };
  const nuevo = h('textarea', {
    class: 'control', rows: '3', placeholder: 'Escribe un comentario', 'aria-label': 'Comentario nuevo',
    value: E.comentarioBorrador || '',
    oninput: (ev) => { E.comentarioBorrador = ev.target.value; },
  });
  const comentar = h('button', {
    class: 'boton', type: 'button', text: 'Comentar',
    onclick: async () => {
      const texto = nuevo.value.trim();
      if (!texto) return nuevo.focus();
      comentar.disabled = true;
      try {
        const { comentario } = await pedir('POST', `/api/tareas/${encodeURIComponent(t.id)}/comentarios`, { cuerpo: texto });
        if (E.comentarios && E.comentarios.id === t.id) E.comentarios.lista.push(comentario);
        t.comentarios += 1;
        E.comentarioBorrador = '';
        avisar('Comentario publicado');
        pintarCajon(true);
        pintarCuerpo();
      } catch (e) {
        avisar(`No se ha publicado: ${e.message}`, true);
        comentar.disabled = false;
      }
    },
  });

  const autor = t.autor ? persona(t.autor).apodo : 'alguien';
  cajon.replaceChildren(...presentes(
    h('div', { class: 'cajon-arriba' },
      h('span', { text: t.repo ? `${referencia(t)} en ${t.repo.split('/')[1]}` : referencia(t) }),
      t.url ? h('a', { href: t.url, target: '_blank', rel: 'noopener noreferrer', text: 'Abrir en GitHub' }) : null,
      h('button', { class: 'boton boton-plano', type: 'button', text: 'Cerrar', title: 'Cerrar (Esc)', onclick: cerrarCajon })),
    titulo,
    esPr ? h('p', { class: 'info', text: 'Es un pull request: el título, la descripción y los responsables se cambian en GitHub.' }) : null,
    avisoCliente(t),
    h('div', { class: 'rejilla-campos' },
      campoEtiquetado('Estado', selectCampo('estado', estadoDe(t), cambiar('estado'))),
      campoEtiquetado('Prioridad', selectCampo('prioridad', t.prioridad, cambiar('prioridad'), { vacio: 'Sin prioridad' })),
      campoEtiquetado('Cliente', selectCampo('cliente', t.cliente, cambiar('cliente'), { vacio: 'Sin cliente' })),
      campoEtiquetado('Fase', selectCampo('fase', t.fase, cambiar('fase'), { vacio: 'Sin fase' })),
      campoEtiquetado('Tipo', selectCampo('tipo', t.tipo, cambiar('tipo'), { vacio: 'Sin tipo' })),
      campoEtiquetado('Fecha límite', fechaInput),
      t.clase === 'issue' && enCurso(t) && campo('pendiente')
        ? campoEtiquetado('Pendiente de', selectCampo('pendiente', t.pendiente, cambiar('pendiente'), { vacio: 'Sin marcar' }))
        : null),
    h('div', { class: 'etiqueta' }, 'Responsables',
      editable ? selectorResponsables(t.asignados, (nuevos) => aplicar(t.id, { asignados: nuevos })) : pila(t.asignados),
      botonDividir(t)),
    campoEtiquetado('Descripción', cuerpo),
    guardarTexto,
    h('p', { class: 'info', text: `Abierta por ${autor} ${t.creada ? relativo(t.creada) : ''}. Último cambio ${t.actualizada ? relativo(t.actualizada) : 'desconocido'}.` }),
    seccionAdjuntos(t),
    h('section', { class: 'comentarios' },
      h('h3', { text: 'Comentarios' }),
      t.clase === 'borrador' ? h('p', { class: 'info', text: 'Es un borrador de GitHub: no admite comentarios.' })
        : c.cargando ? h('p', { class: 'info', text: 'Cargando comentarios' })
          : c.error ? h('p', { class: 'info', text: `No se han podido cargar: ${c.error}` })
            : c.lista.length ? c.lista.map((x) => h('div', { class: 'comentario' },
              avatar({ ...persona(x.autor), avatar: x.avatar || persona(x.autor).avatar }, 26),
              h('div', { class: 'comentario-cab' }, h('strong', { text: persona(x.autor).apodo }), relativo(x.fecha)),
              h('p', { class: 'comentario-texto', text: textoComentario(x.cuerpo) })))
              : h('p', { class: 'info', text: 'Sin comentarios todavía.' }),
      t.clase === 'borrador' ? null : [nuevo, h('div', {}, comentar)]),
  ));
  cajon.hidden = false;
}

/* ---------- nueva tarea ---------- */

function abrirNueva() {
  if (!E.datos || E.error) return;
  const d = $('#dialogo-nueva');
  if (d.open) return;
  const general = E.datos.repos.find((r) => r.nombre === E.datos.repoGeneral);
  const estadoInicial = (opciones('estado')[0] || {}).id;
  let asignados = [];
  const titulo = h('input', { class: 'control', required: true, maxlength: '256', placeholder: 'Qué hay que hacer', id: 'nueva-titulo' });
  const cuerpo = h('textarea', { class: 'control', rows: '4', placeholder: 'Detalles, enlaces, para quién es y cómo sabremos que está hecha.' });
  const repo = h('select', { class: 'control' },
    E.datos.repos.map((r) => h('option', { value: r.completo, text: r.nombre === E.datos.repoGeneral ? `${r.nombre} (general)` : r.nombre })));
  if (general) repo.value = general.completo;
  const valores = { estado: estadoInicial, cliente: E.filtros.cliente && E.filtros.cliente !== SIN ? E.filtros.cliente : null, prioridad: null, fase: null, tipo: null };
  const sel = (clave, vacio) => selectCampo(clave, valores[clave], (v) => { valores[clave] = v; }, { vacio });
  const fechaInput = h('input', { class: 'control', type: 'date' });
  const responsables = h('div', {});
  const pintarResponsables = () => responsables.replaceChildren(selectorResponsables(asignados, (nuevos) => {
    asignados = nuevos;
    pintarResponsables();
  }));
  pintarResponsables();
  const crear = h('button', { class: 'boton boton-principal', type: 'submit', text: 'Crear tarea' });
  const form = h('form', {
    method: 'dialog',
    onsubmit: async (ev) => {
      ev.preventDefault();
      if (!titulo.value.trim()) return titulo.focus();
      crear.disabled = true;
      crear.textContent = 'Creando';
      try {
        const { tarea: t } = await pedir('POST', '/api/tareas', {
          titulo: titulo.value, cuerpo: cuerpo.value, repo: repo.value, asignados,
          ...Object.fromEntries(Object.entries(valores).filter(([, v]) => v)),
          ...(fechaInput.value ? { fecha: fechaInput.value } : {}),
        });
        reemplazar(t);
        d.close();
        avisar('Tarea creada');
        pintar();
      } catch (e) {
        avisar(`No se ha creado: ${e.message}`, true);
        crear.disabled = false;
        crear.textContent = 'Crear tarea';
      }
    },
  },
  h('h2', { text: 'Nueva tarea' }),
  campoEtiquetado('Título', titulo),
  campoEtiquetado('Descripción', cuerpo),
  h('div', { class: 'rejilla-tres' },
    campoEtiquetado('Estado', sel('estado')),
    campoEtiquetado('Cliente', sel('cliente', 'Sin cliente')),
    campoEtiquetado('Prioridad', sel('prioridad', 'Sin prioridad')),
    campoEtiquetado('Fase', sel('fase', 'Sin fase')),
    campoEtiquetado('Tipo', sel('tipo', 'Sin tipo')),
    campoEtiquetado('Fecha límite', fechaInput)),
  h('div', { class: 'etiqueta' }, 'Responsables', responsables),
  campoEtiquetado('Repo donde vive', repo),
  h('div', { class: 'acciones' },
    h('button', { class: 'boton', type: 'button', text: 'Cancelar', onclick: () => d.close() }),
    crear));
  d.replaceChildren(form);
  d.showModal();
  titulo.focus();
}

/* ---------- perfil y tema ---------- */

function aplicarTema(id) {
  document.documentElement.dataset.tema = id;
}

function miPersona() {
  const p = persona(E.datos.yo.login);
  return { ...p, avatar: E.datos.yo.avatar || p.avatar };
}

function abrirAjustes() {
  if (!E.datos || !E.datos.yo) return;
  const d = $('#dialogo-ajustes');
  if (d.open) return d.close();
  const yo = miPersona();
  const deSiempre = yo.apodoDeSiempre || yo.apodo;

  const nombre = h('input', {
    class: 'control', id: 'ajustes-nombre', maxlength: '20', autocomplete: 'off', spellcheck: 'false',
    value: yo.apodo, placeholder: deSiempre,
  });
  const guardar = h('button', { class: 'boton boton-principal', type: 'submit', text: 'Guardar' });
  const form = h('form', {
    class: 'ajustes-nombre',
    onsubmit: async (ev) => {
      ev.preventDefault();
      const valor = nombre.value.trim();
      if (valor === yo.apodo) return;
      guardar.disabled = true;
      guardar.textContent = 'Guardando';
      try {
        const { persona: p } = await pedir('PATCH', '/api/yo', { apodo: valor });
        E.version++;
        const mia = (E.datos.personas || []).find((x) => x.login === p.login);
        if (mia) Object.assign(mia, { apodo: p.apodo, apodoDeSiempre: p.apodoDeSiempre });
        yo.apodo = p.apodo;
        nombre.value = p.apodo;
        nombreActual.textContent = p.apodo;
        fotoPanel.replaceWith(fotoPanel = avatar(yo, 44));
        avisar(valor ? `Ahora eres ${p.apodo}` : `Vuelves a ser ${p.apodo}`);
        pintar();
      } catch (e) {
        avisar(`No se ha guardado el nombre: ${e.message}`, true);
      } finally {
        guardar.disabled = false;
        guardar.textContent = 'Guardar';
      }
    },
  },
  h('label', { class: 'etiqueta', for: 'ajustes-nombre' }, 'Tu nombre en Cordada'),
  h('div', { class: 'fila-nombre' }, nombre, guardar),
  h('p', { class: 'ayuda', text: `Lo ve todo el equipo. Déjalo vacío para volver a ${deSiempre}.` }));

  const nombreActual = h('strong', { text: yo.apodo });
  let fotoPanel = avatar(yo, 44);
  const temas = h('div', { class: 'temas', role: 'radiogroup', 'aria-label': 'Tema de la interfaz' },
    TEMAS.map((t) => {
      const [fondo, panel, ...acentos] = t.muestra;
      const vista = h('span', { class: 'tema-vista', 'aria-hidden': 'true', style: { '--m-fondo': fondo, '--m-panel': panel } },
        h('span', { class: 'tema-vista-panel' }, acentos.map((c) => h('span', { class: 'tema-vista-punto', style: { '--c': c } }))));
      return h('button', {
        class: 'tema', type: 'button', role: 'radio', 'aria-checked': String(E.tema === t.id), dataset: { tema: t.id },
        onclick: () => {
          E.tema = t.id;
          guardarPreferencia('tema', t.id);
          aplicarTema(t.id);
          for (const b of temas.querySelectorAll('.tema')) b.setAttribute('aria-checked', String(b.dataset.tema === t.id));
        },
      }, vista, h('span', { class: 'tema-nombre', text: t.nombre }), h('span', { class: 'tema-texto', text: t.texto }));
    }));

  d.replaceChildren(h('div', { class: 'panel-ajustes-dentro' },
    h('div', { class: 'ajustes-cabeza' },
      fotoPanel,
      h('div', { class: 'ajustes-quien' }, nombreActual, h('span', { class: 'ajustes-login', text: `@${yo.login}` })),
      h('button', { class: 'boton boton-plano', type: 'button', text: 'Cerrar', onclick: () => d.close() })),
    form,
    h('div', { class: 'ajustes-bloque' },
      h('h3', { text: 'Tema' }),
      h('p', { class: 'ayuda', text: 'Solo cambia en este navegador.' }),
      temas)));
  d.showModal();
  nombre.focus();
  nombre.select();
}

// Un clic fuera del panel (en el fondo del diálogo) lo cierra.
$('#dialogo-ajustes').addEventListener('click', (ev) => {
  if (ev.target === ev.currentTarget) ev.currentTarget.close();
});

/* ---------- pantallas de error ---------- */

const ARREGLOS = {
  'sin-sesion': {
    titulo: 'Falta tu sesión de GitHub',
    texto: 'La app usa tu propia cuenta de GitHub para leer y guardar las tareas.',
    pasos: [['Si no tienes GitHub CLI, instálalo desde cli.github.com.'], ['Abre una terminal y ejecuta', 'gh auth login'], ['Elige GitHub.com y entra con el navegador.'], ['Cierra la app y vuelve a abrirla.']],
  },
  'sin-permiso-proyectos': {
    titulo: 'Tu sesión de GitHub no puede ver el tablero',
    texto: 'A tu sesión le falta el permiso de tableros (project). Se da una vez y ya.',
    pasos: [['Abre una terminal y ejecuta', 'gh auth refresh -s project'], ['Acepta en el navegador.'], ['Recarga esta página.']],
  },
  'sin-proyecto': {
    titulo: 'El tablero del equipo aún no existe',
    texto: 'Se crea una sola vez, con una cuenta owner de la organización. Para verla antes con datos de ejemplo: npm run demo.',
    pasos: [['En la carpeta de la app, ejecuta', 'npm run setup'], ['Commitea hub.config.json y súbelo, para que el resto del equipo lo reciba.'], ['Cierra la app y vuelve a abrirla.']],
  },
  'sin-org': {
    titulo: 'No encuentro la organización',
    texto: 'Tu cuenta de GitHub tiene que estar dentro de la organización del equipo.',
    pasos: [['Pide a un owner que te invite y acepta la invitación desde GitHub.'], ['Recarga esta página.']],
  },
};

function pantallaError(e) {
  const a = ARREGLOS[e.codigo];
  if (!a) {
    return h('div', { class: 'pantalla' }, h('h1', { text: 'No se han podido cargar las tareas' }),
      h('p', { class: 'entradilla', text: e.message }),
      h('button', { class: 'boton', type: 'button', text: 'Reintentar', onclick: () => { E.error = null; sincronizar(); } }));
  }
  return h('div', { class: 'pantalla' },
    h('h1', { text: a.titulo }),
    h('p', { class: 'entradilla', text: a.texto }),
    h('ol', {}, a.pasos.map(([texto, comando]) => h('li', {},
      comando ? h('div', { class: 'comando' }, `${texto}:`, h('code', { text: comando }),
        h('button', {
          class: 'boton boton-plano', type: 'button', text: 'Copiar',
          onclick: async () => {
            try { await navigator.clipboard.writeText(comando); avisar('Copiado'); } catch { avisar('No se ha podido copiar', true); }
          },
        })) : texto))),
    h('button', { class: 'boton', type: 'button', text: 'Ya está, recargar', onclick: () => { E.error = null; sincronizar(); } }));
}

/* ---------- pintar ---------- */

const ESTRUCTURAS = {
  tablero: estructuraTablero,
  'mis-tareas': () => [h('div', { id: 'cuerpo' })],
  historial: () => [h('div', { id: 'cuerpo' })],
  tokens: () => [h('div', { id: 'cuerpo' })],
  clientes: estructuraClientes,
  repos: () => [h('div', { id: 'cuerpo' })],
};
const CONTENIDOS = {
  tablero: contenidoTablero,
  'mis-tareas': contenidoMisTareas,
  historial: contenidoHistorial,
  tokens: contenidoTokens,
  clientes: contenidoClientes,
  repos: contenidoRepos,
};

function pintarSinc() {
  const el = $('#sinc');
  if (E.sincronizando) {
    el.dataset.estado = 'sincronizando';
    el.textContent = 'Sincronizando';
  } else if (E.sinConexion) {
    el.dataset.estado = 'error';
    el.textContent = 'Sin conexión con GitHub';
    el.title = E.sinConexion;
  } else if (E.ultimaSinc) {
    el.dataset.estado = 'ok';
    el.textContent = `Actualizado ${relativo(new Date(E.ultimaSinc).toISOString())}`;
    el.title = 'Se actualiza solo cada 30 segundos y al volver a esta pestaña';
  } else {
    el.textContent = '';
  }
}

function pintarBarra() {
  for (const a of document.querySelectorAll('.vistas a')) {
    if (a.dataset.vista === E.vista) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  // La vista Tokens solo existe si el equipo la ha encendido ("tokens": true en hub.config.json).
  $('.vistas a[data-vista="tokens"]').hidden = !(E.datos && E.datos.conTokens);
  const demo = Boolean(E.datos && E.datos.modo === 'demo');
  $('#aviso-demo').hidden = !demo;
  document.body.classList.toggle('con-demo', demo);
  const yo = $('#yo');
  if (E.datos && E.datos.yo) {
    const p = miPersona();
    yo.replaceChildren(h('button', {
      class: 'perfil', type: 'button', title: `${p.apodo}: tu perfil y el tema`, 'aria-label': 'Abrir tu perfil y el tema',
      'aria-haspopup': 'dialog', onclick: abrirAjustes,
    }, avatar(p, 30)));
  } else {
    yo.replaceChildren();
  }
  $('#nueva').disabled = !E.datos || Boolean(E.error);
  pintarCampana();
}

// La campana: los comentarios nuevos de los demás en cualquier tarea, y los recordatorios de las 72 h.
function pintarCampana() {
  const caja = $('#campana');
  if (!caja) return;
  if (!E.datos || E.error) {
    caja.replaceChildren();
    document.title = 'Cordada';
    return;
  }
  const lista = avisosPendientes();
  document.title = lista.length ? `(${lista.length}) Cordada` : 'Cordada';
  const boton = h('button', {
    class: 'campana', type: 'button', 'aria-expanded': String(E.campanaAbierta), title: 'Comentarios nuevos en las tareas',
    'aria-label': lista.length ? plural(lista.length, 'comentario nuevo', 'comentarios nuevos') : 'Notificaciones: nada nuevo',
    onclick: (ev) => { ev.stopPropagation(); E.campanaAbierta = !E.campanaAbierta; pintarCampana(); },
  }, icono(ICONO_CAMPANA), lista.length ? h('span', { class: 'campana-num', text: String(lista.length) }) : null);
  const panel = !E.campanaAbierta ? null : h('div', {
    class: 'avisos-panel', role: 'dialog', 'aria-label': 'Comentarios nuevos', onclick: (ev) => ev.stopPropagation(),
  },
  h('div', { class: 'avisos-cab' }, h('strong', { text: 'Comentarios nuevos' }),
    lista.length ? h('button', {
      class: 'boton boton-plano', type: 'button', text: 'Marcar todo como visto',
      onclick: () => { marcarTodoVisto(); pintarCampana(); },
    }) : null),
  lista.length ? lista.map((t) => {
    const u = t.ultimoComentario;
    const p = persona(u.autor);
    return h('button', { class: 'aviso-fila', type: 'button', onclick: () => abrirTarea(t.id) },
      avatar(p, 26),
      h('span', { class: 'aviso-texto' },
        h('span', { class: 'aviso-quien' }, esRecordatorio(u.texto) ? 'Recordatorio de las 72 h en ' : `${p.apodo} comentó en `,
          h('strong', { text: t.titulo })),
        h('span', { class: 'aviso-extracto', text: extracto(u.texto) }),
        h('span', { class: 'aviso-cuando', text: relativo(u.fecha) })));
  }) : h('p', { class: 'info', text: 'Nada nuevo. Aquí salen los comentarios de los demás en cualquier tarea, sea cual sea su estado.' }));
  caja.replaceChildren(...presentes(boton, panel));
}

// Tras cada sincronización: un aviso flotante por cada comentario que acaba de llegar (no los que ya estaban).
function anunciarNuevos() {
  const lista = avisosPendientes();
  const claves = new Set(lista.map((t) => `${t.id}|${t.ultimoComentario.fecha}`));
  if (E.avisosConocidos) {
    for (const t of lista) {
      if (E.avisosConocidos.has(`${t.id}|${t.ultimoComentario.fecha}`)) continue;
      const u = t.ultimoComentario;
      avisar(esRecordatorio(u.texto) ? `Recordatorio de las 72 h en «${t.titulo}»` : `${persona(u.autor).apodo} ha comentado en «${t.titulo}»`);
    }
  }
  E.avisosConocidos = claves;
}

function pintarCuerpo() {
  const cuerpo = $('#cuerpo');
  if (!cuerpo || !E.datos || E.error) return;
  const arriba = cuerpo.scrollTop;
  const izquierda = cuerpo.scrollLeft;
  cuerpo.replaceChildren(...CONTENIDOS[E.vista]());
  cuerpo.scrollTop = arriba;
  cuerpo.scrollLeft = izquierda;
  if (E.vista === 'tablero') {
    actualizarFiltros();
    pintarHechas();
  }
}

function pintar() {
  // Con los tokens apagados no hay vista Tokens: un enlace guardado a #tokens lleva al tablero.
  if (E.vista === 'tokens' && E.datos && !E.datos.conTokens) {
    history.replaceState(null, '', '#tablero');
    E.vista = 'tablero';
  }
  pintarBarra();
  pintarSinc();
  const vista = $('#vista');
  if (E.error) {
    vista.dataset.vista = '';
    vista.replaceChildren(pantallaError(E.error));
    pintarCajon();
    return;
  }
  if (!E.datos) {
    vista.replaceChildren(h('div', { class: 'pantalla' }, h('p', { class: 'entradilla', text: 'Cargando las tareas del equipo' })));
    return;
  }
  if (vista.dataset.vista !== E.vista) {
    vista.dataset.vista = E.vista;
    vista.replaceChildren(...ESTRUCTURAS[E.vista]());
  }
  pintarCuerpo();
  pintarCajon();
}

function irA(vista) {
  if (location.hash !== `#${vista}`) location.hash = vista;
  else {
    E.vista = vista;
    pintar();
  }
}

/* ---------- arranque ---------- */

function vistaDelHash() {
  const v = location.hash.slice(1);
  return VISTAS.includes(v) ? v : 'tablero';
}

window.addEventListener('hashchange', () => {
  E.vista = vistaDelHash();
  pintar();
  $('#vista').focus({ preventScroll: true });
});

document.addEventListener('click', () => {
  if (!E.campanaAbierta) return;
  E.campanaAbierta = false;
  pintarCampana();
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && E.campanaAbierta) {
    E.campanaAbierta = false;
    pintarCampana();
    return;
  }
  const escribiendo = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) || document.activeElement.isContentEditable;
  const dialogo = $('#dialogo-nueva').open || $('#dialogo-ajustes').open;
  if (ev.key === 'Escape' && E.abierta && !dialogo) {
    if (escribiendo) document.activeElement.blur();
    else cerrarCajon();
    return;
  }
  if (escribiendo || dialogo || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (ev.key === 'n' || ev.key === 'N') {
    ev.preventDefault();
    abrirNueva();
  } else if (ev.key === '/' && E.vista === 'tablero') {
    ev.preventDefault();
    const b = $('#buscar');
    if (b) b.focus();
  }
});

// Un archivo que se suelta fuera de la zona de adjuntos no hace nada: si no, el navegador lo abriría en lugar de Cordada.
window.addEventListener('dragover', (ev) => { if (hayArchivos(ev)) ev.preventDefault(); });
window.addEventListener('drop', (ev) => { if (hayArchivos(ev)) ev.preventDefault(); });

$('#nueva').addEventListener('click', abrirNueva);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sincronizar(); });
setInterval(() => { if (document.visibilityState === 'visible') sincronizar(); }, CADA);
setInterval(pintarSinc, 10000);

aplicarTema(E.tema);
E.avisos = leerAvisos();
E.vista = vistaDelHash();
pintar();
sincronizar();
