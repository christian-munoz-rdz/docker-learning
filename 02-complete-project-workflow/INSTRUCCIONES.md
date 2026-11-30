# Proyecto multicontenedor: NestJS, Angular y PostgreSQL

## Objetivo

Vas a levantar un entorno de desarrollo completo **sin instalar Node.js, npm, NestJS ni Angular en tu máquina**. Docker construye la API, la web y PostgreSQL, y dos contenedores utilitarios generan código con `nest` y `ng`.

Al terminar puedes abrir `http://localhost:4200`, crear una tarea y verla guardada en Postgres.

| Servicio | Rol | Cómo llegas |
|---|---|---|
| `web` | Servidor de desarrollo de Angular | `http://localhost:4200` desde el navegador |
| `api` | API NestJS | `http://localhost:3000` desde el navegador |
| `db` | PostgreSQL 17 | El API usa el hostname `db`. El host, si lo necesita, usa `127.0.0.1:5432` |
| `nest-cli` | Contenedor utilitario de Nest CLI | `docker compose run --rm nest-cli ...` |
| `ng-cli` | Contenedor utilitario de Angular CLI | `docker compose run --rm ng-cli ...` |

La teoría de cada decisión está en [APRENDIZAJE.md](APRENDIZAJE.md). Esta guía es el recorrido práctico.

## Requisitos previos

- Docker Desktop (Windows/macOS) o Docker Engine (Linux), con Docker Compose v2.
- Comprueba:

```bash
docker --version
docker compose version
```

No hace falta `node -v` ni `npm -v`.

Todos los comandos de esta guía se ejecutan **dentro de esta carpeta** (`02-complete-project-workflow`). En PowerShell y en Bash los comandos de Compose son los mismos.

## Estructura

```text
02-complete-project-workflow/
├── docker-compose.yml
├── .env.example
├── INSTRUCCIONES.md
├── APRENDIZAJE.md
├── dockerfiles/
│   ├── backend.dockerfile
│   ├── frontend.dockerfile
│   ├── nest-cli.dockerfile      # ENTRYPOINT ["npx", "nest"]
│   └── angular-cli.dockerfile   # ENTRYPOINT ["npx", "ng"]
├── backend/                     # proyecto NestJS
└── frontend/                    # proyecto Angular
```

Las credenciales de Postgres tienen un valor de desarrollo (`app` / `app` / base `workflow`). Sirven para arrancar sin crear archivos. Si quieres otras, copia el ejemplo y edítalo **antes** del primer arranque:

```bash
copy .env.example .env
```

En Bash: `cp .env.example .env`.

Si cambias la contraseña cuando el volumen de la base **ya existe**, Postgres no la actualiza. Hay que recrear el volumen, y eso borra los datos. El paso de limpieza explica cómo.

## Paso 1: Puesta en marcha

La primera vez Compose construye las imágenes. Puede tardar varios minutos: descarga Node y Postgres e instala las dependencias dentro de la imagen.

Arranca la base, el API y la web:

```bash
docker compose up -d db api web
```

Qué hace cada parte:

| Pieza | Efecto |
|---|---|
| `up` | Crea redes, volúmenes y contenedores, y construye lo que falte |
| `-d` | Los deja en segundo plano |
| `db api web` | Solo esos servicios. Los CLI no arrancan con la pila |

Sigue el arranque hasta que el API responda. Nest espera a que Postgres esté sano y luego compila:

```bash
docker compose logs -f api
```

Corta el seguimiento con `Ctrl+C`. Los contenedores siguen en marcha.

Para levantar un solo servicio más adelante:

```bash
docker compose up -d db
docker compose up -d api
docker compose up -d web
```

`api` no pasa a *healthy* de la base hasta que `pg_isready` responde, así que puedes lanzar solo `api` y Compose arranca `db` por la dependencia.

Si cambias un Dockerfile, reconstruye al levantar:

```bash
docker compose up -d --build db api web
```

## Paso 2: Comprobar que la pila responde

Abre `http://localhost:4200`. Escribe una tarea y pulsa **Agregar**. Debe aparecer en la lista.

La misma operación por HTTP, sin el navegador.

**PowerShell:**

