# Cordada

**El tablero de tareas de tu equipo, encima de GitHub.** Sin cuota, sin servidor y sin base de datos: las tareas son
issues de tus repos, y Cordada es la cara visual que cada uno abre en su ordenador.

En montaña, una cordada es el grupo que sube atado a la misma cuerda.

![El tablero de Cordada con datos de ejemplo](docs/tablero.png)

## Pruébala en un minuto

Solo necesitas [Git](https://git-scm.com/) y [Node.js](https://nodejs.org/) 18 o más nuevo. No hace falta cuenta de GitHub ni instalar dependencias.

```sh
git clone https://github.com/Theascension-labs/cordada.git
cd cordada
npm run demo
```

Se abre en http://localhost:4390 con un equipo inventado. Toca lo que quieras: todo se pierde al cerrarla.

## Qué hace

- **Tablero por personas y estados.** Arrastra una tarjeta para cambiarla de estado o pasársela a otro.
- **Mis tareas**, por fecha límite, y **Clientes**, con lo que hay abierto de cada uno. Los añades desde
  la propia app.
- **«Pendiente del cliente».** La tarjeta cambia de color y cuenta 72 horas. Si nadie responde, Cordada deja un
  recordatorio en la tarea y menciona a sus responsables.
- **Dividir por persona.** Una tarea de dos que avanzan a ritmos distintos pasa a ser una para cada uno.
- **Adjuntos** de hasta 2 GB, guardados en tu propio GitHub.
- **Historial** de todo lo terminado, por persona y por mes, con descarga para Excel.
- **Tokens** (opcional): cuánto Claude Code gasta cada uno, por semanas y por meses.
- **Cuatro temas**, y vista horizontal o vertical. Cada uno elige la suya.

Un commit que diga `Closes #12` cierra la tarea 12 y la pasa a Hecho al llegar a `main`.

## Lo que no hace

- **No tiene app de móvil ni versión web.** Cada uno la abre en su ordenador. Desde el móvil, las tareas se ven en GitHub.
- **El recordatorio de las 72 horas no sale mientras nadie mire Cordada.** Sale en cuanto alguien del equipo la abre o
  vuelve a su pestaña.
- **No está pensada para organizaciones grandes.** Lee hasta 50 repos (los que han cambiado más recientemente), 50 personas y
  1.000 tareas del tablero, contando las terminadas. Lo que pase de ahí no sale, y Cordada no avisa.
- **Solo está en castellano**, y para usarla en equipo cada persona necesita su cuenta de GitHub.

## Móntala para tu equipo

Además de Git y Node.js, necesitas una **organización de GitHub**
([crearla es gratis](https://github.com/organizations/plan)) y [GitHub CLI](https://cli.github.com/). Con una cuenta
personal, sin organización, solo funciona la demo.

¿Primera vez con Git en ese ordenador? Dile antes quién eres, o el `git commit` de abajo no se guardará:

```sh
git config --global user.name "Tu nombre"
git config --global user.email "tu@correo.com"
```

**Quien la monta, una vez** (con una cuenta owner). Sal de la carpeta de la demo y cambia `TU-ORG` por el nombre de tu
organización:

```sh
gh auth login
gh auth refresh -s project
gh repo create TU-ORG/cordada-equipo --template Theascension-labs/cordada --private --clone
cd cordada-equipo
npm run setup
git add hub.config.json
git commit -m "Configura Cordada"
git push
npm start
```

El setup crea el tablero en tu organización y apunta cuál es en `hub.config.json`. Se puede repetir: no borra nada, y si
se cortó a medias, lo termina.

**Tu copia tiene que ser privada.** Las tareas que no son de un proyecto concreto se guardan como issues en ese repo: si
fuera público, las leería cualquiera, así que el setup no la monta en uno público. Las tareas de un proyecto van a su
propio repo, con la visibilidad que tenga.

Dos permisos que revisar, para que los demás puedan mover y asignar tareas:

- en el tablero, *Settings → Manage access*: rol **Write** para los miembros;
- en el repo de tu Cordada y en cada repo que lleve tareas, *Settings → Collaborators and teams*: rol **Write** para
  quien vaya a usarla. No hace falta dar escritura en los demás repos de la organización.

**Da ese permiso solo a gente de confianza.** Cordada se actualiza sola al arrancar, así que quien puede escribir en el
repo de tu Cordada puede meter código que se ejecutará en los ordenadores de todo el equipo.

**El resto del equipo**, desde dentro de la organización:

```sh
gh auth login
gh auth refresh -s project
gh repo clone TU-ORG/cordada-equipo
cd cordada-equipo
npm start
```

En Windows también vale el doble clic en `Hub.cmd`. En `escritorio/` hay un creador de acceso directo para Windows y otro
para Mac.

## Cómo funciona

Cada tarea es una issue, y un Project de tu organización guarda su estado, cliente, fase, prioridad, tipo y fecha. Cada
Cordada lee y escribe en GitHub con la cuenta de quien la abre, y se refresca cada 30 segundos mientras la miras. Si un día dejas de
usarla, tus tareas siguen en GitHub.

Al arrancar hace `git pull --ff-only` de **tu** copia, así que todo el equipo lleva la misma versión. Nunca mezcla ni pisa
cambios. Para que no lo haga: `node scripts/arrancar.js --abrir --sin-actualizar`.

## Privacidad

- No hay servidor nuestro ni telemetría. Cordada solo habla con GitHub.
- Usa la sesión de `gh` de tu ordenador. No la guarda en disco ni la manda al navegador.
- Solo escucha en `127.0.0.1` y rechaza las peticiones de otras webs abiertas en tu navegador.
- **Los tokens vienen apagados.** Con `"tokens": true` en `hub.config.json`, cada Cordada lee las cifras de uso de los
  registros de Claude Code de ese ordenador (nunca las conversaciones) y publica los totales en el tablero, donde los ve
  tu equipo. Quien no quiera publicar los suyos arranca con la variable `CORDADA_SIN_TOKENS=1`.

## Ajustes

En `hub.config.json`:

| Clave | Qué es |
| --- | --- |
| `org`, `repoGeneral`, `proyecto` | Tu organización, el repo de las tareas generales y el número del tablero. Los rellena el setup |
| `puerto` | Dónde se abre (4390) |
| `tokens` | Enciende la vista Tokens |
| `equipo` | Opcional: apodo y color por usuario de GitHub, `{ "usuario": { "apodo": "Nora", "color": "aqua" } }` |

Colores: `violeta`, `arc`, `aqua`, `tangerine`, `rosa`, `sun` y `flare`. Cada uno puede cambiar su nombre y su tema
pulsando su avatar.

## Para tocar el código

Node sin dependencias, y una interfaz sin framework. `npm test` pasa las pruebas sin red. Si usas Claude Code, las reglas
del repo están en [CLAUDE.md](CLAUDE.md).

## Licencia

[MIT](LICENSE): úsala, cámbiala y compártela. Las tipografías llevan su propia licencia (OFL), en `public/fonts/`.

Hecha por [ASCENSION](https://www.theascension-group.com/) para organizar nuestro propio trabajo. Estamos en Instagram:
[@the_ascensiongroup](https://www.instagram.com/the_ascensiongroup/).
