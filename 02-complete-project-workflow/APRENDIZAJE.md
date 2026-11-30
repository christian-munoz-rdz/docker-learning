# Patrones de la pila de desarrollo

Esta lectura explica las decisiones del `docker-compose.yml` y de los Dockerfile. Los comandos para usarlos están en [INSTRUCCIONES.md](INSTRUCCIONES.md).

Hay dos clases de contenedor en este proyecto.

| | Contenedor de aplicación (`api`, `web`, `db`) | Contenedor utilitario (`nest-cli`, `ng-cli`) |
|---|---|---|
| Duración | Larga, hasta que lo paras | Un comando y termina |
| Proceso | El servidor o la base | Una CLI |
| Cómo se arranca | `docker compose up -d` | `docker compose run --rm` |
| Instrucción que fija el proceso | `CMD` | `ENTRYPOINT` |

## Utility containers: `ENTRYPOINT` y `CMD`

Las dos instrucciones responden a "qué proceso es el contenedor". Se diferencian en **qué ocurre cuando alguien añade argumentos** al `docker run` o al `docker compose run`.

La forma exec (la lista JSON) ejecuta el binario directamente, sin `/bin/sh -c`. La forma shell envuelve el texto en un shell: peor paso de señales y peor paso de argumentos. Por eso los Dockerfile de este proyecto usan la forma exec.

### `CMD` es el proceso por defecto y se reemplaza entero

`backend.dockerfile` termina así:

```dockerfile
CMD ["npm", "run", "start:dev"]
```

Sin argumentos extra, el contenedor ejecuta `npm run start:dev`. Si al crear el contenedor pasas otro comando, **ese comando sustituye al `CMD` completo**. No se le añade.

Con la imagen del API, estas dos líneas no se parecen:

```bash
docker compose up -d api
docker compose run --rm api npm install cookie-parser
```

La primera usa el `CMD` y arranca Nest en modo watch. La segunda no ejecuta `npm run start:dev npm install ...`. Ejecuta solo `npm install cookie-parser`.

Eso es lo que queremos en un servidor: el día a día tiene un comando por defecto, y de vez en cuando necesitas **otro programa** (`npm`, un test, un shell) en el mismo sistema de archivos.

### `ENTRYPOINT` es el ejecutable fijo; los argumentos se le añaden

`nest-cli.dockerfile` termina así:

```dockerfile
ENTRYPOINT ["npx", "nest"]
```

`docker compose run --rm nest-cli g resource notes` se convierte en:

```text
npx nest g resource notes
```

Los argumentos se **concatenan** al `ENTRYPOINT`. No lo borran. Por eso la CLI se siente como un binario instalado en el host: escribes la acción (`g resource notes`) y no repites `npx nest`.

Si esa imagen hubiera usado `CMD ["npx", "nest"]`, el mismo `docker compose run` habría ejecutado `g resource notes` como programa. `g` no existe y el contenedor fallaría. El ejercicio del contenedor de `npm` usa el mismo mecanismo: `ENTRYPOINT ["npm"]` hace que `install express` signifique `npm install express`.

`npx nest` no descarga un paquete llamado `nest`. El paquete de la CLI es `@nestjs/cli` y su binario se llama `nest`. `npx` lo encuentra en `node_modules/.bin/nest`, dentro del volumen que comparte con `api`. Lo mismo pasa con `npx ng` y `@angular/cli`. Por eso el volumen de dependencias tiene que existir antes de usar el CLI.

### Las dos instrucciones a la vez

Docker permite las dos. `ENTRYPOINT` es el ejecutable y `CMD` son sus argumentos por defecto. Esos argumentos por defecto sí se reemplazan; el ejecutable no.

Una imagen de CLI podría ser:

```dockerfile
ENTRYPOINT ["npx", "nest"]
CMD ["--help"]
```

Sin argumentos verías la ayuda. Con `g service notes`, el `--help` desaparece y queda `npx nest g service notes`. Para borrar también el `ENTRYPOINT` hace falta pedirlo: `docker compose run --rm --entrypoint npm nest-cli install`. No es el camino normal de este proyecto: para `npm` se usa el servicio `api` o `web`, que tienen `CMD`.

### Por qué los CLI no entran en `up`