```powershell
Invoke-RestMethod http://localhost:3000/health
Invoke-RestMethod http://localhost:3000/tasks -Method Post -ContentType "application/json" -Body '{"title":"Aprender redes"}'
Invoke-RestMethod http://localhost:3000/tasks
```

**Bash:**

```bash
curl -s http://localhost:3000/health
curl -s -X POST http://localhost:3000/tasks -H "Content-Type: application/json" -d "{\"title\":\"Aprender redes\"}"
curl -s http://localhost:3000/tasks
```

`/health` responde `status: ok` y `database: up`.

La fila está en Postgres. El API no usa `localhost` para hablar con la base: usa el hostname `db`.

```bash
docker compose exec db psql -U app -d workflow -c "SELECT id, title FROM tasks;"
```

Si creaste un `.env` con otro usuario o otra base, sustituye `app` y `workflow`.

Reinicia solo el API y vuelve a listar las tareas. Siguen ahí porque viven en el volumen `db_data`, no en el contenedor:

```bash
docker compose restart api
```

## Paso 3: Contenedores utilitarios

`nest-cli` y `ng-cli` no son servidores. Empaquetan la CLI, ejecutan un comando contra el código del host y terminan. Por eso van con `docker compose run --rm`, igual que el contenedor de `npm` del ejercicio anterior.

Levántalos **después** de `docker compose up -d db api web`. Ese primer arranque crea los volúmenes `api_node_modules` y `web_node_modules` con las dependencias de Linux. `npx nest` y `npx ng` usan esos binarios. Si lanzas un CLI antes, el volumen puede quedar vacío y el comando no encontrará la herramienta.

Genera un recurso de NestJS. El nombre es el que tú elijas; `notes` es solo un ejemplo. La CLI hace preguntas (REST, CRUD, DTO). `stdin_open` y `tty` existen para que puedas responderlas:

```bash
docker compose run --rm nest-cli g resource notes
```

La forma general:

```bash
docker compose run --rm nest-cli g resource <name>
```

Los archivos aparecen en `backend/src/` en tu máquina, porque `./backend` está montado en `/app`.

Genera un componente de Angular:

```bash
docker compose run --rm ng-cli g component note-list
```

La forma general:

```bash
docker compose run --rm ng-cli g component <name>
```

El componente queda en `frontend/src/app/`.

Otros comandos, los argumentos van después del servicio porque el `ENTRYPOINT` ya es la CLI:

```bash
docker compose run --rm nest-cli g service notes
docker compose run --rm nest-cli --version
docker compose run --rm ng-cli g service notes
docker compose run --rm ng-cli version
```

`--rm` borra el contenedor al salir. Sin esa bandera se acumulan contenedores de un solo uso.

Estas imágenes están en el perfil `tools`. `docker compose up -d` sin nombres de servicio no las arranca. `docker compose run` sí puede ejecutarlas.

En **Linux**, si tu usuario no es el UID 1000, los archivos generados pueden quedar con otro dueño. Fuerza tu UID y un caché de npm escribible:

```bash
docker compose run --rm --user "$(id -u):$(id -g)" -e npm_config_cache=/tmp/.npm nest-cli g service notes
```

En Docker Desktop para Windows o macOS los archivos del bind mount aparecen como tuyos.

## Paso 4: Dependencias, sin Node en el host

El API y la web usan `CMD`, no `ENTRYPOINT`. Por eso puedes **sustituir** el proceso del servidor por `npm` cuando el servicio está detenido.

Con la pila en marcha, instala dentro del contenedor que ya corre. El `package.json` del host se actualiza por el bind mount, y `node_modules` se actualiza en el volumen nombrado:

```bash
docker compose exec api npm install cookie-parser
docker compose exec web npm install date-fns
```

La forma general:

```bash
docker compose exec api npm install <paquete>
docker compose exec web npm install <paquete>
```

Quitar un paquete o reinstalar desde el lockfile:

```bash
docker compose exec api npm uninstall cookie-parser
docker compose exec api npm ci
```

Si el servicio está parado, `exec` no tiene dónde entrar. `run` crea un contenedor nuevo con los mismos volúmenes y sustituye el `CMD`:

```bash
docker compose run --rm api npm install cookie-parser
docker compose run --rm web npm install date-fns
```

No uses `nest-cli` para instalar paquetes. Su `ENTRYPOINT` es `npx nest`, así que `docker compose run --rm nest-cli npm install` acaba ejecutando `npx nest npm install`.

