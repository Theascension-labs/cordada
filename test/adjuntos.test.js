'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const { Adjuntos, subirPorHttps, etiqueta, limpiarNombre, nombreSeguro, validarArchivo, LIMITE } = require('../lib/adjuntos');

// La API REST de GitHub de mentira: releases, sus archivos, la subida y la descarga con redirección a otro dominio.
function falsoRest({ releases = [], archivos = {} } = {}) {
  const s = { releases: releases.map((r) => ({ ...r })), archivos: { ...archivos }, siguiente: 500 };
  const llamadas = [];
  const json = (status, cuerpo) => new Response(cuerpo == null ? null : JSON.stringify(cuerpo), { status });
  const leer = async (body) => (Buffer.isBuffer(body) ? body : Buffer.from(await new Response(body).arrayBuffer()));
  const f = async (url, init = {}) => {
    const u = new URL(url);
    const metodo = init.method || 'GET';
    llamadas.push({ metodo, host: u.host, ruta: u.pathname, q: u.searchParams, cabeceras: init.headers || {} });
    let m;
    if (u.host === 'objetos.example' && (m = u.pathname.match(/^\/firmado\/(\d+)$/))) {
      const a = Object.values(s.archivos).flat().find((x) => String(x.id) === m[1]);
      return new Response(a.datos, { status: 200, headers: { 'content-length': String(a.datos.length) } });
    }
    if (u.host === 'uploads.github.com' && (m = u.pathname.match(/^\/repos\/o\/hub\/releases\/(\d+)\/assets$/)) && metodo === 'POST') {
      const datos = await leer(init.body);
      const a = {
        id: s.siguiente++, name: u.searchParams.get('name'), label: u.searchParams.get('label'), size: datos.length,
        content_type: init.headers['Content-Type'], uploader: { login: 'a' }, created_at: new Date().toISOString(), datos,
      };
      (s.archivos[m[1]] = s.archivos[m[1]] || []).push(a);
      return json(201, { ...a, datos: undefined });
    }
    if (u.host !== 'api.github.com') throw new Error(`host inesperado: ${u.host}`);
    if (u.pathname === '/repos/o/hub/releases' && metodo === 'GET') {
      const pagina = Number(u.searchParams.get('page'));
      const por = Number(u.searchParams.get('per_page'));
      return json(200, s.releases.slice((pagina - 1) * por, pagina * por));
    }
    if (u.pathname === '/repos/o/hub/releases' && metodo === 'POST') {
      const r = { id: s.siguiente++, ...JSON.parse(init.body) };
      s.releases.push(r);
      return json(201, r);
    }
    if ((m = u.pathname.match(/^\/repos\/o\/hub\/releases\/(\d+)\/assets$/)) && metodo === 'GET') {
      return json(200, (s.archivos[m[1]] || []).map((a) => ({ ...a, datos: undefined })));
    }
    if ((m = u.pathname.match(/^\/repos\/o\/hub\/releases\/assets\/(\d+)$/))) {
      if (metodo === 'DELETE') {
        for (const k of Object.keys(s.archivos)) s.archivos[k] = s.archivos[k].filter((a) => String(a.id) !== m[1]);
        return json(204, null);
      }
      return new Response(null, { status: 302, headers: { location: `https://objetos.example/firmado/${m[1]}?firma=x` } });
    }
    throw new Error(`ruta inesperada: ${metodo} ${u.pathname}`);
  };
  return { s, llamadas, almacen: new Adjuntos({ token: 'TOKEN', org: 'o', repo: 'hub', fetch: f, subir: f }) };
}

const TAREA = { repo: 'o/r', numero: 7, url: 'https://github.com/o/r/issues/7' };
const archivo = (id, nombre, fecha, datos = Buffer.from('x')) => ({
  id, name: `n${id}`, label: nombre, size: datos.length, content_type: 'application/pdf', uploader: { login: 'a' }, created_at: fecha, datos,
});

test('listar: solo los archivos de esa tarea, aunque dos Cordadas le crearan dos releases', async () => {
  const { almacen } = falsoRest({
    releases: [{ id: 1, tag_name: 'cordada/o/r/7' }, { id: 2, tag_name: 'cordada/o/r/8' }, { id: 3, tag_name: 'cordada/o/r/7' }],
    archivos: {
      1: [archivo(11, 'segundo.pdf', '2026-12-06T10:00:00Z')],
      2: [archivo(21, 'de otra tarea.pdf', '2026-12-06T09:00:00Z')],
      3: [archivo(31, 'primero.pdf', '2026-12-06T08:00:00Z')],
    },
  });
  const lista = await almacen.listar(TAREA);
  assert.deepEqual(lista.map((a) => a.nombre), ['primero.pdf', 'segundo.pdf']);
  assert.deepEqual(lista.map((a) => a.id), ['31', '11']);
});

