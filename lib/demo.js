'use strict';

// Modo demo: el mismo contrato que AlmacenGitHub, en memoria. Nada sale de este ordenador
// y todo se pierde al cerrar. Sirve para enseñar la app y para los tests.

const { ESTADOS, CAMPOS, PALETA, esHecho, mismoNombre, motivoRechazo, completarCambios } = require('./campos');
const { vencidas, yaRecordado, textoRecordatorio } = require('./recordatorios');
const { ErrorHub, comprobarConfirmados, copiasAbiertas, textosDivision, elegirQueda } = require('./github');
const { limpiarApodo } = require('./apodos');
const { inicioSemana, claveSemana, claveMes } = require('./tokens');
const { validarArchivo, limpiarNombre, textoAdjunto } = require('./adjuntos');

const ORG = 'tu-equipo';
const CLIENTES = [{ nombre: 'Café Norte', color: 'BLUE' }, { nombre: 'Gimnasio Atlas', color: 'GREEN' }];
const LIMITE_DEMO = 50 * 1024 * 1024; // la demo guarda los adjuntos en memoria

function leerTodo(flujo, maximo) {
  return new Promise((resolve, reject) => {
    const trozos = [];
    let tam = 0;
    flujo.on('data', (t) => {
      tam += t.length;
      if (tam > maximo) {
        reject(new ErrorHub('El archivo es más grande de lo que dice.', 400));
        flujo.destroy();
        return;
      }
      trozos.push(t);
    });
    flujo.on('end', () => resolve(Buffer.concat(trozos)));
    flujo.on('error', reject);
  });
}

function hoyMas(dias) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

function haceDias(dias) {
  return new Date(Date.now() - dias * 86400000).toISOString();
}

class AlmacenDemo {
  constructor({ config } = {}) {
    this.modo = 'demo';
    this.cfg = config || { org: ORG, repoGeneral: 'cordada', equipo: {} };
    this.siguiente = 1;
    this.campos = this.crearCampos();
    this.personas = [
      // Tokens de ejemplo, inventados para la demo.
      { login: 'nora', apodo: 'NORA', color: 'flare', nombre: 'Nora Vidal', tokens: { total: 184300000, cache: 171000000 } },
      { login: 'bruno', apodo: 'BRUNO', color: 'arc', nombre: 'Bruno Reyes', tokens: { total: 307800000, cache: 298900000 } },
      { login: 'irene', apodo: 'IRENE', color: 'aqua', nombre: 'Irene Soto', tokens: { total: 42600000, cache: 38100000 } },
      { login: 'hugo', apodo: 'HUGO', color: 'sun', nombre: 'Hugo Marín', tokens: null },
    ].map((p) => ({ id: `U_${p.login}`, avatar: null, ...p }));
    this.repos = [
      { nombre: 'cordada', descripcion: 'Tareas y peticiones del equipo', dias: 0, issues: 6, prs: 0, commit: 'feat: tablero por personas y estados' },
      { nombre: 'tienda-online', descripcion: 'La tienda en línea de Café Norte', dias: 1, issues: 2, prs: 1, commit: 'feat: pago con tarjeta' },
      { nombre: 'web', descripcion: 'La web del estudio', dias: 3, issues: 1, prs: 0, commit: 'fix: el menú en el móvil' },
    ].map((r) => ({
      id: `R_${r.nombre}`, nombre: r.nombre, completo: `${ORG}/${r.nombre}`, descripcion: r.descripcion,
      url: `https://github.com/${ORG}/${r.nombre}`, privado: true, ultimoPush: haceDias(r.dias),
      issuesAbiertas: r.issues, prsAbiertos: r.prs,
      ultimoCommit: { mensaje: r.commit, fecha: haceDias(r.dias), autor: r.dias === 1 ? 'bruno' : 'nora' },
    }));
    this.numeros = {};
    this.tareas = [];
    this.notas = {};
    this.archivos = {}; // id de tarea -> sus adjuntos, con los bytes
    this.sembrar();
  }

  crearCampos() {
    const campos = { estado: { id: 'F_estado', nombre: 'Status', opciones: ESTADOS.map((o) => this.op(o)) } };
    for (const def of CAMPOS) {
      campos[def.clave] = def.opciones
        ? { id: `F_${def.clave}`, nombre: def.nombre, opciones: def.opciones.map((o) => this.op(o)) }
        : { id: `F_${def.clave}`, nombre: def.nombre };
    }
    campos.cliente.opciones.push(...CLIENTES.map((o) => this.op(o)));
    return campos;
  }

