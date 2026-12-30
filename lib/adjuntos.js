'use strict';

// Adjuntos de las tareas: los sube uno y cualquiera del equipo los descarga desde la interfaz.
//
// GitHub no deja subir archivos a una issue por su API: arrastrarlos a un comentario solo funciona en su web. Así que
// cada tarea guarda los suyos como archivos de una release EN BORRADOR del repo general (`repoGeneral` en
// hub.config.json), una release por tarea. En borrador a propósito: no crea etiqueta en el
// repo, no avisa a quien lo vigila y solo la ve quien puede escribir en él. Cada archivo, por debajo de 2 GiB.
// No publiques esas releases desde la web de GitHub: crearías la etiqueta y saltaría el aviso de release nueva.
//
// La release de una tarea se reconoce por su etiqueta, `cordada/<dueño>/<repo>/<número>`: con el dueño, para que la
// tarea 3 de «web» en la organización y la 3 de otro «web» en una cuenta personal no compartan archivos. Si dos Cordadas
// la crean a la vez, habrá dos con la misma etiqueta: se leen juntas.
//
// La subida va con el módulo https de Node, no con fetch: fetch corta a los 5 minutos de esperar la respuesta, y un
// vídeo grande con una conexión lenta tarda más en subir. Por lo mismo, server.js quita el límite de tiempo por petición.

const http = require('node:http');
const https = require('node:https');
const { pipeline } = require('node:stream');
const { ErrorHub } = require('./github');

const REST = 'https://api.github.com';
const SUBIDAS = 'https://uploads.github.com';
const LIMITE = 2 * 1024 ** 3 - 1; // GitHub: cada archivo de una release, por debajo de 2 GiB
const POR_PAGINA = 100;
const PAGINAS = 20;
const SIN_ACTIVIDAD_MS = 5 * 60 * 1000;

function etiqueta(tarea) {
  return `cordada/${tarea.repo}/${tarea.numero}`;
}

// Una petición con https que devuelve lo mismo que fetch necesita aquí (ok, status y json), con el cuerpo pasado según
// llega: un Buffer o un stream de Node (el archivo que está mandando el navegador). Sin límite de tiempo propio. (Acepta
// http solo para los tests, con un servidor local.)
function subirPorHttps(url, { method, headers, body }) {
  return new Promise((resolve, reject) => {
    let hecho = false;
    const modulo = String(url).startsWith('http:') ? http : https;
    const salida = modulo.request(url, { method, headers }, (res) => {
      const trozos = [];
      res.on('data', (t) => trozos.push(t));
      res.on('end', () => {
        hecho = true;
        const texto = Buffer.concat(trozos).toString('utf8');
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: async () => JSON.parse(texto) });
      });
      res.on('error', (e) => { if (!hecho) { hecho = true; reject(e); } });
    });
    salida.on('error', (e) => { if (!hecho) { hecho = true; reject(e); } });
    // Sin límite total, pero sí si la conexión se queda muda 5 minutos: así una subida nunca se queda esperando para siempre.
    salida.setTimeout(SIN_ACTIVIDAD_MS, () => salida.destroy(new Error('GitHub dejó de responder durante la subida.')));
    if (Buffer.isBuffer(body)) salida.end(body);
    // Si el navegador corta a medias, se corta también la subida a GitHub en vez de dejarla esperando bytes.
    else pipeline(body, salida, (e) => { if (e) salida.destroy(e); });
  });
}

