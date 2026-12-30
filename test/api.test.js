'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { crearManejador } = require('../lib/api');
const { AlmacenDemo } = require('../lib/demo');

async function arrancar() {
  const servidor = http.createServer();
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const puerto = servidor.address().port;
  servidor.on('request', crearManejador({ almacen: new AlmacenDemo(), puerto }));
  return { servidor, puerto };
}

// fetch no deja cambiar la cabecera Host, así que las pruebas de Host van con http.request. El cuerpo va siempre con su
// Content-Length, como lo manda el navegador (sin él, Node manda el de un DELETE sin enmarcar y el servidor da 400).
function peticion(puerto, { metodo = 'GET', ruta = '/', cabeceras = {}, cuerpo } = {}) {
  const datos = cuerpo === undefined ? null : Buffer.from(typeof cuerpo === 'string' || Buffer.isBuffer(cuerpo) ? cuerpo : JSON.stringify(cuerpo));
  const largo = datos ? { 'Content-Length': String(datos.length) } : {};
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: puerto, method: metodo, path: ruta, headers: { Host: `localhost:${puerto}`, ...largo, ...cabeceras } }, (res) => {
      const trozos = [];
      res.on('data', (t) => trozos.push(t));
      res.on('end', () => {
        const texto = Buffer.concat(trozos).toString('utf8');
        let json = null;
        try { json = JSON.parse(texto); } catch { /* no es JSON */ }
        resolve({ status: res.statusCode, cabeceras: res.headers, texto, json });
      });
    });
    req.on('error', reject);
    if (datos) req.write(datos);
    req.end();
  });
}

const API = { 'X-Hub': '1', 'Content-Type': 'application/json' };

test('servidor local: seguridad', async (t) => {
  const { servidor, puerto } = await arrancar();
  t.after(() => servidor.close());

  await t.test('sirve la página con CSP y sin dejar enmarcarla', async () => {
    const r = await peticion(puerto, { ruta: '/' });
    assert.equal(r.status, 200);
    assert.match(r.texto, /<title>Cordada<\/title>/);
    assert.match(r.cabeceras['content-security-policy'], /frame-ancestors 'none'/);
  });

  await t.test('la API sin la cabecera X-Hub se rechaza (otra web no puede usar tu sesión)', async () => {
    const r = await peticion(puerto, { ruta: '/api/datos' });
    assert.equal(r.status, 403);
  });

  await t.test('otro Host se rechaza (DNS rebinding)', async () => {
    const r = await peticion(puerto, { ruta: '/api/datos', cabeceras: { 'X-Hub': '1', Host: `evil.example:${puerto}` } });
    assert.equal(r.status, 421);
  });

  await t.test('escribir sin JSON se rechaza', async () => {
    const r = await peticion(puerto, { metodo: 'POST', ruta: '/api/tareas', cabeceras: { 'X-Hub': '1', 'Content-Type': 'text/plain' }, cuerpo: '{"titulo":"x"}' });
    assert.equal(r.status, 415);
  });

  await t.test('no se sale de la carpeta pública', async () => {
    for (const ruta of ['/..%2fserver.js', '/%2e%2e/hub.config.json', '/../lib/token.js']) {
      const r = await peticion(puerto, { ruta });
      assert.ok([403, 404].includes(r.status), `${ruta} dio ${r.status}`);
      assert.doesNotMatch(r.texto, /obtenerToken|"org"/);
    }
  });
});

test('servidor local: flujo de una tarea en modo demo', async (t) => {
  const { servidor, puerto } = await arrancar();
  t.after(() => servidor.close());

  const datos = (await peticion(puerto, { ruta: '/api/datos', cabeceras: API })).json;
  assert.equal(datos.modo, 'demo');
  const estado = (n) => datos.campos.estado.opciones.find((o) => o.nombre === n).id;
  const cliente = datos.campos.cliente.opciones[0].id;

  const creada = await peticion(puerto, {
    metodo: 'POST', ruta: '/api/tareas', cabeceras: API,
    cuerpo: { titulo: '  Llamar al cliente  ', cliente, asignados: ['bruno'], fecha: '2026-12-09' },
  });
  assert.equal(creada.status, 201);
  const tarea = creada.json.tarea;
  assert.equal(tarea.titulo, 'Llamar al cliente');
  assert.equal(tarea.estado, estado('Bandeja'));

  const hecha = await peticion(puerto, { metodo: 'PATCH', ruta: `/api/tareas/${tarea.id}`, cabeceras: API, cuerpo: { estado: estado('Hecho') } });
  assert.equal(hecha.json.tarea.abierta, false);
  const reabierta = await peticion(puerto, { metodo: 'PATCH', ruta: `/api/tareas/${tarea.id}`, cabeceras: API, cuerpo: { estado: estado('En curso') } });
  assert.equal(reabierta.json.tarea.abierta, true);

  const comentario = await peticion(puerto, { metodo: 'POST', ruta: `/api/tareas/${tarea.id}/comentarios`, cabeceras: API, cuerpo: { cuerpo: 'Hecho a medias' } });
  assert.equal(comentario.status, 201);
  const lista = await peticion(puerto, { ruta: `/api/tareas/${tarea.id}/comentarios`, cabeceras: API });
  assert.equal(lista.json.comentarios.length, 1);

  const sinTitulo = await peticion(puerto, { metodo: 'POST', ruta: '/api/tareas', cabeceras: API, cuerpo: { titulo: '   ' } });
  assert.equal(sinTitulo.status, 400);
  const opcionFalsa = await peticion(puerto, { metodo: 'PATCH', ruta: `/api/tareas/${tarea.id}`, cabeceras: API, cuerpo: { estado: 'O_no_existe' } });
  assert.equal(opcionFalsa.status, 400);
  const repetido = await peticion(puerto, { metodo: 'POST', ruta: '/api/clientes', cabeceras: API, cuerpo: { nombre: 'café norte' } });
  assert.equal(repetido.status, 409);
});