`npx nest` sin argumentos muestra la ayuda y **sale**. Un `docker compose up` los marcaría como contenedores caídos. Están en el perfil `tools`: Compose solo los crea con `docker compose run` o si activas el perfil. `stdin_open: true` y `tty: true` equivalen a `-i` y `-t`. Sin ellos, `nest g resource` no puede hacerte las preguntas de REST, CRUD y DTO.

## Permisos y `USER node`

Un contenedor arranca como `root` (UID 0) si nadie dice lo contrario. El proceso puede escribir en un bind mount, y el archivo resultante **pertenece al UID del proceso**, visto desde el host.

En Linux eso se nota enseguida. Generas un componente como root y `backend/src/...` queda de root. Tu usuario no puede editarlo ni borrarlo sin `sudo`. El contenedor no "se lleva" el archivo al morir: el bind mount escribe en el disco del host.

La imagen oficial de Node incluye el usuario `node`, UID y GID 1000, ya creado. `USER node` cambia el UID del proceso antes de `npm ci`, del servidor y de la CLI. Los archivos que crean nacen con UID 1000.

Eso encaja solo si el usuario del host también es 1000, que es lo habitual en un Linux de un solo desarrollador. Si tu UID es otro (1001, 1002...), 1000 sigue siendo "otro usuario" y el problema vuelve. En ese caso el `run` lleva tu identidad:

```bash
docker compose run --rm --user "$(id -u):$(id -g)" -e npm_config_cache=/tmp/.npm nest-cli g service notes
```

`npm_config_cache` hace falta porque ese UID no tiene `/home/node` y npm intentaría crear su caché en un directorio personal que no existe.

Docker Desktop en Windows y macOS mete una máquina virtual en medio. El sistema de archivos compartido presenta los archivos como del usuario del escritorio, así que el síntoma no aparece. El `USER` sigue siendo necesario: el mismo Compose se usa en Linux, y un proceso de aplicación no debería ser root aunque el escritorio disimule el dueño.

Hay un segundo detalle dentro de la imagen. `WORKDIR /app` lo crea root. Si `npm ci` corre como `node` sin más, no puede escribir en `/app`. El Dockerfile hace `chown node:node /app` y `COPY --chown=node:node` antes de cambiar de usuario. El volumen de `node_modules` se rellena con ese contenido la primera vez que arranca `api` o `web`, y por tanto también es escribible por `node` cuando más tarde instalas un paquete.

No "arregles" un permiso volviendo a root. Ajustar el UID mantiene el hábito que luego quieres en producción.

## `:delegated` y el patrón híbrido

El Dockerfile y Compose describen dos formas de ver el mismo código, y las usamos a la vez.

### Qué hace el Dockerfile

El orden de las capas es deliberado:

1. Copiar solo `package.json` y `package-lock.json`.
2. `npm ci` como usuario `node`.
3. Copiar el resto del código.

Si cambias un archivo de `src/`, Docker reutiliza la capa de `npm ci`. Si cambias el lockfile, reinstala. La imagen resultante **ya contiene** dependencias y código. Sin ningún mount, `docker run -p 3000:3000 workflow-api` levantaría el API con lo que quedó horneado en la imagen. Ese es el gesto de un despliegue: el contenedor no necesita el disco del desarrollador.

`npm ci` (y no `npm install`) instala exactamente el lockfile y falla si no coincide con `package.json`. La imagen es repetible.

### Qué hace Compose encima

En desarrollo no quieres reconstruir la imagen cada vez que guardas un archivo. Compose monta el código del host **encima** de `/app`:

```yaml
volumes:
  - ./backend:/app:delegated
  - api_node_modules:/app/node_modules
```

El bind mount tapa lo que la imagen había copiado en `/app`, incluido el `node_modules` del `npm ci`. El segundo mount, un volumen nombrado, tapa solo `/app/node_modules` y conserva las dependencias de Linux.

Ese es el patrón híbrido:

| Ruta dentro del contenedor | De dónde sale | Para qué |
|---|---|---|
| `/app` (código, `package.json`, `dist`) | Bind mount del host | Guardar en el editor y ver el cambio sin reconstruir |
| `/app/node_modules` | Volumen nombrado, sembrado desde la imagen | Binarios de Linux, invisibles al `node_modules` de Windows si lo tienes |
| El resto de la imagen | Capas del Dockerfile | Node, usuario `node`, y un arranque posible sin mount |