  op(o) {
    return { id: `O_${this.siguiente++}`, nombre: o.nombre, color: o.color, descripcion: o.descripcion || '' };
  }

  idOpcion(clave, nombre) {
    const o = this.campos[clave].opciones.find((x) => mismoNombre(x.nombre, nombre));
    if (!o) throw new Error(`demo: no hay opción ${nombre} en ${clave}`);
    return o.id;
  }

  sembrar() {
    // Ejemplos para ver la app con algo dentro. Equipo, clientes y tareas son inventados.
    const ej = [
      ['Preparar la reunión con el cliente del martes', 'En curso', ['nora', 'bruno'], 'Café Norte', 'Descubrimiento', 'Alta', 'Tarea', 6, 'tienda-online'],
      ['Pedir al cliente las fotos de sus productos', 'Por hacer', ['nora'], 'Café Norte', 'Descubrimiento', 'Alta', 'Tarea', 4, 'tienda-online'],
      ['Revisar el carrito de la tienda', 'En revisión', ['bruno'], 'Café Norte', 'Desarrollo', 'Media', 'Tarea', 5, 'tienda-online'],
      ['Probar la web en un Android', 'Por hacer', ['nora'], 'Interno', 'Pruebas', 'Media', 'Tarea', 10, 'web'],
      ['Arreglar el certificado del dominio sin www', 'Bandeja', [], 'Interno', 'Entrega', 'Urgente', 'Error', 2, 'web'],
      ['Ejemplo de petición que entra sin dueño', 'Bandeja', [], 'Gimnasio Atlas', null, null, 'Petición de cliente', null, 'cordada'],
      ['Planificar el próximo trimestre', 'En curso', ['nora', 'bruno', 'irene', 'hugo'], 'Interno', null, 'Media', 'Tarea', 3, 'cordada'],
      ['Preparar el pitch para el próximo cliente', 'Por hacer', ['hugo'], 'Interno', 'Propuesta', 'Alta', 'Tarea', -1, 'cordada'],
      ['Ordenar los repos del estudio', 'Por hacer', ['irene'], 'Interno', null, 'Baja', 'Idea', null, 'cordada'],
      ['Escribir la guía de bienvenida para clientes', 'Hecho', ['nora'], 'Interno', 'Entrega', null, 'Tarea', null, 'cordada'],
      ['Primer boceto de la portada', 'Hecho', ['nora'], 'Café Norte', 'Descubrimiento', null, 'Tarea', null, 'tienda-online'],
    ];
    ej.forEach(([titulo, estado, asignados, cliente, fase, prioridad, tipo, dias, repo], i) => {
      const t = this.nuevaTarea({
        titulo, cuerpo: '', repo, asignados,
        estado: this.idOpcion('estado', estado),
        cliente: cliente && this.idOpcion('cliente', cliente),
        fase: fase && this.idOpcion('fase', fase),
        prioridad: prioridad && this.idOpcion('prioridad', prioridad),
        tipo: tipo && this.idOpcion('tipo', tipo),
        fecha: dias === null ? null : hoyMas(dias),
      }, 'nora');
      t.creada = haceDias(12 - i);
      t.actualizada = haceDias(Math.max(0, 6 - i));
    });
    const primera = this.tareas[0];
    this.notas[primera.id] = [
      { id: 'C_1', cuerpo: 'Me llevo el guion impreso. ¿Tú traes la demo en el portátil?', fecha: haceDias(1), autor: 'nora', avatar: null },
      { id: 'C_2', cuerpo: 'Sí, la llevo montada en local.', fecha: haceDias(0.5), autor: 'bruno', avatar: null },
    ];
    primera.comentarios = 2;
    primera.ultimoComentario = { autor: 'bruno', fecha: haceDias(0.5), texto: 'Sí, la llevo montada en local.' };
    // Dos esperas del cliente: una con el plazo de 72 h ya cumplido (sale su recordatorio) y otra en cuenta atrás.
    const porTitulo = (inicio) => this.tareas.find((t) => t.titulo.startsWith(inicio));
    const cliente = this.idOpcion('pendiente', 'Cliente');
    Object.assign(porTitulo('Preparar la reunión'), { pendiente: cliente, pendienteDesde: haceDias(80 / 24) });
    Object.assign(porTitulo('Planificar el próximo'), { pendiente: this.idOpcion('pendiente', 'Nosotros'), pendienteDesde: haceDias(1) });
    Object.assign(porTitulo('Pedir al cliente las fotos'), {
      estado: this.idOpcion('estado', 'En curso'), pendiente: cliente, pendienteDesde: haceDias(20 / 24),
    });
  }