test('adjuntos: subir, descargar con un vale de un solo uso y quitar (demo)', async (t) => {
  const { servidor, puerto } = await arrancar();
  t.after(() => servidor.close());

  const datos = (await peticion(puerto, { ruta: '/api/datos', cabeceras: API })).json;
  const tarea = datos.tareas[0];
  const contenido = Buffer.from('un PDF de mentira, con ñ');
  const nombre = 'Presupuesto «Marina».pdf';
  const subir = (cabeceras) => peticion(puerto, {
    metodo: 'POST', ruta: `/api/tareas/${tarea.id}/adjuntos`, cuerpo: contenido,
    cabeceras: { 'Content-Type': 'application/pdf', 'X-Nombre': encodeURIComponent(nombre), ...cabeceras },
  });

  assert.equal((await subir({})).status, 403, 'sin X-Hub, otra web no puede subir con tu sesión');
  const subida = await subir({ 'X-Hub': '1' });
  assert.equal(subida.status, 201);
  assert.equal(subida.json.adjunto.nombre, nombre);
  assert.match(subida.json.comentario.cuerpo, /Adjunto «Presupuesto «Marina»\.pdf»/);

  const lista = await peticion(puerto, { ruta: `/api/tareas/${tarea.id}/adjuntos`, cabeceras: API });
  assert.equal(lista.json.adjuntos.length, 1);
  const id = lista.json.adjuntos[0].id;
  const clip = async () => (await peticion(puerto, { ruta: '/api/datos', cabeceras: API })).json.tareas.find((x) => x.id === tarea.id).adjuntos;
  assert.equal(await clip(), 1, 'la tarjeta sabe que tiene un adjunto (el clip)');

  const vale = await peticion(puerto, { metodo: 'POST', ruta: `/api/tareas/${tarea.id}/adjuntos/${id}/descarga`, cabeceras: API, cuerpo: {} });
  assert.equal(vale.status, 201);
  const bajada = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: puerto, path: vale.json.url, headers: { Host: `localhost:${puerto}` } }, (res) => {
      const trozos = [];
      res.on('data', (c) => trozos.push(c));
      res.on('end', () => resolve({ status: res.statusCode, cabeceras: res.headers, datos: Buffer.concat(trozos) }));
    }).on('error', reject);
  });
  assert.equal(bajada.status, 200);
  assert.deepEqual(bajada.datos, contenido);
  assert.match(bajada.cabeceras['content-disposition'], /^attachment; filename="Presupuesto _Marina_.pdf"; filename\*=UTF-8''Presupuesto%20%C2%ABMarina%C2%BB\.pdf$/);
  assert.equal((await peticion(puerto, { ruta: vale.json.url })).status, 404, 'el vale vale una sola vez');
  assert.equal((await peticion(puerto, { ruta: `/api/descargas/${'0'.repeat(48)}` })).status, 404);

  const quitado = await peticion(puerto, { metodo: 'DELETE', ruta: `/api/tareas/${tarea.id}/adjuntos/${id}`, cabeceras: API, cuerpo: {} });
  assert.equal(quitado.status, 200);
  assert.equal((await peticion(puerto, { ruta: `/api/tareas/${tarea.id}/adjuntos`, cabeceras: API })).json.adjuntos.length, 0);
  assert.equal(await clip(), 0, 'sin adjuntos, sin clip');
  const otraVez = await peticion(puerto, { metodo: 'POST', ruta: `/api/tareas/${tarea.id}/adjuntos/${id}/descarga`, cabeceras: API, cuerpo: {} });
  assert.equal(otraVez.status, 404);
});

test('cambiar tu nombre desde el panel de perfil (demo)', async (t) => {
  const { servidor, puerto } = await arrancar();
  t.after(() => servidor.close());

  const sinCabecera = await peticion(puerto, { metodo: 'PATCH', ruta: '/api/yo', cabeceras: { 'Content-Type': 'application/json' }, cuerpo: { apodo: 'X' } });
  assert.equal(sinCabecera.status, 403);

  const r = await peticion(puerto, { metodo: 'PATCH', ruta: '/api/yo', cabeceras: API, cuerpo: { apodo: '  Jefe   de cordada ' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.persona.apodo, 'Jefe de cordada');
  const datos = await peticion(puerto, { ruta: '/api/datos', cabeceras: API });
  assert.equal(datos.json.personas.find((p) => p.login === datos.json.yo.login).apodo, 'Jefe de cordada');

  const vuelta = await peticion(puerto, { metodo: 'PATCH', ruta: '/api/yo', cabeceras: API, cuerpo: { apodo: '' } });
  assert.equal(vuelta.json.persona.apodo, 'NORA');
});