Después de instalar, reinicia el servidor que corresponda para que cargue el módulo nuevo:

```bash
docker compose restart api
docker compose restart web
```

El volumen de `node_modules` **no** se entera de un cambio en `package.json` hasta que ejecutas `npm install` o `npm ci` ahí dentro. Reconstruir la imagen tampoco refresca un volumen que ya existe.

## Paso 5: Limpieza, reinicio y volúmenes

Parar sin borrar nada. Los contenedores siguen existiendo y los datos también:

```bash
docker compose stop
```

Volver a poner en marcha lo que paraste:

```bash
docker compose start db api web
```

Reiniciar procesos que ya están creados:

```bash
docker compose restart db api web
```

Bajar contenedores y redes, **conservando** los volúmenes (la base y los `node_modules`):

```bash
docker compose down --remove-orphans
```

`--remove-orphans` elimina contenedores de servicios que ya no están en el archivo de Compose. No borra volúmenes.

Para crear otra vez el entorno después de un `down`:

```bash
docker compose up -d db api web
```

### Borrar datos

Este comando **sí borra datos** y no se puede deshacer:

```bash
docker compose down -v
```

Elimina los volúmenes del proyecto:

| Volumen | Qué pierdes |
|---|---|
| `workflow_db_data` | Todas las filas de PostgreSQL |
| `workflow_api_node_modules` | Dependencias de Linux del API. Se vuelven a crear al construir y levantar `api` |
| `workflow_web_node_modules` | Dependencias de Linux de Angular |

Úsalo cuando quieras una base vacía o cuando un volumen de `node_modules` haya quedado inservible. No forma parte del reinicio normal.

Para tirar solo las dependencias del API y dejar la base intacta, con la pila parada (`docker compose down` **sin** `-v`):

```bash
docker volume rm workflow_api_node_modules
docker compose up -d db api web
```

`docker volume rm` también es irreversible para ese volumen. No borres `workflow_db_data` si quieres conservar las tareas.

## Problemas frecuentes

**El CLI dice que no encuentra `nest` o `ng`.** El volumen de dependencias se creó vacío. Para la pila, borra solo ese volumen como en el apartado anterior y levanta `api` o `web` otra vez. Luego repite el `docker compose run`.

**Cambié `package.json` y el servidor no ve el paquete.** Ejecuta `npm install` dentro del contenedor, como en el paso 4, y reinicia el servicio. El bind mount no incluye `node_modules`: ese directorio es el volumen nombrado.

**El navegador no ve los cambios al guardar.** Nest y Angular hacen *polling* (Angular cada 2 s) porque los eventos del disco no siempre cruzan la máquina virtual de Docker Desktop. Espera un par de segundos. Si sigue igual: `docker compose logs -f api` o `docker compose logs -f web`.

**`localhost:4200` abre la página y al agregar una tarea falla.** El JavaScript corre en el navegador y llama a `http://localhost:3000`. Comprueba `docker compose ps` y `http://localhost:3000/health`. No cambies esa URL por `http://api:3000`: el navegador no resuelve nombres de Compose.

**El puerto 5432 o 3000 ya está ocupado.** Otro Postgres o un API local lo está usando. Para este ejercicio o paras el otro proceso, o cambias el puerto publicado en `docker-compose.yml`. El API, por dentro, sigue usando `db:5432`.

**En Linux no puedes borrar un archivo generado.** Pertenece a otro UID. Repite la generación con `--user "$(id -u):$(id -g)"`, como en el paso 3.

## Resumen

1. `docker compose up -d db api web` levanta Postgres, NestJS y Angular.
2. El navegador habla con `localhost:4200` y `localhost:3000`. NestJS habla con `db` por la red `backend`.
3. `docker compose run --rm nest-cli g resource <name>` y `docker compose run --rm ng-cli g component <name>` generan código en el host.
4. `docker compose exec api npm install <paquete>` instala librerías sin Node.js en la máquina.
5. `docker compose down` conserva los datos. `docker compose down -v` borra la base y los `node_modules` de Docker.

Sigue en [APRENDIZAJE.md](APRENDIZAJE.md) para el porqué de `ENTRYPOINT`, `USER node`, `:delegated` y las dos redes.
