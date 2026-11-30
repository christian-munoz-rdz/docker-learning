# Utility Containers: gestiona un proyecto Node.js sin instalar Node.js

## Objetivo y caso de uso

En este ejercicio vas a **crear un proyecto Node.js desde cero** y a **instalar sus dependencias** con `npm` sin tener Node.js ni npm en tu máquina. Solo necesitas **Docker** y **Docker Compose**.

### ¿Qué es un contenedor utilitario?

Un **contenedor utilitario** (*utility container*) no ejecuta una aplicación de larga duración. Empaqueta **una herramienta de línea de comandos**, hace un trabajo concreto sobre archivos de tu máquina (el *host*) y se destruye al terminar.

| | Contenedor de aplicación | Contenedor utilitario |
|---|---|---|
| **Propósito** | Ejecutar tu app (servidor web, API, worker) | Ejecutar una herramienta puntual (`npm`, `composer`, `pip`, `terraform`...) |
| **Duración** | Larga, hasta que lo detienes | Corta: se ejecuta, termina y se elimina (`--rm`) |
| **Código fuente** | Suele copiarse dentro de la imagen (`COPY`) | Vive en el host y se monta con un *bind mount* |
| **Punto de entrada** | El proceso de tu app (`node server.js`) | La herramienta CLI (`ENTRYPOINT ["npm"]`) |
| **Resultado** | Un servicio en ejecución | Archivos creados o modificados en el host |

**Úsalo cuando** quieras:

- Inicializar proyectos (`npm init`, `composer create-project`).
- Instalar o actualizar dependencias sin instalar el runtime en tu máquina.
- Tener la misma versión de la herramienta en todo el equipo.
- Evitar conflictos entre versiones de Node/PHP/Python de distintos proyectos.

## Requisitos previos

- Docker Desktop (Windows/macOS) o Docker Engine (Linux), con Docker Compose v2.
- Verifica que funcionan:

```bash
docker --version
docker compose version
```

> No verifiques `node -v` ni `npm -v`: la gracia del ejercicio es que **no los necesitas**.

## Estructura final

```text
utility-containers/
├── Dockerfile
├── docker-compose.yml
├── INSTRUCCIONES.md
└── app/                 <- directorio del proyecto (empieza vacío)
    ├── package.json     <- lo crea el contenedor
    ├── package-lock.json
    └── node_modules/
```

Abre una terminal en la carpeta `utility-containers` y crea el directorio vacío del proyecto. Lo creas tú para que te pertenezca. Si lo creara Docker en Linux, sería de `root`.

**PowerShell (Windows):**

```powershell
New-Item -ItemType Directory -Force app
```

**Bash (Linux/macOS/Git Bash):**

```bash
mkdir -p app
```

---

## Paso 1: Ejecución directa con `docker run`

Primero, la forma más básica: ejecutar `npm init` dentro de un contenedor de la imagen oficial de Node, montando `app/` del host dentro del contenedor.

**PowerShell (Windows):**

```powershell
docker run -it --rm -v "${PWD}/app:/app" -w /app node:22-alpine npm init
```

**Bash (Linux/macOS/Git Bash):**

```bash
docker run -it --rm -v "$(pwd)/app:/app" -w /app node:22-alpine npm init
```

Qué hace cada bandera:

| Bandera | Significado |
|---|---|
| `-it` | `-i` mantiene STDIN abierto y `-t` asigna una terminal. Sin ellas `npm init` no puede hacerte preguntas. |
| `--rm` | Elimina el contenedor al terminar. |
| `-v "<host>:/app"` | *Bind mount*: la carpeta `app/` del host aparece en `/app` dentro del contenedor. Lo que se escribe allí se escribe en tu máquina. |
| `-w /app` | Directorio de trabajo dentro del contenedor. |
| `node:22-alpine` | Imagen ligera con Node.js y npm. |
| `npm init` | Comando que se ejecuta dentro del contenedor. |

