'use strict';

const { execFileSync } = require('node:child_process');

// La sesión de GitHub de quien arranca la app: la de GitHub CLI (gh), o GH_TOKEN si alguien prefiere un token propio.
// El token se queda en este proceso: no se escribe en disco, no se registra y no llega al navegador.
function obtenerToken() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  try {
    const salida = execFileSync('gh', ['auth', 'token'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      timeout: 5000, // se llama en cada sincronización: si gh se cuelga, mejor «sin sesión» que el servidor congelado
    });
    return salida.trim() || null;
  } catch {
    return null;
  }
}

module.exports = { obtenerToken };