test('subir: la release se crea en borrador la primera vez y se reutiliza después', async () => {
  const { almacen, llamadas } = falsoRest();
  const datos = Buffer.from('contenido del presupuesto');
  const a = await almacen.subir(TAREA, { nombre: 'Presupuesto Marina (v2).pdf', tipo: 'application/pdf', tamano: datos.length, cuerpo: datos });
  assert.equal(a.nombre, 'Presupuesto Marina (v2).pdf');
  assert.equal(a.tamano, datos.length);

  const creada = llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/repos/o/hub/releases');
  assert.ok(creada, 'tenía que crear la release');
  const subida = llamadas.find((l) => l.host === 'uploads.github.com');
  assert.equal(subida.cabeceras['Content-Length'], String(datos.length));
  assert.match(subida.q.get('name'), /^[a-z0-9]+-Presupuesto_Marina_v2_.pdf$/);
  assert.equal(subida.q.get('label'), 'Presupuesto Marina (v2).pdf');

  await almacen.subir(TAREA, { nombre: 'otro.txt', tipo: 'text/plain', tamano: 1, cuerpo: Buffer.from('y') });
  assert.equal(llamadas.filter((l) => l.metodo === 'POST' && l.ruta === '/repos/o/hub/releases').length, 1);
  assert.equal((await almacen.listar(TAREA)).length, 2);
});

test('la release nueva es un borrador con la etiqueta de la tarea (no crea etiqueta en el repo ni avisa a nadie)', async () => {
  const { almacen, s } = falsoRest();
  await almacen.subir(TAREA, { nombre: 'a.txt', tamano: 1, cuerpo: Buffer.from('a') });
  assert.equal(s.releases.length, 1);
  assert.equal(s.releases[0].draft, true);
  assert.equal(s.releases[0].tag_name, etiqueta(TAREA));
});

test('descargar: sigue la redirección de GitHub sin mandar el token al otro dominio', async () => {
  const datos = Buffer.from('bytes del archivo');
  const { almacen, llamadas } = falsoRest({
    releases: [{ id: 1, tag_name: 'cordada/o/r/7' }],
    archivos: { 1: [archivo(11, 'informe.pdf', '2026-12-06T10:00:00Z', datos)] },
  });
  const a = await almacen.descargar(TAREA, '11');
  assert.equal(a.nombre, 'informe.pdf');
  assert.equal(a.tamano, datos.length);
  assert.deepEqual(Buffer.from(await new Response(a.cuerpo).arrayBuffer()), datos);
  const aGitHub = llamadas.find((l) => l.ruta === '/repos/o/hub/releases/assets/11');
  assert.equal(aGitHub.cabeceras.Authorization, 'bearer TOKEN');
  const fuera = llamadas.find((l) => l.host === 'objetos.example');
  assert.ok(fuera, 'tenía que seguir la redirección');
  assert.equal(Object.keys(fuera.cabeceras).some((k) => k.toLowerCase() === 'authorization'), false);
});

test('no descarga ni quita un archivo que no es de esa tarea', async () => {
  const { almacen, llamadas } = falsoRest({
    releases: [{ id: 1, tag_name: 'cordada/o/r/7' }, { id: 2, tag_name: 'cordada/o/r/8' }],
    archivos: { 1: [archivo(11, 'mio.pdf', '2026-12-06T10:00:00Z')], 2: [archivo(21, 'ajeno.pdf', '2026-12-06T10:00:00Z')] },
  });
  await assert.rejects(almacen.descargar(TAREA, '21'), (e) => e.status === 404 && e.codigo === 'sin-adjunto');
  await assert.rejects(almacen.quitar(TAREA, '21'), (e) => e.status === 404);
  assert.equal(llamadas.some((l) => l.metodo === 'DELETE' || l.ruta.endsWith('/assets/21')), false);
  await almacen.quitar(TAREA, '11');
  assert.equal((await almacen.listar(TAREA)).length, 0);
});

test('sin permiso en el repo de los adjuntos, lo dice claro', async () => {
  const almacen = new Adjuntos({ token: 'T', org: 'o', repo: 'hub', fetch: async () => new Response('{"message":"Not Found"}', { status: 404 }) });
  await assert.rejects(almacen.listar(TAREA), (e) => e.codigo === 'sin-permiso-adjuntos' && /o\/hub/.test(e.message));
});