Responde a las preguntas (o pulsa Enter para aceptar los valores por defecto). Al terminar comprueba:

```bash
ls app
```

En PowerShell: `dir app`. Debe aparecer `package.json`, aunque no instalaste Node.js.

Ahora instala una dependencia con el mismo método:

**PowerShell:**

```powershell
docker run -it --rm -v "${PWD}/app:/app" -w /app node:22-alpine npm install express
```

**Bash:**

```bash
docker run -it --rm -v "$(pwd)/app:/app" -w /app node:22-alpine npm install express
```

**Problema:** el comando es largo y hay que repetirlo entero cada vez. Los siguientes pasos lo solucionan.

> Antes de continuar, limpia el resultado para repetir el ejercicio con los pasos siguientes:
>
> PowerShell: `Remove-Item -Recurse -Force app\*`
> Bash: `rm -rf app/*`
>
> Si en Linux los archivos pertenecen a `root` (porque la imagen corrió como root), usa `sudo rm -rf app/*`.

---

## Paso 2: Creación del `Dockerfile` utilitario

Vamos a fijar la herramienta dentro de la imagen para escribir solo los argumentos (`init`, `install express`...). El archivo `Dockerfile` de esta carpeta contiene:

```dockerfile
FROM node:22-alpine

WORKDIR /app

USER node

ENTRYPOINT ["npm"]
```

| Instrucción | Por qué está |
|---|---|
| `FROM node:22-alpine` | Base ligera (Alpine) que ya incluye Node.js y npm. |
| `WORKDIR /app` | Los comandos se ejecutan en `/app`, donde montaremos el proyecto. |
| `USER node` | Ejecuta como usuario sin privilegios (UID 1000) en lugar de `root`, para que los archivos creados en el host no queden como `root` en Linux. |
| `ENTRYPOINT ["npm"]` | Fija `npm` como herramienta. Todo lo que pases después de la imagen se añade como argumento. |

Con `ENTRYPOINT`, `docker run utility-npm init` equivale a `npm init`. Con `CMD` el comando se reemplazaría por completo.

Construye la imagen:

```bash
docker build -t utility-npm .
```

Úsala:

**PowerShell:**

```powershell
docker run -it --rm -v "${PWD}/app:/app" utility-npm init
docker run -it --rm -v "${PWD}/app:/app" utility-npm install express
```

**Bash:**

```bash
docker run -it --rm -v "$(pwd)/app:/app" utility-npm init
docker run -it --rm -v "$(pwd)/app:/app" utility-npm install express
```

Ya no repites `node:22-alpine`, `-w` ni `npm`, pero aún repites `-it --rm -v ...`. Eso es lo que automatiza Docker Compose.

> Limpia otra vez `app/` antes de seguir (`Remove-Item -Recurse -Force app\*` o `rm -rf app/*`).

---

## Paso 3: Automatización con Docker Compose

El archivo `docker-compose.yml` de esta carpeta contiene:

```yaml
services:
  npm:
    build: .
    image: utility-npm
    stdin_open: true
    tty: true
    volumes:
      - ./app:/app
```

| Clave | Equivale a |
|---|---|
| `build: .` | `docker build .` con el `Dockerfile` de esta carpeta. |
| `image: utility-npm` | Nombre de la imagen resultante. |
| `stdin_open: true` | La bandera `-i` de `docker run`. |
| `tty: true` | La bandera `-t` de `docker run`. |
| `volumes: ./app:/app` | El *bind mount*, con ruta relativa y válida en cualquier sistema operativo. |

Ejecuta las tareas con `docker compose run --rm`. El nombre del servicio (`npm`) va primero y después los argumentos que recibirá el `ENTRYPOINT`:

```bash
docker compose run --rm npm init
```

Responde a las preguntas de `npm init`. Si prefieres los valores por defecto:

```bash
docker compose run --rm npm init -y
```

Instala dependencias:

