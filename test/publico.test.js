'use strict';

// La interfaz que se sirve es la que había al arrancar el servidor (lib/api.js, cargarPublico). Así la página
// nunca enseña un botón que el servidor en marcha no sabe atender.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { crearManejador } = require('../lib/api');
const { AlmacenDemo } = require('../lib/demo');

test('sirve la interfaz del arranque aunque el disco cambie después', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordada-publico-'));
  fs.mkdirSync(path.join(dir, 'fonts'));
  fs.writeFileSync(path.join(dir, 'index.html'), 'v1');
  fs.writeFileSync(path.join(dir, 'fonts', 'f.woff2'), 'fuente');
  const servidor = http.createServer();
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const puerto = servidor.address().port;
  servidor.on('request', crearManejador({ almacen: new AlmacenDemo(), puerto, publico: dir }));
  t.after(() => { servidor.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  fs.writeFileSync(path.join(dir, 'index.html'), 'v2');
  fs.writeFileSync(path.join(dir, 'nuevo.js'), 'llegó tarde');
  const base = `http://127.0.0.1:${puerto}`;

  const raiz = await fetch(`${base}/`);
  assert.equal(raiz.status, 200);
  assert.equal(await raiz.text(), 'v1', 'la página es la del arranque, no la del disco');
  assert.equal(await (await fetch(`${base}/fonts/f.woff2`)).text(), 'fuente', 'también las subcarpetas');
  assert.equal((await fetch(`${base}/nuevo.js`)).status, 404, 'un archivo nuevo espera a que se reinicie');
  // fetch deja %2f sin tocar, así que la ruta llega al servidor con su «..» y la frena la guarda, no el mapa.
  assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 403, 'nada fuera de la carpeta pública');
});

test('la interfaz real se sirve entera desde memoria', async (t) => {
  const servidor = http.createServer();
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const puerto = servidor.address().port;
  servidor.on('request', crearManejador({ almacen: new AlmacenDemo(), puerto }));
  t.after(() => servidor.close());
  const publico = path.join(__dirname, '..', 'public');
  for (const ruta of ['/', '/app.js', '/styles.css', '/icono.svg', '/fonts/space-grotesk-latin-700-normal.woff2']) {
    const r = await fetch(`http://127.0.0.1:${puerto}${ruta}`);
    assert.equal(r.status, 200, ruta);
    const esperado = fs.readFileSync(path.join(publico, ruta === '/' ? 'index.html' : ruta.slice(1)));
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(esperado), ruta);
  }
});
