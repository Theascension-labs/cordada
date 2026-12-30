'use strict';

// Tokens de Claude Code que ha gastado quien tiene la app abierta, para el «tokens quemados» del tablero y la vista
// Tokens (el histórico por semanas y por meses). Se cuentan en su ordenador, a partir de los registros de Claude Code
// (~/.claude/projects/**/*.jsonl, o la carpeta de CLAUDE_CONFIG_DIR). De esos registros solo se leen las cifras de
// uso de cada respuesta: el texto de las conversaciones no se guarda, no se envía y no sale de aquí. Lo que se
// publica en el tablero son solo los totales de cada semana y de cada mes. Viene apagado: se enciende con "tokens":
// true en hub.config.json, y quien no quiera publicar los suyos arranca con CORDADA_SIN_TOKENS=1.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const crypto = require('node:crypto');

const dos = (n) => String(n).padStart(2, '0');

// La semana empieza el lunes a las 00:00, hora del ordenador.
function inicioSemana(fecha = new Date()) {
  const d = new Date(fecha);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

// La semana se nombra por su lunes: AAAA-MM-DD.
function claveSemana(fecha = new Date()) {
  const d = inicioSemana(fecha);
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

// El mes, en hora del ordenador: AAAA-MM.
function claveMes(fecha = new Date()) {
  const d = new Date(fecha);
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}`;
}

function carpetaRegistros(env = process.env) {
  const base = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(base, 'projects');
}

function numero(x) {
  return Number.isFinite(x) && x > 0 ? x : 0;
}

// Una línea de registro -> [clave, { ts, entrada, salida, cacheCreada, cacheLeida }] o null.
// Claude Code repite la misma respuesta en varias líneas (y en sesiones reanudadas): la clave las junta.
function leerLinea(linea) {
  if (!linea.includes('"usage"')) return null;
  let o;
  try {
    o = JSON.parse(linea);
  } catch {
    return null;
  }
  const u = o && o.type === 'assistant' && o.message && o.message.usage;
  const ts = o && Date.parse(o.timestamp);
  if (!u || !Number.isFinite(ts)) return null;
  const clave = `${o.message.id || o.uuid || ''}:${o.requestId || ''}`;
  return [clave, {
    ts,
    entrada: numero(u.input_tokens),
    salida: numero(u.output_tokens),
    cacheCreada: numero(u.cache_creation_input_tokens),
    cacheLeida: numero(u.cache_read_input_tokens),
  }];
}

const totalDe = (uso) => uso.entrada + uso.salida + uso.cacheCreada + uso.cacheLeida;

class ContadorTokens {
  constructor({ carpeta = carpetaRegistros(), ahora = () => new Date(), equipo = null } = {}) {
    this.carpeta = carpeta;
    this.equipo = equipo; // el identificador de este ordenador (idEquipo), para sumar los de quien usa varios
    this.ahora = ahora;
    this.archivos = new Map(); // ruta -> { mtime, tam, usos: Map(clave -> uso) }
  }

  // Recorre todos los registros, línea a línea y sin bloquear el servidor: la primera vez pueden ser gigas. Un archivo
  // que no ha cambiado no se vuelve a leer. Devuelve lo de esta semana y, para el histórico, el total de cada semana y de
  // cada mes que siga en los registros ([total, leídos de la caché]). Claude Code borra los registros viejos (de serie,
  // a los 30 días): lo de antes solo queda en lo que ya se publicó en el tablero.
  async contar() {
    const vistos = new Set();
    const recorrer = async (dir) => {
      let entradas;
      try {
        entradas = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entradas) {
        const ruta = path.join(dir, e.name);
        if (e.isDirectory()) await recorrer(ruta);
        else if (e.isFile() && e.name.endsWith('.jsonl')) await this.leerArchivo(ruta, vistos);
      }
    };
    await recorrer(this.carpeta);
    for (const ruta of this.archivos.keys()) if (!vistos.has(ruta)) this.archivos.delete(ruta);

    const juntos = new Map();
    for (const a of this.archivos.values()) for (const [clave, uso] of a.usos) juntos.set(clave, uso);
    const ahora = this.ahora();
    const semana = claveSemana(ahora);
    const desde = inicioSemana(ahora).getTime();
    const total = { entrada: 0, salida: 0, cacheCreada: 0, cacheLeida: 0 };
    const semanas = {};
    const meses = {};
    const sumar = (donde, clave, uso) => {
      const v = donde[clave] || (donde[clave] = [0, 0]);
      v[0] += totalDe(uso);
      v[1] += uso.cacheLeida;
    };
    for (const uso of juntos.values()) {
      const fecha = new Date(uso.ts);
      sumar(semanas, claveSemana(fecha), uso);
      sumar(meses, claveMes(fecha), uso);
      if (uso.ts >= desde) for (const k of Object.keys(total)) total[k] += uso[k];
    }
    return {
      equipo: this.equipo,
      semana,
      total: total.entrada + total.salida + total.cacheCreada + total.cacheLeida,
      ...total,
      semanas,
      meses,
    };
  }

  async leerArchivo(ruta, vistos) {
    let st;
    try {
      st = await fs.promises.stat(ruta);
    } catch {
      return;
    }
    vistos.add(ruta);
    const antes = this.archivos.get(ruta);
    if (antes && antes.mtime === st.mtimeMs && antes.tam === st.size) return;
    const usos = new Map();
    try {
      const lineas = readline.createInterface({ input: fs.createReadStream(ruta, { encoding: 'utf8' }), crlfDelay: Infinity });
      for await (const linea of lineas) {
        const r = leerLinea(linea);
        if (r) usos.set(r[0], r[1]);
      }
    } catch {
      if (antes) return; // se queda lo que se leyó la vez anterior
      vistos.delete(ruta);
      return;
    }
    this.archivos.set(ruta, { mtime: st.mtimeMs, tam: st.size, usos });
  }
}

/* ---------- histórico publicado ---------- */

// En el README del tablero, cada uno guarda su histórico en la línea `cordada:historial-tokens`:
//   { login: { s: { "AAAA-MM-DD": [total, caché], … }, m: { "AAAA-MM": [total, caché], … } } }
// Se queda lo último: unos tres años de semanas y cinco de meses, para que el README no crezca sin fin.
const MAX_SEMANAS = 156;
const MAX_MESES = 60;
const CLAVE = { s: /^\d{4}-\d{2}-\d{2}$/, m: /^\d{4}-\d{2}$/ };
const MAXIMO = { s: MAX_SEMANAS, m: MAX_MESES };

// Un par [total, caché] válido, o null.
function par(v) {
  if (!Array.isArray(v) || !Number.isFinite(v[0]) || v[0] < 0) return null;
  const cache = Number.isFinite(v[1]) && v[1] >= 0 ? Math.min(v[1], v[0]) : 0;
  return [Math.round(v[0]), Math.round(cache)];
}

// Deja solo claves y cifras válidas, y las más recientes, ordenadas. Lo que no se entiende se ignora.
function limpiarSerie(serie, tipo, maximo = MAXIMO) {
  const r = {};
  if (!serie || typeof serie !== 'object' || Array.isArray(serie)) return r;
  const claves = Object.keys(serie).filter((k) => CLAVE[tipo].test(k) && par(serie[k])).sort().slice(-maximo[tipo]);
  for (const k of claves) r[k] = par(serie[k]);
  return r;
}

function limpiarHistorial(h) {
  return { s: limpiarSerie(h && h.s, 's'), m: limpiarSerie(h && h.m, 'm') };
}

// Junta lo publicado con lo recién contado. De cada semana y de cada mes se queda la cifra mayor: Claude Code borra
// sus registros viejos, y lo que ya no está en ellos no puede bajar lo que se contó cuando sí estaba.
function mezclarHistorial(previo, nuevo) {
  const a = limpiarHistorial(previo);
  const b = limpiarHistorial(nuevo);
  const r = {};
  for (const tipo of ['s', 'm']) {
    const junto = { ...a[tipo] };
    for (const [k, v] of Object.entries(b[tipo])) if (!junto[k] || v[0] > junto[k][0]) junto[k] = v;
    r[tipo] = limpiarSerie(junto, tipo);
  }
  return r;
}

/* ---------- quien usa varios ordenadores ---------- */

// Cada ordenador publica lo suyo en la línea `cordada:tokens-equipos`: { login: { equipo: { s: {…}, m: {…} } } }, y el
// total de la persona es la suma. Solo se guarda lo reciente: lo de antes ya está sumado en el histórico, que no baja.
const MAXIMO_EQUIPO = { s: 12, m: 4 };
const EQUIPO = /^[0-9a-f]{12}$/;

// El identificador de este ordenador: aleatorio, para no publicar su nombre (que en Mac, además, cambia con la red). Se
// crea una vez en ~/.cordada/equipo. Si no se puede leer o guardar, null: se publica como antes, sin sumar equipos, porque
// un identificador nuevo en cada arranque contaría el mismo ordenador varias veces.
function idEquipo(archivo = path.join(os.homedir(), '.cordada', 'equipo')) {
  const leer = () => {
    const id = fs.readFileSync(archivo, 'utf8').trim();
    if (!EQUIPO.test(id)) throw new Error(`${archivo} no tiene un identificador válido`);
    return id;
  };
  try {
    if (fs.existsSync(archivo)) return leer();
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    const nuevo = `${archivo}.${process.pid}`;
    fs.writeFileSync(nuevo, `${crypto.randomBytes(6).toString('hex')}\n`);
    try {
      fs.linkSync(nuevo, archivo); // entero o nada, y sin pisar el de otra Cordada que arranque a la vez
    } catch (e) {
      if (e.code !== 'EEXIST') fs.renameSync(nuevo, archivo); // un disco sin enlaces
    } finally {
      fs.rmSync(nuevo, { force: true });
    }
    return leer();
  } catch (e) {
    console.error('[tokens] sin identificador de este ordenador, no se suman tus equipos:', e.message);
    return null;
  }
}

// Los equipos de una persona, limpios, con lo recién contado en el suyo (de cada periodo, la cifra mayor).
function conEquipo(equipos, cuenta) {
  const r = {};
  for (const [id, h] of Object.entries(equipos && typeof equipos === 'object' ? equipos : {})) if (EQUIPO.test(id)) r[id] = limpiarHistorial(h);
  if (cuenta && EQUIPO.test(cuenta.equipo || '')) r[cuenta.equipo] = mezclarHistorial(r[cuenta.equipo], { s: cuenta.semanas, m: cuenta.meses });
  for (const h of Object.values(r)) for (const tipo of ['s', 'm']) h[tipo] = limpiarSerie(h[tipo], tipo, MAXIMO_EQUIPO);
  return r;
}

// La suma de todos los equipos -> { s, m }.
function sumarEquipos(equipos) {
  const r = { s: {}, m: {} };
  for (const h of Object.values(equipos)) {
    for (const tipo of ['s', 'm']) {
      for (const [k, [t, c]] of Object.entries(h[tipo])) {
        const v = r[tipo][k] || [0, 0];
        r[tipo][k] = [v[0] + t, v[1] + c];
      }
    }
  }
  return r;
}

// Los tokens de una persona con todos sus equipos -> { equipos, historial, semana: { total, cache } }. De cada periodo, el
// histórico se queda con la cifra mayor entre lo publicado, lo contado aquí y la suma.
function juntarEquipos(previo, equiposPrevios, cuenta) {
  const equipos = conEquipo(equiposPrevios, cuenta);
  const suma = sumarEquipos(equipos);
  const historial = mezclarHistorial(mezclarHistorial(previo, { s: cuenta.semanas, m: cuenta.meses }), suma);
  const [t, c] = historial.s[cuenta.semana] || [0, 0];
  const semana = t > cuenta.total ? { total: t, cache: c } : { total: cuenta.total, cache: cuenta.cacheLeida };
  return { equipos, historial, semana };
}

module.exports = {
  idEquipo, juntarEquipos,
  ContadorTokens, inicioSemana, claveSemana, claveMes, carpetaRegistros, leerLinea,
  limpiarHistorial, mezclarHistorial, MAX_SEMANAS, MAX_MESES,
};
