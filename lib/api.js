'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { ErrorHub } = require('./github');

const PUBLICO = path.join(__dirname, '..', 'public');
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};
const CSP = [
  "default-src 'self'",
  "img-src 'self' data: https://avatars.githubusercontent.com",
  "style-src 'self'",
  "font-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
const LIMITE_CUERPO = 200 * 1024;
const VALE_DESCARGA_MS = 60 * 1000;
const TIPO_MIME = /^[\w.+-]+\/[\w.+-]+$/;

// Content-Disposition con el nombre de verdad (filename*, UTF-8) y uno de respaldo solo en ASCII.
function disposicion(nombre) {
  const ascii = String(nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]|["\\]/g, '_');
  const utf8 = encodeURIComponent(nombre).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

function cabecerasBase(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', CSP);
}

function enviarJson(res, status, datos) {
  cabecerasBase(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(datos));
}

function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    let tam = 0;
    const trozos = [];
    req.on('data', (t) => {
      tam += t.length;
      if (tam > LIMITE_CUERPO) {
        reject(Object.assign(new Error('Petición demasiado grande.'), { status: 413 }));
        req.destroy();
        return;
      }
      trozos.push(t);
    });
    req.on('end', () => {
      if (!trozos.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(trozos).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('El cuerpo no es JSON válido.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// La interfaz se lee entera al arrancar y se sirve de memoria: así la página nunca va por delante del servidor. Si se
// leyera del disco en cada petición, tras actualizar el código saldrían botones que el servidor en marcha aún no sabe
// atender. Un cambio se ve al reiniciar.
function cargarPublico(dir) {
  const archivos = new Map();
  (function recorrer(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const ruta = path.join(d, e.name);
      if (e.isDirectory()) recorrer(ruta);
      else if (e.isFile()) archivos.set(ruta, fs.readFileSync(ruta));
    }
  })(dir);
  return archivos;
}

function estatico(req, res, url, dir, archivos) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return enviarJson(res, 405, { error: 'Método no permitido.' });
  let ruta;
  try {
    ruta = decodeURIComponent(url.pathname);
  } catch {
    return enviarJson(res, 400, { error: 'Ruta no válida.' });
  }
  if (ruta === '/') ruta = '/index.html';
  const archivo = path.normalize(path.join(dir, ruta));
  if (!archivo.startsWith(dir + path.sep)) return enviarJson(res, 403, { error: 'Fuera de la carpeta pública.' });
  const datos = archivos.get(archivo);
  if (!datos) return enviarJson(res, 404, { error: 'No existe.' });
  cabecerasBase(res);
  res.writeHead(200, {
    'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : datos);
}

// Solo acepta peticiones a 127.0.0.1/localhost con la cabecera X-Hub: así otra web abierta en el navegador
// no puede usar tu sesión de GitHub a través de este servidor (el navegador no deja mandar esa cabecera
// a otro origen sin permiso, y aquí no se da ese permiso).
//
// `version` es el commit con el que arrancó el servidor y `cerrar`, cómo se apaga: los usa el icono del Escritorio para
// cambiar una Cordada que se ha quedado atrás por la nueva (scripts/al-dia.js).
function crearManejador({ almacen, puerto, publico = PUBLICO, version = null, demo = false, cerrar = null }) {
  const hosts = new Set([`127.0.0.1:${puerto}`, `localhost:${puerto}`]);
  const dir = path.resolve(publico);
  const archivos = cargarPublico(dir);
  let aMedias = 0; // escrituras y descargas en curso: con alguna, no se cierra
  const vales = new Map(); // vale de descarga -> { tarea, adjunto, caduca }

  // El archivo sube tal cual (no en JSON), con su nombre en X-Nombre, y se pasa a GitHub según llega, sin guardarlo
  // entero en memoria. Sigue exigiendo X-Hub, como el resto de la API.
  async function subirAdjunto(req, res, id) {
    let nombre;
    try {
      nombre = decodeURIComponent(String(req.headers['x-nombre'] || ''));
    } catch {
      return enviarJson(res, 400, { error: 'El nombre del archivo no es válido.' });
    }
    const tipo = String(req.headers['content-type'] || '').split(';')[0].trim();
    const tamano = Number(req.headers['content-length']);
    const r = await almacen.adjuntar(id, { nombre, tipo: TIPO_MIME.test(tipo) ? tipo : 'application/octet-stream', tamano, cuerpo: req });
    return enviarJson(res, 201, r);
  }

  // La descarga la abre el navegador como un enlace normal, que no lleva la cabecera X-Hub. En su lugar lleva un vale:
  // aleatorio, de un solo uso, que caduca al minuto y que solo se consigue por la API con X-Hub. Otra web no puede
  // conseguirlo, así que tampoco puede usar esta ruta.
  function darVale(tarea, adjunto) {
    const ahora = Date.now();
    for (const [v, d] of vales) if (d.caduca < ahora) vales.delete(v);
    const vale = crypto.randomBytes(24).toString('hex');
    vales.set(vale, { tarea, adjunto, caduca: ahora + VALE_DESCARGA_MS });
    return `/api/descargas/${vale}`;
  }

  async function descargar(req, res, vale) {
    const v = vales.get(vale);
    vales.delete(vale);
    if (!v || v.caduca < Date.now()) return enviarJson(res, 404, { error: 'Ese enlace de descarga ya no vale: vuelve a pulsar Descargar.' });
    const a = await almacen.descargarAdjunto(v.tarea, v.adjunto);
    cabecerasBase(res);
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': disposicion(a.nombre),
      'Cache-Control': 'no-store',
      ...(a.tamano ? { 'Content-Length': String(a.tamano) } : {}),
    });
    const fuente = Buffer.isBuffer(a.cuerpo) ? Readable.from([a.cuerpo]) : Readable.fromWeb(a.cuerpo);
    try {
      await pipeline(fuente, res);
    } catch (e) {
      console.error('[adjuntos] descarga cortada:', e.message); // ya se mandó la cabecera: solo queda cortar
      res.destroy();
    }
  }

  async function api(req, res, url) {
    const p = url.pathname;
    let m;
    if ((m = p.match(/^\/api\/descargas\/([0-9a-f]{48})$/)) && req.method === 'GET') return descargar(req, res, m[1]);
    if (req.headers['x-hub'] !== '1') return enviarJson(res, 403, { error: 'Falta la cabecera X-Hub.' });
    if ((m = p.match(/^\/api\/tareas\/([\w-]+)\/adjuntos$/)) && req.method === 'POST') return subirAdjunto(req, res, m[1]);
    if (req.method !== 'GET' && !String(req.headers['content-type'] || '').startsWith('application/json')) {
      return enviarJson(res, 415, { error: 'Se espera JSON.' });
    }
    if (req.method === 'GET' && p === '/api/version') return enviarJson(res, 200, { app: 'cordada', version, demo });
    if (req.method === 'POST' && p === '/api/cerrar' && cerrar) {
      if (aMedias) return enviarJson(res, 409, { error: 'Hay algo a medio guardar, subir o descargar.' });
      res.on('finish', cerrar);
      return enviarJson(res, 200, { cerrando: true });
    }
    if (req.method === 'GET' && p === '/api/datos') return enviarJson(res, 200, await almacen.datos());
    if (req.method === 'POST' && p === '/api/tareas') {
      return enviarJson(res, 201, { tarea: await almacen.crear(await leerCuerpo(req)) });
    }
    if ((m = p.match(/^\/api\/tareas\/([\w-]+)$/)) && req.method === 'PATCH') {
      return enviarJson(res, 200, { tarea: await almacen.actualizar(m[1], await leerCuerpo(req)) });
    }
    if ((m = p.match(/^\/api\/tareas\/([\w-]+)\/comentarios$/))) {
      if (req.method === 'GET') return enviarJson(res, 200, { comentarios: await almacen.comentarios(m[1]) });
      if (req.method === 'POST') {
        const cuerpo = await leerCuerpo(req);
        return enviarJson(res, 201, { comentario: await almacen.comentar(m[1], cuerpo.cuerpo) });
      }
    }
    if ((m = p.match(/^\/api\/tareas\/([\w-]+)\/adjuntos$/)) && req.method === 'GET') {
      return enviarJson(res, 200, { adjuntos: await almacen.adjuntos(m[1]) });
    }
    if ((m = p.match(/^\/api\/tareas\/([\w-]+)\/adjuntos\/(\d+)$/)) && req.method === 'DELETE') {
      return enviarJson(res, 200, { adjunto: await almacen.quitarAdjunto(m[1], m[2]) });
    }
    if ((m = p.match(/^\/api\/tareas\/([\w-]+)\/adjuntos\/(\d+)\/descarga$/)) && req.method === 'POST') {
      const existe = (await almacen.adjuntos(m[1])).some((a) => a.id === m[2]);
      if (!existe) throw new ErrorHub('Ese adjunto ya no está en esta tarea.', 404, 'sin-adjunto');
      return enviarJson(res, 201, { url: darVale(m[1], m[2]) });
    }
    if ((m = p.match(/^\/api\/tareas\/([\w-]+)\/dividir$/)) && req.method === 'POST') {
      return enviarJson(res, 201, { tareas: await almacen.dividir(m[1], await leerCuerpo(req)) });
    }
    if (req.method === 'PATCH' && p === '/api/yo') {
      const cuerpo = await leerCuerpo(req);
      return enviarJson(res, 200, { persona: await almacen.cambiarApodo(cuerpo.apodo) });
    }
    if (req.method === 'POST' && p === '/api/clientes') {
      const cuerpo = await leerCuerpo(req);
      return enviarJson(res, 201, { opcion: await almacen.anadirCliente(cuerpo.nombre) });
    }
    return enviarJson(res, 404, { error: 'Esa ruta no existe.' });
  }

  return async function manejar(req, res) {
    try {
      if (!hosts.has(req.headers.host)) return enviarJson(res, 421, { error: 'Host no permitido.' });
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (url.pathname.startsWith('/api/')) {
        const cuenta = url.pathname !== '/api/cerrar' && (req.method !== 'GET' || url.pathname.startsWith('/api/descargas/'));
        if (!cuenta) return await api(req, res, url);
        aMedias += 1;
        try {
          return await api(req, res, url);
        } finally {
          aMedias -= 1;
        }
      }
      return estatico(req, res, url, dir, archivos);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500 && !e.codigo) console.error('[hub]', e.message);
      return enviarJson(res, status, { error: e.message || 'Error inesperado.', codigo: e.codigo || null });
    }
  };
}

module.exports = { crearManejador };