  // Lo mismo que hace la Cordada de cada uno con GitHub (lib/github.js, recordar), aquí en memoria.
  recordar(ahora = Date.now()) {
    for (const { tarea, n, desde } of vencidas(this.tareas, this.campos, ahora)) {
      const notas = this.notas[tarea.id] || [];
      if (yaRecordado(notas, desde, n)) continue;
      const c = { id: `C_${this.siguiente++}`, cuerpo: textoRecordatorio(tarea, n, desde), fecha: new Date(ahora).toISOString(), autor: 'bruno', avatar: null };
      this.notas[tarea.id] = [...notas, c];
      tarea.comentarios += 1;
      tarea.ultimoComentario = { autor: c.autor, fecha: c.fecha, texto: c.cuerpo.slice(0, 280) };
    }
  }

  nuevaTarea(e, autor) {
    const repo = this.repos.find((r) => r.nombre === e.repo || r.completo === e.repo);
    if (!repo) throw new ErrorHub(`No encuentro el repo ${e.repo} en ${ORG}.`, 400);
    this.numeros[repo.nombre] = (this.numeros[repo.nombre] || 0) + 1;
    const numero = this.numeros[repo.nombre];
    const ahora = new Date().toISOString();
    const hecho = this.esEstadoHecho(e.estado);
    const t = {
      id: `I_${this.siguiente++}`,
      contenidoId: `ISSUE_${this.siguiente++}`,
      clase: 'issue',
      numero,
      repo: repo.completo,
      url: `${repo.url}/issues/${numero}`,
      titulo: e.titulo,
      cuerpo: e.cuerpo || '',
      abierta: !hecho,
      asignados: e.asignados || [],
      autor,
      creada: ahora,
      actualizada: ahora,
      cerrada: hecho ? ahora : null,
      comentarios: 0,
      estado: e.estado || null,
      cliente: e.cliente || null,
      fase: e.fase || null,
      prioridad: e.prioridad || null,
      tipo: e.tipo || null,
      fecha: e.fecha || null,
      pendiente: e.pendiente || null,
      pendienteDesde: e.pendiente ? ahora : null,
      ultimoComentario: null,
    };
    this.tareas.push(t);
    return t;
  }

  esEstadoHecho(id) {
    const o = this.campos.estado.opciones.find((x) => x.id === id);
    return Boolean(o && esHecho(o.nombre));
  }

  validar(cambios) {
    for (const clave of ['estado', 'cliente', 'fase', 'prioridad', 'tipo', 'pendiente']) {
      const v = cambios[clave];
      if (v && !this.campos[clave].opciones.some((o) => o.id === v)) {
        throw new ErrorHub(`Esa opción de ${this.campos[clave].nombre} ya no existe. Recarga la página.`, 400);
      }
    }
    if (cambios.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(cambios.fecha)) throw new ErrorHub('La fecha límite tiene que ser AAAA-MM-DD.', 400);
    for (const login of cambios.asignados || []) {
      if (!this.personas.some((p) => p.login === login)) throw new ErrorHub(`${login} no está en la organización: no se le puede asignar.`, 400);
    }
  }

  async datos() {
    this.recordar();
    return {
      modo: 'demo',
      org: ORG,
      orgId: 'O_demo',
      conTokens: true,
      repoGeneral: 'cordada',
      yo: { login: 'nora', nombre: 'Nora Vidal', avatar: null },
      personas: this.personas,
      repos: this.repos,
      proyecto: { titulo: 'Cordada (demo)', url: null },
      campos: this.campos,
      tareas: this.tareas.map((t) => ({ ...t, asignados: [...t.asignados], adjuntos: (this.archivos[t.id] || []).length })),
      historialTokens: this.historialTokens(),
      generado: new Date().toISOString(),
    };
  }

