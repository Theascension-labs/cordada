'use strict';

// Recordatorios de las tareas pendientes del cliente. Cada 72 h que una tarea siga En curso y pendiente del cliente,
// Cordada deja un comentario en su issue mencionando a sus responsables: GitHub les avisa por correo y en el móvil, y en
// Cordada sale en las notificaciones. No hay servidor común: lo deja la Cordada de cualquiera que esté abierta, y una
// marca oculta en el comentario (desde cuándo espera y qué plazo es) evita que se repita.

const { PLAZO_CLIENTE_MS, esperaCliente } = require('./campos');

const MARCA = 'cordada:recordatorio';

function marca(desde, n) {
  return `<!-- ${MARCA} ${desde} ${n} -->`;
}

function esRecordatorio(texto) {
  return String(texto || '').includes(`<!-- ${MARCA} `);
}

// Tareas que han cumplido un plazo nuevo de 72 h pendientes del cliente: [{ tarea, n, desde }], n = plazos cumplidos.
function vencidas(tareas, campos, ahora = Date.now()) {
  const lista = [];
  for (const t of tareas) {
    if (t.clase !== 'issue' || !t.pendienteDesde || !esperaCliente(t, campos)) continue;
    const n = Math.floor((ahora - Date.parse(t.pendienteDesde)) / PLAZO_CLIENTE_MS);
    if (n >= 1) lista.push({ tarea: t, n, desde: t.pendienteDesde });
  }
  return lista;
}

function yaRecordado(comentarios, desde, n) {
  const m = marca(desde, n);
  return comentarios.some((c) => String(c.cuerpo || '').includes(m));
}

const FECHA = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
});

function textoRecordatorio(tarea, n, desde) {
  const quienes = tarea.asignados.length ? tarea.asignados.map((l) => `@${l}`).join(' ') : 'Equipo';
  return `⏰ **Recordatorio de Cordada:** esta tarea lleva ${3 * n} días pendiente del cliente (desde el ${FECHA.format(new Date(desde))}). `
    + `${quienes}: ¿le escribimos o la movemos?\n\n${marca(desde, n)}`;
}

module.exports = { vencidas, yaRecordado, textoRecordatorio, esRecordatorio, marca };
