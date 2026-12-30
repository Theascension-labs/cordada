'use strict';

// La sesión de GitHub de quien tiene la app abierta, leída de nuevo en cada sincronización: si inicia sesión
// (`gh auth login`) o da el permiso de tableros (`gh auth refresh -s project`) con la app abierta, basta con recargar la
// página. Si el token cambia, se crea un almacén nuevo con él; el token sigue sin salir de este proceso.

const { obtenerToken } = require('./token');
const { AlmacenGitHub, ErrorHub } = require('./github');
const { ContadorTokens, idEquipo, juntarEquipos } = require('./tokens');

// Los tokens se cuentan como mucho cada 5 minutos, y se publican solo si la cifra ha cambiado.
const CADA_CUANTO_TOKENS = 5 * 60 * 1000;

// El contador, o null si no toca: solo cuenta con "tokens": true en hub.config.json (ni "true" ni 1), y si quien arranca la
// app no lo ha apagado con CORDADA_SIN_TOKENS=1.
function contadorDe(config, env = process.env, crear = () => new ContadorTokens({ equipo: idEquipo() })) {
  return config.tokens === true && env.CORDADA_SIN_TOKENS !== '1' ? crear() : null;
}

class AlmacenConSesion {
  constructor({
    config, leerToken = obtenerToken, nuevo = (token) => new AlmacenGitHub({ token, config }),
    contador = contadorDe(config), ahora = () => Date.now(),
  }) {
    this.modo = 'github';
    this.contador = contador;
    this.ahora = ahora;
    this.cuenta = null;
    this.contando = null;
    this.contadaEn = null;
    this.publicada = null;
    this.leerToken = leerToken;
    this.nuevo = nuevo;
    this.token = null;
    this.almacen = null;
  }

  actual() {
    const token = this.leerToken();
    if (!token) {
      this.token = null;
      this.almacen = null;
      throw new ErrorHub('No hay sesión de GitHub en este ordenador.', 401, 'sin-sesion');
    }
    if (token !== this.token) {
      this.token = token;
      this.almacen = this.nuevo(token);
    }
    return this.almacen;
  }

  // La lectura periódica (cada 30 s y al recargar) comprueba la sesión; las escrituras usan la última comprobada.
  ultimo() {
    return this.almacen || this.actual();
  }

  datos() {
    const almacen = this.actual();
    return almacen.datos().then((d) => {
      this.tokensPropios(almacen, d);
      this.recordatorios(almacen, d);
      return d;
    });
  }

  // Recordatorio de las 72 h de las tareas pendientes del cliente: como mucho cada 5 minutos, en segundo plano (la carga
  // del tablero no lo espera) y nunca dos a la vez. Si falla, se intenta en la siguiente vuelta.
  recordatorios(almacen, d) {
    if (!almacen.recordar || this.recordando) return;
    const ahora = this.ahora();
    if (this.recordadoEn != null && ahora - this.recordadoEn < CADA_CUANTO_TOKENS) return;
    this.recordadoEn = ahora;
    this.recordando = true;
    almacen.recordar(d.tareas, ahora)
      .then((n) => { if (n) console.log(`[recordatorios] ${n} dejado(s) en GitHub`); })
      .catch((e) => console.error('[recordatorios] no se han dejado:', e.message))
      .finally(() => { this.recordando = false; });
  }

  // Tus tokens salen de tu ordenador (los de los demás, de lo que publican en el tablero). Se cuentan cada 5 minutos, en
  // segundo plano (la carga del tablero no lo espera: la primera vez se leen todos los registros, y pueden ser gigas), y
  // se publican si han cambiado. Contarlos no gasta tokens: solo se leen los registros de Claude Code de este ordenador
  // (y de los que no han cambiado, ni eso). Si algo falla, el tablero sigue igual: solo falta esta cifra.
  tokensPropios(almacen, d) {
    if (!this.contador || !d.yo) return;
    const ahora = this.ahora();
    if (!this.contando && (this.contadaEn === null || ahora - this.contadaEn >= CADA_CUANTO_TOKENS)) {
      this.contadaEn = ahora;
      this.contando = Promise.resolve()
        .then(() => this.contador.contar())
        .then((c) => {
          this.cuenta = c;
          const p = this.publicada;
          // Sin gasto esta semana también se publica: puede faltar en el tablero lo de la pasada en este ordenador.
          const cambiada = c && (c.total > 0 || Object.keys(c.semanas || {}).length > 0) && (!p || p.semana !== c.semana || p.total !== c.total);
          if (cambiada && almacen.publicarTokens) {
            return almacen.publicarTokens(c).then(() => { this.publicada = c; }, (e) => console.error('[tokens] no se han publicado:', e.message));
          }
          return null;
        }, (e) => {
          console.error('[tokens]', e.message);
          this.cuenta = null;
        })
        .finally(() => { this.contando = null; });
    }
    const c = this.cuenta;
    if (!c) return;
    const yo = (d.personas || []).find((p) => p.login === d.yo.login);
    // Al momento, con lo que acabas de contar aquí y lo que han publicado tus otros ordenadores.
    const todosAntes = d.historialTokens || {};
    const junto = juntarEquipos(todosAntes[d.yo.login], d.tokensEquipos, c);
    if (yo && junto.semana.total > 0) yo.tokens = junto.semana;
    if (c.semanas || c.meses) {
      const todos = d.historialTokens || (d.historialTokens = {});
      todos[d.yo.login] = junto.historial;
    }
  }

  crear(e) { return this.ultimo().crear(e); }
  actualizar(id, cambios) { return this.ultimo().actualizar(id, cambios); }
  dividir(id, confirmacion) { return this.ultimo().dividir(id, confirmacion); }
  comentarios(id) { return this.ultimo().comentarios(id); }
  comentar(id, cuerpo) { return this.ultimo().comentar(id, cuerpo); }
  adjuntos(id) { return this.ultimo().adjuntos(id); }
  adjuntar(id, archivo) { return this.ultimo().adjuntar(id, archivo); }
  descargarAdjunto(id, adjunto) { return this.ultimo().descargarAdjunto(id, adjunto); }
  quitarAdjunto(id, adjunto) { return this.ultimo().quitarAdjunto(id, adjunto); }
  anadirCliente(nombre) { return this.ultimo().anadirCliente(nombre); }
  cambiarApodo(apodo) { return this.ultimo().cambiarApodo(apodo); }
}

module.exports = { AlmacenConSesion, contadorDe };