La primera vez que el volumen está vacío, Docker lo inicializa con el `node_modules` de la imagen. Si un CLI crea ese volumen **antes** de que exista la imagen del API, queda vacío y ya no se vuelve a sembrar. Hay que borrarlo y dejar que `api` (o `web`) arranque primero. Está descrito en la guía práctica.

Consecuencia: editar `package.json` en el host no instala nada. El volumen sigue con los paquetes viejos hasta un `npm install` ejecutado **dentro** del contenedor. Reconstruir la imagen actualiza sus capas, no un volumen que ya tiene datos.

### Qué significa `:delegated`

Es un modo de consistencia de los bind mounts de **Docker Desktop para Mac** (el sistema de archivos `osxfs` y, en la práctica reciente, la pista que el motor todavía acepta). Hay tres:

| Sufijo | Quién manda | Cuándo se usaba |
|---|---|---|
| `consistent` | Host y contenedor ven lo mismo en todo momento | Por defecto histórico. El más lento en Mac |
| `cached` | El host. El contenedor puede ver un escritorio un instante atrasado | El host edita código y el contenedor sobre todo lee |
| `delegated` | El contenedor. El host puede ver un escritorio un instante atrasado | El contenedor escribe mucho (`dist`, cachés, `node_modules`) |

`:delegated` le dice a la VM de macOS que puede agrupar operaciones de disco tomando el contenedor como referencia, a cambio de que un archivo escrito dentro tarde un momento en verse en el Finder. En este proyecto el contenedor escribe la salida de compilación y las cachés de Angular mientras tú editas fuente en el host. El sufijo está en los bind mounts de código porque el enunciado del entorno de desarrollo lo pide, y porque en Mac el costo de un mount perfectamente síncrono se nota.

En **Linux** el bind mount es un mount del kernel. Docker acepta `:delegated` y lo ignora. En **Docker Desktop para Windows** también se acepta y no cambia el comportamiento: el rendimiento lo marca el intercambio de archivos de WSL2, no este sufijo.

`:delegated` no arregla los eventos de fichero. `inotify` a menudo no cruza la VM, así que Nest vigila por *polling* (`watchOptions` en `backend/tsconfig.json`) y Angular cada 2 segundos (`poll: 2000` en `angular.json`). Sin eso, guardar un archivo en el host no recompilaría.

### Cómo se prepara esa imagen para producción

El híbrido es de desarrollo. En producción se quita el mount y se usa lo que el Dockerfile ya ordenó:

- No hay bind mount de código ni volumen de `node_modules` de desarrollo.
- Un stage de build ejecuta `npm ci` y `npm run build`.
- Un stage final copia solo `dist/`, hace `npm ci --omit=dev` y arranca con `CMD ["node", "dist/main"]` (en el API) o con los estáticos de `ng build` servidos por un servidor de archivos.
- Sigue siendo `USER node`. El proceso de producción tampoco es root.
- `TYPEORM_SYNC` no se define. Aquí está en `"true"` para que la tabla `tasks` nazca sola mientras aprendes. `synchronize` altera el esquema a partir de las entidades y puede borrar columnas. En producción el esquema lo llevan migraciones, no el arranque de la app.
- La contraseña deja de ser el fallback `app`. En este Compose el fallback existe para que `docker compose up` funcione en local sin un `.env`. Está marcado como credencial de desarrollo y la base solo se publica en `127.0.0.1`.

La base de las imágenes de Node es `node:22-bookworm-slim` (glibc), no Alpine. Angular trae binarios nativos de rollup y esbuild compilados contra glibc; en Alpine (musl) esa instalación falla o exige otro binario. Postgres sí usa `postgres:17-alpine`: esa imagen oficial ya está construida para Alpine y no ejecuta el toolchain de Node.

## Redes: el navegador, NestJS y PostgreSQL

Compose crea dos redes bridge:

| Red | Quién está | Quién no está |
|---|---|---|
| `backend` | `db`, `api`, `nest-cli` | `web` |
| `frontend` | `api`, `web`, `ng-cli` | `db` |

