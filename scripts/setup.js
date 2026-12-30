#!/usr/bin/env node
'use strict';

// Crea (o pone al día) el tablero del equipo en GitHub. Se ejecuta una vez, con una cuenta owner de la organización:
//   npm run setup
//   node scripts/setup.js --repo-publico    si el repo de las tareas es público a propósito
// Se puede repetir sin miedo: no borra opciones ni valores; solo añade lo que falte.
// La organización y el repo los saca del remoto de git (`origin`) si hub.config.json aún no los tiene, y los apunta ahí
// con el número del tablero: hay que commitear ese archivo para que el resto lo reciba.

const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { cargarConfig, guardarConfig, RUTA } = require('../lib/config');
const { obtenerToken } = require('../lib/token');
const { gql, M } = require('../lib/github');
const { ESTADOS, NOMBRES_ESTADO, CAMPOS, planificarOpciones, mismoNombre } = require('../lib/campos');

const TITULO = 'Cordada';

const Q_ORG = `query Org($org: String!, $repo: String!) {
  organization(login: $org) { id login viewerIsAMember repository(name: $repo) { id nameWithOwner isPrivate } }
}`;
const Q_PROYECTO = `query Proyecto($org: String!, $num: Int!) {
  organization(login: $org) {
    projectV2(number: $num) {
      id number url title
      repositories(first: 20) { nodes { id } }
      fields(first: 30) {
        nodes {
          ... on ProjectV2FieldCommon { id name dataType }
          ... on ProjectV2SingleSelectField { options { id name color description } }
        }
      }
    }
  }
}`;

function iguales(actuales, plan) {
  if (actuales.length !== plan.length) return false;
  return plan.every((p, i) => p.id === actuales[i].id && p.name === actuales[i].name
    && p.color === actuales[i].color && p.description === (actuales[i].description || ''));
}

// https://github.com/org/repo.git o git@github.com:org/repo.git -> { org, repo }; null si no es de GitHub.
function leerRemoto(url) {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(String(url || '').trim());
  return m ? { org: m[1], repo: m[2] } : null;
}