```bash
docker compose run --rm npm install express
docker compose run --rm npm install --save-dev nodemon
```

Otros comandos útiles:

```bash
docker compose run --rm npm list --depth=0
docker compose run --rm npm outdated
docker compose run --rm npm update
docker compose run --rm npm uninstall nodemon
```

`--rm` elimina el contenedor tras cada ejecución. Sin esa opción, `docker compose run` los deja acumulados. Compose construye la imagen la primera vez. Si cambias el `Dockerfile`, reconstruye con `docker compose build`.

Comparación del mismo trabajo:

| Antes | Ahora |
|---|---|
| `docker run -it --rm -v "$(pwd)/app:/app" -w /app node:22-alpine npm install express` | `docker compose run --rm npm install express` |

---

## Reto práctico / Verificación

Comprueba que los archivos creados dentro del contenedor **persisten en tu máquina** y que tienen los **permisos correctos**.

### 1. Comprueba que los archivos existen en el host

**Bash:**

```bash
ls -la app
```

**PowerShell:**

```powershell
Get-ChildItem -Force app
```

Debes ver `package.json`, `package-lock.json` y `node_modules/`. Si no hiciste `init -y`, revisa el contenido:

```bash
cat app/package.json
```

En PowerShell: `Get-Content app\package.json`.

### 2. Comprueba que `express` está declarado

```bash
docker compose run --rm npm list --depth=0
```

### 3. Comprueba que sobreviven a la destrucción del contenedor

Ningún contenedor de la tarea sigue existiendo (se usó `--rm`):

```bash
docker ps -a --filter "ancestor=utility-npm"
```

La lista debe estar vacía y `app/package.json` seguir ahí.

### 4. Revisa los permisos (Linux/macOS)

```bash
ls -ln app
id -u
```

El propietario (UID) de los archivos debe ser **tu usuario**, no `0` (`root`). Esto se cumple si tu UID es `1000`, el del usuario `node` del contenedor.

Si tu UID es distinto (por ejemplo `1001`), ejecuta el contenedor con tu propio usuario:

```bash
docker compose run --rm --user "$(id -u):$(id -g)" -e npm_config_cache=/tmp/.npm npm install express
```

`npm_config_cache` evita que npm intente escribir su caché en un directorio personal inexistente para ese UID.

En **Windows y macOS** con Docker Desktop, los archivos aparecen como propiedad de tu usuario automáticamente. En Windows puedes comprobar que puedes editarlos y borrarlos sin pedir permisos de administrador:

```powershell
Add-Content app\package.json ""
Remove-Item -Recurse -Force app\node_modules
```

### 5. Reto final

1. Borra `app/node_modules`.
2. Restáuralos con un solo comando de utilidad:

```bash
docker compose run --rm npm install
```

3. Instala un paquete que elijas (por ejemplo `lodash`) y confirma que aparece en `app/package.json`.
4. Responde:
   - ¿Qué diferencia hay entre `ENTRYPOINT` y `CMD` en este contexto?
   - ¿Por qué `app/` debe existir antes de ejecutar el contenedor?
   - ¿Qué pasaría si quitaras `stdin_open` y `tty` y ejecutaras `npm init`?

### Limpieza

```bash
docker compose down --rmi local
```

Esto elimina la imagen `utility-npm`. Los archivos de `app/` se conservan porque pertenecen al host.

---

## Resumen

1. Un contenedor utilitario ejecuta una herramienta CLI sobre archivos del host y desaparece.
2. `docker run -it -v` demuestra el concepto, pero es largo y repetitivo.
3. Un `Dockerfile` con `ENTRYPOINT ["npm"]` fija la herramienta, así que solo escribes sus argumentos.
4. `docker compose run --rm` junto con `stdin_open`, `tty` y `volumes` reduce todo a un comando corto.
5. Todo el proyecto se creó y gestionó sin instalar Node.js en tu máquina.