Dentro de una red, el nombre del servicio es un DNS. `api` resuelve la IP del contenedor del API. `db` resuelve Postgres. Ese DNS **no sale** de Docker. Tu portátil no conoce el hostname `db`.

Hay tres procesos distintos y no comparten el mismo espacio de nombres.

```mermaid
flowchart LR
  browser["Navegador en el host"]
  web["web Angular, red frontend"]
  api["api NestJS, redes frontend y backend"]
  db["db Postgres, red backend"]

  browser -->|"localhost:4200"| web
  browser -->|"localhost:3000"| api
  api -->|"hostname db, puerto 5432"| db
```

### El navegador no está en la red de Compose

`web` publica `127.0.0.1:4200:4200`. Docker escucha en el loopback del host y reenvía al puerto 4200 del contenedor. El navegador pide `http://localhost:4200` y recibe el JavaScript. A partir de ahí el programa ya no corre en el contenedor `web`: corre en el navegador, que es un proceso del host.

Por eso `frontend/src/app/task.service.ts` llama a `http://localhost:3000`. El API está publicado en `127.0.0.1:3000:3000`. `http://api:3000` funcionaría para otro contenedor de la red `frontend` (un servidor SSR, por ejemplo). En el navegador ese nombre no resuelve. Este proyecto no usa SSR: el contenedor `web` solo entrega archivos.

El servidor de Angular escucha en `0.0.0.0` dentro del contenedor. Si escuchara en `127.0.0.1` del contenedor, el reenvío de puertos no llegaría al proceso: el `localhost` del contenedor no es el `localhost` del host.

### NestJS sí está en la red `backend`

El API recibe `DB_HOST=db`. TypeORM abre una conexión TCP a ese nombre, puerto 5432, por la red `backend`. No usa el puerto publicado del host. Puedes quitar `127.0.0.1:5432:5432` y la aplicación sigue guardando tareas. Esa publicación existe para que una herramienta del host (un cliente gráfico, `psql` instalado en la máquina) pueda entrar por loopback. No es el camino del API.

`db` no está en la red `frontend`. Desde `web` el hostname `db` no existe. Aunque alguien ejecutara código en ese contenedor, no tendría ruta de red hacia Postgres. `api` está en las dos redes porque es el único proceso que debe ver a los dos mundos: acepta HTTP desde el lado publicado al host y habla SQL hacia la base.

`depends_on` con `condition: service_healthy` espera a que `pg_isready` tenga éxito. Eso indica que Postgres acepta conexiones, no que tu sesión concreta vaya a entrar al primer intento. El módulo de base reintenta diez veces, con tres segundos de pausa, para cubrir esa carrera sin acoplar el Dockerfile a un `sleep`.

### CORS es un síntoma de las dos orígenes

La página sale de `http://localhost:4200` y el `fetch` va a `http://localhost:3000`. Para el navegador son orígenes distintos (el puerto cuenta). Sin `enableCors` con origen `http://localhost:4200`, el navegador bloquearía la respuesta aunque Nest sí la hubiera generado. Un `curl` desde la terminal no envía ese control y seguiría funcionando: por eso una API "que curl ve" puede parecer rota en la página.

### Los CLI y la red

`nest g` y `ng g` solo escriben archivos en el bind mount. No necesitan red. Aun así cada CLI comparte la red de su proyecto, para que un comando futuro (una migración, un `ng` que hable con un endpoint) use los mismos hostnames que el servidor. No publican puertos: no son servicios a los que el host se conecte.

## Qué queda fijo y qué es solo de desarrollo

| Decisión | Desarrollo (este Compose) | Producción (la imagen, sin mounts) |
|---|---|---|
| Código | Bind mount `:delegated` | `COPY` en la imagen |
| Dependencias | Volumen nombrado, sembrado por `npm ci` | `node_modules` de la imagen, sin las de desarrollo en el stage final |
| Proceso de Node | `npm run start:dev` / `ng serve` | `node dist/main` o estáticos ya construidos |
| Esquema de Postgres | `TYPEORM_SYNC=true` | Migraciones, sin `synchronize` |
| Postgres visto desde el host | `127.0.0.1:5432`, usuario `app` | No se publica. La credencial no es `app` |
| CLI | Perfil `tools`, `ENTRYPOINT` de `nest` y `ng` | No se despliegan |