function remoto() {
  try {
    return leerRemoto(execFileSync('git', ['remote', 'get-url', 'origin'], {
      cwd: path.join(__dirname, '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    }));
  } catch {
    return null;
  }
}

// Los tests le pasan otro hub.config.json, otro remoto y otro token.
async function main({ ruta = RUTA, token = obtenerToken(), origen = remoto, repoPublico = false } = {}) {
  const cfg = cargarConfig(ruta);
  const nuevo = !cfg.org;
  if (nuevo) {
    const r = origen();
    if (!r) throw new Error('No sé cuál es tu organización: escribe "org" y "repoGeneral" en hub.config.json y repite.');
    cfg.org = r.org;
    cfg.repoGeneral = r.repo;
  }
  if (!token) throw new Error('No hay sesión de GitHub. Instala GitHub CLI si no lo tienes (https://cli.github.com) y ejecuta: gh auth login');
  const q = (query, variables, opciones) => gql(token, query, variables, opciones);

  const { organization: org } = await q(Q_ORG, { org: cfg.org, repo: cfg.repoGeneral }, { permitirNoEncontrado: true });
  if (!org) {
    throw new Error(`${cfg.org} no es una organización de GitHub que tu cuenta pueda ver. Cordada necesita una organización, no una cuenta personal (crearla es gratis: https://github.com/organizations/plan).`);
  }
  if (!org.viewerIsAMember) {
    throw new Error(`Tu cuenta no está en la organización ${org.login}. Haz tu propia copia del repo en la tuya (mira el README) y repítelo desde ella.`);
  }
  if (org.repository && !org.repository.isPrivate && !repoPublico) {
    throw new Error(`${org.repository.nameWithOwner} es público: cualquiera podría leer las tareas que se guarden ahí. Usa una copia privada (mira el README). Si lo quieres público a propósito: node scripts/setup.js --repo-publico`);
  }
  if (nuevo) guardarConfig({ org: org.login, repoGeneral: cfg.repoGeneral }, ruta);

  let numero = cfg.proyecto;
  if (!numero) {
    const r = await q(M.crearProyecto, { owner: org.id, titulo: TITULO }).catch((e) => {
      // Sin una respuesta clara no se sabe si GitHub llegó a crearlo: repetirlo sin mirar podría dejar dos.
      if (!e.codigo || e.codigo === 'sin-conexion') {
        e.message += ` Antes de repetirlo, mira si ya hay un tablero «${TITULO}» en https://github.com/orgs/${org.login}/projects. Si está, escribe su número en "proyecto", en hub.config.json.`;
      }
      throw e;
    });
    numero = r.createProjectV2.projectV2.number;
    guardarConfig({ proyecto: numero }, ruta);
    console.log(`Tablero creado: ${r.createProjectV2.projectV2.url} (número ${numero}, apuntado en hub.config.json)`);
  }

  const { organization: o } = await q(Q_PROYECTO, { org: cfg.org, num: numero }, { permitirNoEncontrado: true });
  const p = o && o.projectV2;
  if (!p) throw new Error(`El tablero ${numero} no existe en ${cfg.org}. Pon "proyecto": null en hub.config.json para crear uno.`);
  const campos = p.fields.nodes.filter((n) => n && n.name);

  // Estado: las opciones de serie (Todo, In Progress, Done) se renombran conservando su id.
  const estado = campos.find((c) => NOMBRES_ESTADO.some((n) => mismoNombre(n, c.name)));
  if (!estado) throw new Error('El tablero no tiene campo Status.');
  const planEstado = planificarOpciones(estado.options, ESTADOS);
  if (iguales(estado.options, planEstado)) {
    console.log('Estado: ya estaba al día.');
  } else {
    await q(M.opciones, { campo: estado.id, opciones: planEstado });
    console.log(`Estado: ${planEstado.map((x) => x.name).join(', ')}`);
  }

  for (const def of CAMPOS) {
    const actual = campos.find((c) => mismoNombre(c.name, def.nombre));
    if (!actual) {
      const opciones = def.opciones
        ? def.opciones.map((x) => ({ name: x.nombre, color: x.color, description: x.descripcion || '' }))
        : undefined;
      await q(M.crearCampo, { proyecto: p.id, nombre: def.nombre, tipo: def.tipo, opciones });
      console.log(`${def.nombre}: creado.`);
      continue;
    }
    if (!def.opciones) {
      console.log(`${def.nombre}: ya existía.`);
      continue;
    }
    // Solo añade las opciones que falten; las que el equipo haya cambiado o añadido se quedan como están.
    const faltan = def.opciones.filter((d) => !actual.options.some((x) => mismoNombre(x.name, d.nombre)));
    if (!faltan.length) {
      console.log(`${def.nombre}: ya estaba al día.`);
      continue;
    }
    const plan = [...planificarOpciones(actual.options, []),
      ...faltan.map((x) => ({ name: x.nombre, color: x.color, description: x.descripcion || '' }))];
    await q(M.opciones, { campo: actual.id, opciones: plan });
    console.log(`${def.nombre}: añadidas ${faltan.map((x) => x.nombre).join(', ')}.`);
  }

  if (org.repository) {
    const enlazado = p.repositories.nodes.some((r) => r.id === org.repository.id);
    if (!enlazado) {
      await q(M.enlazar, { proyecto: p.id, repo: org.repository.id });
      console.log(`Tablero enlazado a ${org.repository.nameWithOwner}.`);
    }
  } else {
    console.log(`Aviso: el repo ${cfg.org}/${cfg.repoGeneral} no existe todavía; las tareas sin repo propio irán ahí.`);
  }
  console.log(`Listo: ${p.url}`);
  console.log('Ahora commitea hub.config.json y súbelo, y arranca con: npm start');
}

if (require.main === module) main({ repoPublico: process.argv.includes('--repo-publico') }).catch((e) => {
  console.error(e.codigo === 'sin-permiso-proyectos'
    ? 'Tu sesión de GitHub no tiene permiso para tableros. Ejecuta: gh auth refresh -s project'
    : e.message);
  process.exitCode = 1; // sin process.exit: en Windows, cortar con la conexión a GitHub aún cerrándose hace fallar a Node
});

module.exports = { main, leerRemoto };