// El nombre que se enseña y con el que se descarga: sin carpetas ni caracteres de control.
function limpiarNombre(nombre) {
  return String(nombre || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
}

// El nombre del archivo dentro de GitHub: solo letras, números, punto, guion y guion bajo (GitHub cambia los demás a su
// manera) y un prefijo único, porque en una release no caben dos archivos con el mismo nombre. El nombre de verdad va en
// la etiqueta del archivo (label), y es el que se ve y con el que se descarga.
function nombreSeguro(nombre, ahora = Date.now()) {
  const limpio = limpiarNombre(nombre).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_').replace(/^[._-]+|[._-]+$/g, '').slice(-90);
  return `${ahora.toString(36)}-${limpio || 'archivo'}`;
}

function validarArchivo(nombre, tamano) {
  if (!limpiarNombre(nombre)) throw new ErrorHub('El archivo necesita un nombre.', 400);
  if (!Number.isFinite(tamano) || tamano <= 0) throw new ErrorHub('El archivo está vacío.', 400);
  if (tamano > LIMITE) throw new ErrorHub('GitHub solo admite archivos de menos de 2 GB.', 413);
}

const MB = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
function tamanoLegible(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${MB.format(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${MB.format(bytes / 1024 ** 2)} MB`;
  return `${MB.format(bytes / 1024 ** 3)} GB`;
}

// El comentario que deja Cordada en la tarea al adjuntar: así les suena la campana a los demás.
function textoAdjunto(a) {
  return `📎 Adjunto «${a.nombre}» (${tamanoLegible(a.tamano)}). Se descarga desde Cordada, en el detalle de esta tarea.\n\n`
    + `<!-- cordada:adjunto ${a.id} -->`;
}

function normalizarAdjunto(a) {
  return {
    id: String(a.id),
    nombre: a.label || a.name,
    tamano: a.size,
    tipo: a.content_type || 'application/octet-stream',
    subidoPor: (a.uploader && a.uploader.login) || null,
    fecha: a.created_at,
  };
}

class Adjuntos {
  // fetch: para leer, borrar y descargar; subir: para la subida (ver subirPorHttps). Los tests pasan uno de mentira.
  constructor({ token, org, repo, fetch: f = globalThis.fetch, subir = subirPorHttps }) {
    this.token = token;
    this.ruta = `/repos/${org}/${repo}`;
    this.donde = `${org}/${repo}`;
    this.fetch = f;
    this.subirA = subir;
  }

  cabeceras(extra = {}) {
    return {
      Authorization: `bearer ${this.token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'cordada',
      'X-GitHub-Api-Version': '2022-11-28', ...extra,
    };
  }

  async pedir(url, init, f = this.fetch) {
    try {
      return await f(url, init);
    } catch {
      throw new ErrorHub('No hay conexión con GitHub. Revisa internet y vuelve a intentarlo.', 503, 'sin-conexion');
    }
  }

  async comprobar(r) {
    if (r.ok) return r;
    if (r.status === 401) throw new ErrorHub('GitHub no reconoce tu sesión.', 401, 'sin-sesion');
    const d = await r.json().catch(() => ({}));
    if (r.status === 403 || r.status === 404) {
      throw new ErrorHub(`No puedo usar ${this.donde}, donde se guardan los adjuntos: tu cuenta necesita permiso de escritura en ese repo.`, 403, 'sin-permiso-adjuntos');
    }
    throw new ErrorHub(`GitHub respondió ${r.status}${d.message ? `: ${d.message}` : ''}.`, 502);
  }

  async json(metodo, ruta, cuerpo) {
    const r = await this.comprobar(await this.pedir(`${REST}${this.ruta}${ruta}`, {
      method: metodo,
      headers: this.cabeceras(cuerpo ? { 'Content-Type': 'application/json' } : {}),
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    }));
    return r.status === 204 ? null : r.json();
  }

  async releases() {
    const todas = [];
    for (let pagina = 1; pagina <= PAGINAS; pagina++) {
      const lista = await this.json('GET', `/releases?per_page=${POR_PAGINA}&page=${pagina}`);
      todas.push(...lista);
      if (lista.length < POR_PAGINA) break;
    }
    return todas;
  }

  async releasesDe(tarea) {
    const buscada = etiqueta(tarea);
    return (await this.releases()).filter((r) => r.tag_name === buscada);
  }

  // Cuántos adjuntos tiene cada tarea, por etiqueta, para el clip de las tarjetas. Sale de la lista de releases, que ya
  // trae sus archivos: una consulta (o una por cada 100 releases) en cada sincronización.
  async recuento() {
    const cuenta = new Map();
    for (const r of await this.releases()) {
      if (!String(r.tag_name).startsWith('cordada/')) continue;
      const n = (r.assets || []).filter((a) => !a.state || a.state === 'uploaded').length;
      if (n) cuenta.set(r.tag_name, (cuenta.get(r.tag_name) || 0) + n);
    }
    return cuenta;
  }

  async listar(tarea) {
    const adjuntos = [];
    for (const rel of await this.releasesDe(tarea)) {
      for (let pagina = 1; pagina <= PAGINAS; pagina++) {
        const lista = await this.json('GET', `/releases/${rel.id}/assets?per_page=${POR_PAGINA}&page=${pagina}`);
        // Una subida cortada a medias puede dejar un archivo sin terminar (estado distinto de 'uploaded'): no se enseña.
        adjuntos.push(...lista.filter((a) => !a.state || a.state === 'uploaded').map(normalizarAdjunto));
        if (lista.length < POR_PAGINA) break;
      }
    }
    return adjuntos.sort((a, b) => Date.parse(a.fecha) - Date.parse(b.fecha));
  }

  async buscar(tarea, id) {
    const a = (await this.listar(tarea)).find((x) => x.id === String(id));
    if (!a) throw new ErrorHub('Ese adjunto ya no está en esta tarea.', 404, 'sin-adjunto');
    return a;
  }

  // cuerpo: el archivo tal como llega del navegador (un stream de Node) o un Buffer; tamano, sus bytes exactos.
  async subir(tarea, { nombre, tipo, tamano, cuerpo }) {
    validarArchivo(nombre, tamano);
    const visible = limpiarNombre(nombre);
    let rel = (await this.releasesDe(tarea))[0];
    if (!rel) {
      rel = await this.json('POST', '/releases', {
        tag_name: etiqueta(tarea),
        name: `Adjuntos de ${tarea.repo}#${tarea.numero}`,
        body: `Archivos adjuntos de la tarea ${tarea.url || `${tarea.repo}#${tarea.numero}`}, subidos desde Cordada.\n\n`
          + 'Es un borrador a propósito: así no crea etiqueta en el repo ni avisa a nadie. No la publiques.',
        draft: true,
      });
    }
    const q = new URLSearchParams({ name: nombreSeguro(visible), label: visible });
    const r = await this.comprobar(await this.pedir(`${SUBIDAS}${this.ruta}/releases/${rel.id}/assets?${q}`, {
      method: 'POST',
      headers: this.cabeceras({ 'Content-Type': tipo || 'application/octet-stream', 'Content-Length': String(tamano) }),
      body: cuerpo,
    }, this.subirA));
    return normalizarAdjunto(await r.json());
  }

  // GitHub contesta con una redirección a una URL firmada de otro dominio, o con el archivo directamente. A esa otra URL
  // no se le manda el token: ya va firmada, y el token no sale hacia otro dominio.
  async descargar(tarea, id) {
    const a = await this.buscar(tarea, id);
    let r = await this.pedir(`${REST}${this.ruta}/releases/assets/${a.id}`, {
      headers: this.cabeceras({ Accept: 'application/octet-stream' }),
      redirect: 'manual',
    });
    if (r.status >= 300 && r.status < 400) {
      const destino = new URL(r.headers.get('location') || '', REST);
      if (destino.protocol !== 'https:') throw new ErrorHub('GitHub ha redirigido la descarga a una dirección no segura.', 502);
      r = await this.pedir(destino.href, { headers: { 'User-Agent': 'cordada' } });
    }
    await this.comprobar(r);
    const largo = Number(r.headers.get('content-length'));
    return { ...a, tamano: Number.isFinite(largo) && largo > 0 ? largo : null, cuerpo: r.body };
  }

  async quitar(tarea, id) {
    const a = await this.buscar(tarea, id);
    await this.json('DELETE', `/releases/assets/${a.id}`);
    return a;
  }
}

module.exports = { Adjuntos, subirPorHttps, etiqueta, limpiarNombre, nombreSeguro, validarArchivo, tamanoLegible, textoAdjunto, normalizarAdjunto, LIMITE };
