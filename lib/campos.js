'use strict';

// Los campos del tablero del equipo. El setup los crea en GitHub y el modo demo los imita.
// "Status" es el campo de estado que GitHub trae de serie: se le cambian las opciones, no el nombre,
// para que sus automatismos (una issue cerrada pasa a Hecho) sigan funcionando.

const ESTADOS = [
  { nombre: 'Bandeja', color: 'YELLOW', descripcion: 'Peticiones que acaban de entrar y aún no tienen dueño ni plan', alias: [] },
  { nombre: 'Por hacer', color: 'GRAY', descripcion: 'Decidida y repartida; nadie ha empezado', alias: ['Todo'] },
  { nombre: 'En curso', color: 'BLUE', descripcion: 'Alguien está trabajando en ella', alias: ['In Progress', 'In progress'] },
  { nombre: 'En revisión', color: 'ORANGE', descripcion: 'Hecha, a falta de que otro la revise o el cliente la apruebe', alias: [] },
  { nombre: 'Hecho', color: 'GREEN', descripcion: 'Terminada y entregada', alias: ['Done'] },
];

const NOMBRES_ESTADO = ['Status', 'Estado'];
const NOMBRE_HECHO = ['hecho', 'done'];

const CAMPOS = [
  {
    clave: 'cliente', nombre: 'Cliente', tipo: 'SINGLE_SELECT',
    opciones: [
      // Tus clientes se añaden desde la propia app, en la vista Clientes.
      { nombre: 'Interno', color: 'PURPLE', descripcion: 'Trabajo del propio equipo' },
    ],
  },
  {
    clave: 'fase', nombre: 'Fase', tipo: 'SINGLE_SELECT',
    opciones: [
      { nombre: 'Descubrimiento', color: 'PURPLE', descripcion: 'Entender al cliente y su problema' },
      { nombre: 'Propuesta', color: 'PINK', descripcion: 'Qué le ofrecemos y por cuánto' },
      { nombre: 'Diseño', color: 'YELLOW', descripcion: '' },
      { nombre: 'Desarrollo', color: 'BLUE', descripcion: '' },
      { nombre: 'Pruebas', color: 'ORANGE', descripcion: '' },
      { nombre: 'Entrega', color: 'GREEN', descripcion: '' },
      { nombre: 'Mantenimiento', color: 'GRAY', descripcion: 'Ya entregado: soporte y mejoras' },
    ],
  },
  {
    clave: 'prioridad', nombre: 'Prioridad', tipo: 'SINGLE_SELECT',
    opciones: [
      { nombre: 'Urgente', color: 'RED', descripcion: 'Se deja lo demás' },
      { nombre: 'Alta', color: 'ORANGE', descripcion: '' },
      { nombre: 'Media', color: 'YELLOW', descripcion: '' },
      { nombre: 'Baja', color: 'GRAY', descripcion: '' },
    ],
  },
  {
    clave: 'tipo', nombre: 'Tipo', tipo: 'SINGLE_SELECT',
    opciones: [
      { nombre: 'Petición de cliente', color: 'PINK', descripcion: 'Algo que pide un cliente' },
      { nombre: 'Tarea', color: 'BLUE', descripcion: '' },
      { nombre: 'Error', color: 'RED', descripcion: 'Algo que no funciona' },
      { nombre: 'Idea', color: 'PURPLE', descripcion: '' },
    ],
  },
  { clave: 'fecha', nombre: 'Fecha límite', tipo: 'DATE' },
  {
    // Solo tiene sentido En curso: de quién depende el siguiente paso. Pendiente del cliente, la tarea cambia de color,
    // lleva la cuenta atrás de 72 h y, pasadas, Cordada deja un recordatorio en la issue mencionando a sus responsables.
    // Se puede seguir editando y moviendo: si se actúa antes de las 72 h, se cambia y ya está.
    clave: 'pendiente', nombre: 'Pendiente de', tipo: 'SINGLE_SELECT',
    opciones: [
      { nombre: 'Nosotros', color: 'BLUE', descripcion: 'Le toca a alguien del equipo' },
      { nombre: 'Cliente', color: 'PINK', descripcion: 'Esperando al cliente: cambia de color y avisa a las 72 h' },
    ],
  },
];

