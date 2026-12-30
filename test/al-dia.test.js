'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { crearManejador } = require('../lib/api');
const { AlmacenDemo } = require('../lib/demo');
const { revisar, ABRIR, ARRANCAR, AVISAR } = require('../scripts/al-dia');

const VIEJA = 'a'.repeat(40);
const NUEVA = 'b'.repeat(40);

async function escuchar(t, crear) {
  const servidor = http.createServer();
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const puerto = servidor.address().port;
  const apagar = () => { servidor.close(); servidor.closeAllConnections(); };
  servidor.on('request', crear({ puerto, apagar }));
  t.after(apagar);
  return { servidor, url: `http://127.0.0.1:${puerto}` };
}

const cordada = (extra = {}, almacen = new AlmacenDemo()) => ({ puerto, apagar }) => (
  crearManejador({ almacen, puerto, version: VIEJA, cerrar: apagar, ...extra }));

const mirar = (url, enDisco = NUEVA) => revisar({ url, ponerAlDia() {}, enDisco: () => enDisco });

test('si se ha quedado atrás, se cierra para arrancar la nueva', async (t) => {
  const { servidor, url } = await escuchar(t, cordada());
  assert.equal((await mirar(url)).salida, ARRANCAR);
  assert.equal(servidor.listening, false);
});

test('la versión se compara después de poner el repo al día', async (t) => {
  const { url } = await escuchar(t, cordada());
  let disco = VIEJA;
  const r = await revisar({ url, ponerAlDia() { disco = NUEVA; }, enDisco: () => disco });
  assert.equal(r.salida, ARRANCAR);
});

test('al día, en demo o sin saber la versión, no se cierra', async (t) => {
  for (const [extra, disco] of [[{}, VIEJA], [{ demo: true }, NUEVA], [{ version: null }, NUEVA], [{}, null]]) {
    const { servidor, url } = await escuchar(t, cordada(extra));
    assert.equal((await mirar(url, disco)).salida, ABRIR);
    assert.equal(servidor.listening, true);
  }
});

test('a medio guardar algo no se cierra, y al acabar sí', async (t) => {
  const almacen = new AlmacenDemo();
  let soltar;
  let empezada;
  const haEmpezado = new Promise((r) => { empezada = r; });
  almacen.crear = () => { empezada(); return new Promise((r) => { soltar = () => r({ id: 'x' }); }); };
  const { servidor, url } = await escuchar(t, cordada({}, almacen));
  const escritura = fetch(`${url}/api/tareas`, { method: 'POST', headers: { 'X-Hub': '1', 'Content-Type': 'application/json' }, body: '{}' });
  await haEmpezado;
  assert.equal((await mirar(url)).salida, AVISAR);
  assert.equal(servidor.listening, true);
  soltar();
  await (await escritura).text();
  assert.equal((await mirar(url)).salida, ARRANCAR);
});

test('una Cordada anterior a este cambio: se avisa; otro programa en el puerto: no se toca', async (t) => {
  const responder = (status, datos) => () => (req, res) => {
    assert.equal(req.url, '/api/version'); // nunca se le pide que se cierre
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(datos));
  };
  const antigua = await escuchar(t, responder(404, { error: 'Esa ruta no existe.' }));
  assert.equal((await mirar(antigua.url)).salida, AVISAR);
  const otro = await escuchar(t, responder(200, { hola: 1 }));
  assert.equal((await mirar(otro.url)).salida, ABRIR);
});

test('otra web no puede cerrarla: sin X-Hub se rechaza', async (t) => {
  const { servidor, url } = await escuchar(t, cordada());
  const r = await fetch(`${url}/api/cerrar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
  assert.equal(servidor.listening, true);
});