  // Histórico de tokens de ejemplo, inventado para la demo: 14 semanas y sus meses; la semana en curso es la de la cabecera.
  historialTokens() {
    const base = { nora: 150e6, bruno: 260e6, irene: 40e6 };
    const forma = [0.55, 0.7, 0.62, 0.9, 1.1, 0.85, 1.25, 1, 1.4, 1.15, 0.95, 1.3, 1.2, 0.6];
    const r = {};
    for (const [login, b] of Object.entries(base)) {
      const s = {};
      const m = {};
      forma.forEach((f, i) => {
        const lunes = inicioSemana(new Date(Date.now() - (forma.length - 1 - i) * 7 * 86400000));
        const yo = this.personas.find((p) => p.login === login);
        const t = i === forma.length - 1 && yo && yo.tokens ? yo.tokens.total // la semana en curso, la de su cabecera
          : Math.round(b * f * (login === 'irene' && i < 5 ? 0.2 : 1));
        s[claveSemana(lunes)] = [t, Math.round(t * 0.93)];
        // El mes se reparte entre los 7 días de la semana, por si la semana cae entre dos meses.
        for (let dia = 0; dia < 7; dia++) {
          const fecha = new Date(lunes.getTime() + dia * 86400000);
          if (fecha > new Date()) break;
          const v = m[claveMes(fecha)] || (m[claveMes(fecha)] = [0, 0]);
          v[0] += Math.round(t / 7);
          v[1] += Math.round((t * 0.93) / 7);
        }
      });
      r[login] = { s, m };
    }
    return r;
  }

  async crear(e) {
    const titulo = String(e.titulo || '').trim();
    if (!titulo) throw new ErrorHub('La tarea necesita un título.', 400);
    const entrada = { ...e, titulo, repo: e.repo || 'cordada', estado: e.estado || this.campos.estado.opciones[0].id };
    this.validar(entrada);
    const motivo = motivoRechazo({}, entrada, this.campos);
    if (motivo) throw new ErrorHub(motivo, 400);
    return { ...this.nuevaTarea(entrada, 'nora') };
  }

  buscar(id) {
    const t = this.tareas.find((x) => x.id === id);
    if (!t) throw new ErrorHub('Esa tarea ya no está en el tablero.', 404, 'sin-tarea');
    return t;
  }

  async actualizar(id, cambiosPedidos) {
    const t = this.buscar(id);
    const cambios = completarCambios(t, cambiosPedidos, this.campos);
    this.validar(cambios);
    const motivo = motivoRechazo(t, cambios, this.campos);
    if (motivo) throw new ErrorHub(motivo, 400);
    if ('titulo' in cambios) {
      const titulo = String(cambios.titulo || '').trim();
      if (!titulo) throw new ErrorHub('La tarea necesita un título.', 400);
      t.titulo = titulo;
    }
    if ('cuerpo' in cambios) t.cuerpo = String(cambios.cuerpo || '');
    if ('asignados' in cambios) t.asignados = [...(cambios.asignados || [])];
    for (const clave of ['estado', 'cliente', 'fase', 'prioridad', 'tipo', 'fecha']) {
      if (clave in cambios) t[clave] = cambios[clave] || null;
    }
    if ('pendiente' in cambios) {
      t.pendiente = cambios.pendiente || null;
      t.pendienteDesde = t.pendiente ? new Date().toISOString() : null; // como GitHub: la hora del último cambio del campo
    }
    if ('estado' in cambios) {
      const hecho = this.esEstadoHecho(t.estado);
      t.abierta = !hecho;
      t.cerrada = hecho ? new Date().toISOString() : null;
    }
    t.actualizada = new Date().toISOString();
    return { ...t, asignados: [...t.asignados] };
  }

  // Lo mismo que lib/github.js, dividir: una tarea por responsable, cada una con su estado. Aquí «yo» es nora.
  async dividir(id, { asignados: confirmados } = {}) {
    const actual = { ...this.buscar(id) };
    if (actual.clase !== 'issue') throw new ErrorHub('Solo se puede dividir una issue.', 400);
    if (actual.asignados.length < 2) throw new ErrorHub('Para dividirla por persona tiene que tener al menos dos responsables.', 400);
    const apodo = (l) => (this.personas.find((p) => p.login === l) || { apodo: l }).apodo;
    comprobarConfirmados(confirmados, actual.asignados, apodo);
    const copias = copiasAbiertas(actual, this.tareas); // quien ya tiene su copia abierta no recibe otra
    const queda = elegirQueda(actual.asignados, 'nora', copias);
    const otros = actual.asignados.filter((l) => l !== queda);
    const campos = {};
    for (const clave of ['estado', 'cliente', 'fase', 'prioridad', 'tipo', 'fecha', 'pendiente']) if (actual[clave]) campos[clave] = actual[clave];
    const nuevas = [];
    for (const login of otros.filter((l) => !copias.has(l))) {
      nuevas.push(await this.crear({
        titulo: actual.titulo, cuerpo: textosDivision(actual, copias, [], apodo).copia,
        repo: actual.repo, asignados: [login], ...campos,
      }));
    }
    const original = await this.actualizar(id, { asignados: [queda], cuerpo: textosDivision(actual, copias, nuevas, apodo).original });
    return [original, ...nuevas];
  }

