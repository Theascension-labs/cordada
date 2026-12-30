'use strict';

// Los nombres que cada uno se pone desde el panel de perfil. Se guardan en el README del tablero de GitHub, en una
// línea oculta (un comentario HTML), para que todo el equipo los vea sin servidor propio:
//   <!-- cordada:apodos {"usuario-de-github":"NOMBRE"} -->
// Mandan sobre los apodos de hub.config.json. Si alguien borra la línea, cada uno vuelve a su apodo de siempre.

// Cada dato compartido es una línea oculta con su nombre: <!-- cordada:<nombre> {json} -->. Hoy, apodos y tokens.
const marca = (nombre) => new RegExp(`<!-- cordada:${nombre} (.*?) -->`, 's');
const LARGO_MAXIMO = 20;

class ApodosIlegibles extends Error {}

// Lee el JSON de una línea oculta. Sin línea, {}. Si está rota, lanza ApodosIlegibles: quien escribe no debe pisarla.
function leerBloque(readme, nombre) {
  const m = String(readme || '').match(marca(nombre));
  if (!m) return {};
  try {
    const datos = JSON.parse(m[1]);
    return datos && typeof datos === 'object' && !Array.isArray(datos) ? datos : {};
  } catch {
    throw new ApodosIlegibles(`La línea «${nombre}» del README del tablero está rota.`);
  }
}

function escribirBloque(readme, nombre, datos) {
  const texto = String(readme || '');
  // JSON sin < ni >: así nada de dentro puede cerrar el comentario HTML.
  const json = JSON.stringify(datos).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  const linea = `<!-- cordada:${nombre} ${json} -->`;
  if (marca(nombre).test(texto)) return texto.replace(marca(nombre), () => linea);
  return texto.trim() ? `${texto.replace(/\s+$/, '')}\n\n${linea}\n` : `${linea}\n`;
}

function leerApodos(readme) {
  const datos = leerBloque(readme, 'apodos');
  const limpios = {};
  for (const [login, apodo] of Object.entries(datos || {})) {
    if (typeof apodo !== 'string') continue;
    const a = limpiarApodo(apodo);
    if (a) limpios[login] = a;
  }
  return limpios;
}

function leerApodosSinFallar(readme) {
  try {
    return leerApodos(readme);
  } catch {
    return {};
  }
}

function escribirApodos(readme, apodos) {
  return escribirBloque(readme, 'apodos', apodos);
}

// Sin saltos de línea, caracteres de control ni < > (así el comentario HTML no se puede cerrar desde dentro).
function limpiarApodo(apodo) {
  const limpio = String(apodo || '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(limpio).slice(0, LARGO_MAXIMO).join('');
}

module.exports = { leerBloque, escribirBloque, leerApodos, leerApodosSinFallar, escribirApodos, limpiarApodo, ApodosIlegibles, LARGO_MAXIMO };