const EN_CURSO = 'En curso';
const PENDIENTE_CLIENTE = 'Cliente';
const PLAZO_CLIENTE_MS = 72 * 3600 * 1000;

const CLAVES = ['estado', ...CAMPOS.map((c) => c.clave)];
const PALETA = ['PURPLE', 'BLUE', 'GREEN', 'ORANGE', 'PINK', 'YELLOW', 'RED', 'GRAY'];

function mismoNombre(a, b) {
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

// Lista completa de opciones para updateProjectV2Field. GitHub sustituye la lista entera:
// una opción que no vaya en ella (o que vaya sin su id) se borra, y con ella el valor en cada tarea.
// Por eso se conservan TODAS las existentes con su id, y solo se añaden las que faltan.
function planificarOpciones(existentes, deseadas) {
  const usadas = new Set();
  const resultado = deseadas.map((d) => {
    const nombres = [d.nombre, ...(d.alias || [])];
    const e = existentes.find((x) => !usadas.has(x.id) && nombres.some((n) => mismoNombre(n, x.name)));
    const opcion = { name: d.nombre, color: d.color, description: d.descripcion || '' };
    if (!e) return opcion;
    usadas.add(e.id);
    return { id: e.id, ...opcion };
  });
  for (const e of existentes) {
    if (!usadas.has(e.id)) resultado.push({ id: e.id, name: e.name, color: e.color, description: e.description || '' });
  }
  return resultado;
}

function esHecho(nombreOpcion) {
  return NOMBRE_HECHO.some((n) => mismoNombre(n, nombreOpcion || ''));
}

function nombreOpcion(campos, clave, id) {
  const c = campos && campos[clave];
  const o = c && c.opciones && c.opciones.find((x) => x.id === id);
  return o ? o.nombre : null;
}

// Una tarea En curso pendiente del cliente: la que cambia de color, cuenta las 72 h y da el recordatorio.
function esperaCliente(tarea, campos) {
  return mismoNombre(nombreOpcion(campos, 'estado', tarea.estado) || '', EN_CURSO)
    && mismoNombre(nombreOpcion(campos, 'pendiente', tarea.pendiente) || '', PENDIENTE_CLIENTE);
}

// Al cambiar de estado, la tarea deja de estar pendiente de nadie: si sale de En curso, para que no quede una espera
// colgada; si vuelve a En curso (p. ej. tras cerrarse con «Closes #N», que no pasa por aquí), para que no reviva una
// espera vieja con su recordatorio. Devuelve los cambios completos (los mismos, o con pendiente: null añadido).
function completarCambios(actual, cambios, campos) {
  if (!('estado' in cambios) || 'pendiente' in cambios || !actual.pendiente) return cambios;
  if (cambios.estado === actual.estado) return cambios;
  return { ...cambios, pendiente: null };
}

// Devuelve el motivo si los cambios no se pueden aplicar, o null si sí. Lo usan el almacén de GitHub y el de la demo.
function motivoRechazo(actual, cambios, campos) {
  const aClienteSinIssue = 'pendiente' in cambios && actual.clase && actual.clase !== 'issue'
    && mismoNombre(nombreOpcion(campos, 'pendiente', cambios.pendiente) || '', PENDIENTE_CLIENTE);
  if (aClienteSinIssue) return 'Solo una issue puede quedar pendiente del cliente: el recordatorio se deja como comentario en ella.';
  const aCliente = 'pendiente' in cambios
    && mismoNombre(nombreOpcion(campos, 'pendiente', cambios.pendiente) || '', PENDIENTE_CLIENTE);
  const estadoFinal = 'estado' in cambios ? cambios.estado : actual.estado;
  if (aCliente && !mismoNombre(nombreOpcion(campos, 'estado', estadoFinal) || '', EN_CURSO)) {
    return 'Solo una tarea En curso puede quedar pendiente del cliente.';
  }
  return null;
}

module.exports = {
  ESTADOS, NOMBRES_ESTADO, CAMPOS, CLAVES, PALETA, EN_CURSO, PENDIENTE_CLIENTE, PLAZO_CLIENTE_MS,
  planificarOpciones, esHecho, mismoNombre, nombreOpcion, esperaCliente, completarCambios, motivoRechazo,
};