  async comentarios(id) {
    this.buscar(id);
    return this.notas[id] || [];
  }

  async comentar(id, cuerpo) {
    const t = this.buscar(id);
    const texto = String(cuerpo || '').trim();
    if (!texto) throw new ErrorHub('El comentario está vacío.', 400);
    const c = { id: `C_${this.siguiente++}`, cuerpo: texto, fecha: new Date().toISOString(), autor: 'nora', avatar: null };
    (this.notas[id] = this.notas[id] || []).push(c);
    t.comentarios += 1;
    t.ultimoComentario = { autor: c.autor, fecha: c.fecha, texto: c.cuerpo.slice(0, 280) };
    return c;
  }

  // Adjuntos en memoria, con el mismo contrato que lib/github.js.
  conAdjuntos(id) {
    const t = this.buscar(id);
    if (t.clase === 'borrador') throw new ErrorHub('Los borradores no admiten adjuntos: conviértelo en issue en GitHub.', 400);
    return t;
  }

  buscarAdjunto(id, adjunto) {
    this.conAdjuntos(id);
    const a = (this.archivos[id] || []).find((x) => x.id === String(adjunto));
    if (!a) throw new ErrorHub('Ese adjunto ya no está en esta tarea.', 404, 'sin-adjunto');
    return a;
  }

  async adjuntos(id) {
    this.conAdjuntos(id);
    return (this.archivos[id] || []).map(({ datos, ...a }) => a);
  }

  async adjuntar(id, { nombre, tipo, tamano, cuerpo }) {
    this.conAdjuntos(id);
    validarArchivo(nombre, tamano);
    if (tamano > LIMITE_DEMO) throw new ErrorHub('En la demo, como mucho 50 MB por archivo.', 413);
    const datos = Buffer.isBuffer(cuerpo) ? cuerpo : await leerTodo(cuerpo, tamano);
    if (datos.length !== tamano) throw new ErrorHub('El archivo ha llegado incompleto.', 400);
    const adjunto = {
      id: String(this.siguiente++), nombre: limpiarNombre(nombre), tamano, tipo: tipo || 'application/octet-stream',
      subidoPor: 'nora', fecha: new Date().toISOString(),
    };
    (this.archivos[id] = this.archivos[id] || []).push({ ...adjunto, datos });
    const comentario = await this.comentar(id, textoAdjunto(adjunto));
    return { adjunto, comentario };
  }

  async descargarAdjunto(id, adjunto) {
    const { datos, ...a } = this.buscarAdjunto(id, adjunto);
    return { ...a, tamano: datos.length, cuerpo: datos };
  }

  async quitarAdjunto(id, adjunto) {
    const a = this.buscarAdjunto(id, adjunto);
    this.archivos[id] = this.archivos[id].filter((x) => x !== a);
    const { datos, ...resto } = a;
    return resto;
  }

  async cambiarApodo(apodo) {
    const p = this.personas.find((x) => x.login === 'nora');
    p.apodoDeSiempre = p.apodoDeSiempre || p.apodo;
    p.apodo = limpiarApodo(apodo) || p.apodoDeSiempre;
    return { login: p.login, apodo: p.apodo, apodoDeSiempre: p.apodoDeSiempre };
  }

  async anadirCliente(nombre) {
    const limpio = String(nombre || '').trim().replace(/\s+/g, ' ');
    if (!limpio) throw new ErrorHub('El cliente necesita un nombre.', 400);
    const lista = this.campos.cliente.opciones;
    if (lista.some((o) => mismoNombre(o.nombre, limpio))) throw new ErrorHub(`${limpio} ya está en la lista de clientes.`, 409);
    const o = this.op({ nombre: limpio, color: PALETA[lista.length % PALETA.length] });
    lista.push(o);
    return o;
  }
}

module.exports = { AlmacenDemo };