test('recuento para el clip de las tarjetas: solo releases de Cordada y solo archivos subidos del todo', async () => {
  const { almacen } = falsoRest({
    releases: [
      { id: 1, tag_name: 'cordada/o/r/7', assets: [{ state: 'uploaded' }, { state: 'starter' }] },
      { id: 2, tag_name: 'cordada/o/r/7', assets: [{ state: 'uploaded' }] },
      { id: 3, tag_name: 'cordada/o/r/8', assets: [] },
      { id: 4, tag_name: 'v1.0', assets: [{ state: 'uploaded' }] },
    ],
  });
  const cuenta = await almacen.recuento();
  assert.deepEqual([...cuenta], [['cordada/o/r/7', 2]]);
});

test('si la lista de releases tarda o falla, el tablero no la espera: carga sin clips', async (t) => {
  const { AlmacenGitHub } = require('../lib/github');
  t.mock.method(console, 'error', () => {});
  const almacen = new AlmacenGitHub({ token: 'T', config: { org: 'o', repoGeneral: 'hub', equipo: {} } });
  almacen.adj = { recuento: () => new Promise(() => {}) }; // GitHub que no contesta
  const t0 = Date.now();
  assert.equal(await almacen.recuentoAdjuntos(50), null);
  assert.ok(Date.now() - t0 < 1000);
  almacen.adj = { recuento: async () => { throw new Error('sin permiso'); } };
  assert.equal(await almacen.recuentoAdjuntos(50), null);
});

test('la etiqueta lleva el dueño del repo: dos repos con el mismo nombre no comparten archivos', () => {
  assert.notEqual(etiqueta({ repo: 'tu-equipo/tienda-online', numero: 3 }), etiqueta({ repo: 'otra-cuenta/tienda-online', numero: 3 }));
});

test('un archivo que se quedó a medio subir no sale en la lista', async () => {
  const { almacen } = falsoRest({
    releases: [{ id: 1, tag_name: 'cordada/o/r/7' }],
    archivos: { 1: [{ ...archivo(11, 'bueno.pdf', '2026-12-06T10:00:00Z'), state: 'uploaded' }, { ...archivo(12, 'cortado.mp4', '2026-12-06T10:01:00Z'), state: 'starter' }] },
  });
  assert.deepEqual((await almacen.listar(TAREA)).map((a) => a.nombre), ['bueno.pdf']);
});

test('la subida pasa los bytes según llegan, con su tamaño exacto, y se corta si el navegador corta', async (t) => {
  const recibidas = [];
  const servidor = http.createServer((req, res) => {
    const trozos = [];
    req.on('data', (c) => trozos.push(c));
    req.on('end', () => {
      recibidas.push({ largo: req.headers['content-length'], chunked: req.headers['transfer-encoding'], datos: Buffer.concat(trozos) });
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end('{"id":1}');
    });
    req.on('aborted', () => recibidas.push({ cortada: true }));
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  t.after(() => servidor.close());
  const url = `http://127.0.0.1:${servidor.address().port}/subir`;

  const flujo = new PassThrough();
  const promesa = subirPorHttps(url, { method: 'POST', headers: { 'Content-Length': '11' }, body: flujo });
  flujo.write('hola ');
  setTimeout(() => flujo.end('mundo!'), 20);
  const r = await promesa;
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { id: 1 });
  assert.equal(recibidas[0].largo, '11');
  assert.equal(recibidas[0].chunked, undefined);
  assert.equal(recibidas[0].datos.toString(), 'hola mundo!');

  const cortado = new PassThrough();
  const fallo = subirPorHttps(url, { method: 'POST', headers: { 'Content-Length': '100' }, body: cortado });
  cortado.write('a medias');
  setTimeout(() => cortado.destroy(new Error('el navegador cerró')), 20);
  await assert.rejects(fallo);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(recibidas.some((x) => x.cortada), 'GitHub no se queda esperando el resto');
});

test('nombres: sin carpetas, y dentro de GitHub solo caracteres seguros', () => {
  assert.equal(limpiarNombre('C:\\Users\\x\\Escritorio\\contrato.pdf'), 'contrato.pdf');
  assert.equal(limpiarNombre('../../etc/passwd'), 'passwd');
  assert.match(nombreSeguro('Señal «buena».mp4', 0), /^0-Senal_buena_.mp4$/);
  assert.match(nombreSeguro('...', 0), /^0-archivo$/);
});

test('archivos vacíos o de 2 GB o más no se suben', () => {
  assert.throws(() => validarArchivo('a.pdf', 0), (e) => e.status === 400);
  assert.throws(() => validarArchivo('a.pdf', Number.NaN), (e) => e.status === 400);
  assert.throws(() => validarArchivo('a.pdf', LIMITE + 1), (e) => e.status === 413);
  assert.throws(() => validarArchivo('', 10), (e) => e.status === 400);
  validarArchivo('a.pdf', LIMITE);
});
