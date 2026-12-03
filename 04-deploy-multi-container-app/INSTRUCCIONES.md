# Despliegue multicontenedor en Amazon ECS (Fargate)

## Objetivo

Vas a llevar la pila NestJS + Angular + PostgreSQL a la nube con **Amazon ECS en Fargate**. Al terminar:

1. El API responde detrás de un Application Load Balancer.
2. La base es **Amazon RDS for PostgreSQL** (servicio administrado).
3. Angular se sirve con **nginx** desde otro servicio ECS, con su propio balanceador.
4. Las imágenes viven en **Docker Hub** (repositorios públicos), como en el curso.

La teoría (task vs service, `localhost` entre contenedores de la misma task, multi-stage, por qué no Compose en la nube) está en [APRENDIZAJE.md](APRENDIZAJE.md). El desarrollo local con Compose sigue en el módulo `02-complete-project-workflow`; aquí el Compose solo sirve de **referencia** de qué contenedores y variables existen.

⚠ **Costos.** Fargate, ALB y RDS cobran por hora aunque el tráfico sea cero. Usa la región más barata que te convenga (p. ej. `us-east-1`) y borra todo al terminar (paso 8).

⚠ **Consola.** La UI de ECS cambió desde los videos del curso de 2020. El orden conceptual es el mismo: **Cluster → Task definition → Service (+ ALB)**. Los nombres de botones pueden diferir; prioriza el concepto.

## Requisitos previos

- Cuenta de [Docker Hub](https://hub.docker.com/) (usuario libre). Sustituye `<tu-usuario>` por tu username en todos los comandos.
- Cuenta de AWS con permisos para ECS, EC2 (VPC/ALB/SG), IAM, CloudWatch Logs y RDS.
- [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) configurado (`aws configure`) — útil para comprobar la cuenta; el push de imágenes es solo con Docker.
- Docker Desktop / Engine con Compose v2.
- Región fija en la consola de AWS (p. ej. `us-east-1`).

Comprueba:

```bash
docker --version
docker login
aws sts get-caller-identity
```

Todos los comandos de build se ejecutan **dentro de esta carpeta** (`04-deploy-multi-container-app`), salvo que se indique otra.

## Arquitectura objetivo

```text
Internet
   │
   ├─► ALB frontend  ──► servicio ECS "web"   (nginx + estáticos Angular) :80
   │
   └─► ALB api       ──► servicio ECS "api"   (NestJS) :3000
                              │
                              └─► Amazon RDS PostgreSQL :5432
```

| Pieza local (Compose) | Pieza en AWS |
|---|---|
| Servicio `web` (`ng serve`) | Imagen nginx + build de Angular; servicio ECS propio |
| Servicio `api` (`start:dev`) | Imagen Nest compilada (`node dist/main.js`); servicio ECS |
| Servicio `db` | Amazon RDS (no un contenedor Postgres en Fargate) |
| Redes `frontend` / `backend` | VPC, subnets y security groups |
| Hostname `db` | Endpoint DNS de RDS en `DB_HOST` |
| Bind mounts / volúmenes `node_modules` | No existen: el código va en la imagen (`COPY`) |

## Estructura relevante

```text
04-deploy-multi-container-app/
├── docker-compose.yml              # solo referencia / desarrollo local
├── dockerfiles/
│   ├── backend.dockerfile          # desarrollo (watch)
│   ├── frontend.dockerfile         # desarrollo (ng serve)
│   ├── backend.prod.dockerfile     # producción Nest
│   └── frontend.prod.dockerfile    # producción Angular → nginx
├── backend/
├── frontend/
│   ├── nginx.conf
│   └── src/environments/           # apiUrl por entorno
├── INSTRUCCIONES.md
└── APRENDIZAJE.md
```

## Paso 0: Probar las imágenes de producción en local

Antes de pagar nada en AWS, construye y arranca las imágenes “como en la nube”.

### API

```bash
docker build -f dockerfiles/backend.prod.dockerfile -t workflow-api:prod ./backend
```

Necesitas Postgres. Si ya tienes el Compose de desarrollo:

```bash
docker compose up -d db
```

Arranca el API de producción apuntando a ese `db` (misma red de Compose):

```bash
docker run --rm -p 3000:3000 \
  --network workflow_backend \
  -e PORT=3000 \
  -e DB_HOST=db \
  -e DB_PORT=5432 \
  -e DB_USER=app \
  -e DB_PASSWORD=app \
  -e DB_NAME=workflow \
  -e CORS_ORIGIN=http://localhost:4200 \
  -e TYPEORM_SYNC=true \
  workflow-api:prod
```

En PowerShell es la misma línea; solo cambia el salto de línea por ``` si la partes.

Comprueba:

```bash
curl -s http://localhost:3000/health
```

PowerShell: `Invoke-RestMethod http://localhost:3000/health`.

### Frontend (después de tener el DNS del ALB del API)

La URL del API se **hornea en el build** de Angular (el JS corre en el navegador del usuario, no en la red de Docker).

```bash
docker build -f dockerfiles/frontend.prod.dockerfile \
  --build-arg API_URL=http://localhost:3000 \
  -t workflow-web:prod ./frontend

docker run --rm -p 8080:80 workflow-web:prod
```

Abre `http://localhost:8080`. Con `API_URL=http://localhost:3000` el navegador llama a tu API local.

Cuando ya exista el ALB del API en AWS, reconstruye con ese DNS:

```bash
docker build -f dockerfiles/frontend.prod.dockerfile \
  --build-arg API_URL=http://workflow-api-alb-xxxxx.us-east-1.elb.amazonaws.com \
  -t workflow-web:prod ./frontend
```

## Paso 1: Repositorios en Docker Hub

1. Entra en [hub.docker.com](https://hub.docker.com/) → **Create repository**.
2. Crea dos repositorios **públicos** (Visibility: Public):
   - `workflow-api`
   - `workflow-web`
3. En la terminal, autentícate (si no lo hiciste en requisitos):

```bash
docker login
```

Construye, etiqueta y sube el API. Puedes etiquetar directamente con `<tu-usuario>/...` o hacer `tag` después del build local:

```bash
docker build -f dockerfiles/backend.prod.dockerfile \
  -t <tu-usuario>/workflow-api:latest ./backend

docker push <tu-usuario>/workflow-api:latest
```

Equivalente en dos pasos:

```bash
docker build -f dockerfiles/backend.prod.dockerfile -t workflow-api:prod ./backend
docker tag workflow-api:prod <tu-usuario>/workflow-api:latest
docker push <tu-usuario>/workflow-api:latest
```

El frontend se sube en el paso 6, cuando ya conozcas el DNS del ALB del API. Si quieres subir un placeholder ahora:

```bash
docker build -f dockerfiles/frontend.prod.dockerfile \
  --build-arg API_URL=http://localhost:3000 \
  -t <tu-usuario>/workflow-web:latest ./frontend

docker push <tu-usuario>/workflow-web:latest
```

> Repositorios **públicos**: Fargate puede hacer pull sin credenciales extra en la task. Si los dejas privados, hay que configurar un secret de Docker Hub en ECS y referenciarlo en la task definition; para este ejercicio usa públicos.

## Paso 2: Base de datos en Amazon RDS

Un contenedor Postgres en la misma task de ECS **puede** arrancar (como Mongo en el curso), pero los redespliegues y el escalado lo hacen frágil. Usa RDS.

1. Consola AWS → **RDS** → **Create database**.
2. **Standard create** → Engine **PostgreSQL** (versión 16 o 17).
3. Templates: **Free tier** si está disponible; si no, la instancia más pequeña (`db.t3.micro` / `db.t4g.micro`).
4. Credentials: usuario `app`, contraseña fuerte (guárdala; la usarás en la task).
5. DB name: `workflow` (en Additional configuration).
6. Connectivity: misma **VPC** que usarás para el cluster ECS (la default está bien para el ejercicio).
7. **Public access**: *No* (el API en Fargate habla por la VPC). Para el ejercicio, si no tienes NAT y las tasks usan IP pública en subnets públicas, puedes poner Public access *Yes* y restringir el security group; lo limpio es tasks en subnets con ruta a RDS por SG.
8. Security group de RDS: crea uno (`workflow-rds-sg`) que permita **TCP 5432** solo desde el security group de las tasks del API (lo creas o ajustas en el paso 4).

Anota el **Endpoint** (p. ej. `workflow.xxxxx.us-east-1.rds.amazonaws.com`). Ese valor es `DB_HOST`.

Para el ejercicio del curso (`TYPEORM_SYNC=true`), Nest creará la tabla `tasks` al arrancar. En un sistema real usarías migraciones y `TYPEORM_SYNC` ausente o `false`.

## Paso 3: Cluster ECS (Fargate)

1. Consola → **Elastic Container Service** → **Clusters** → **Create cluster**.
2. Nombre: `workflow-app`.
3. Infrastructure: marca **AWS Fargate (serverless)**.
4. Create.

La consola asocia los capacity providers `FARGATE` y `FARGATE_SPOT`. No hace falta crear una VPC nueva si usas la default (la misma que RDS).

## Paso 4: Task definition del API

1. ECS → **Task definitions** → **Create new task definition**.
2. Family: `workflow-api`.
3. Launch type: **AWS Fargate**.
4. OS/Architecture: **Linux/X86_64** (o ARM64 si construiste las imágenes para `arm64`).
5. CPU: `0.25 vCPU` · Memory: `0.5 GB` (sube si el contenedor se queda sin memoria).
6. Task execution role: `ecsTaskExecutionRole` (la consola puede crearla). Con imágenes **públicas** de Docker Hub basta para escribir logs en CloudWatch. Si usas secretos de Secrets Manager más adelante, añádelos a este rol.
7. Task role: puedes dejarlo vacío; este API no llama a APIs de AWS.

### Contenedor `api`

| Campo | Valor |
|---|---|
| Name | `api` |
| Image URI | `<tu-usuario>/workflow-api:latest` |
| Essential | sí |
| Container port | `3000` · Protocol TCP · App protocol HTTP |
| Log collection | Amazon CloudWatch (`/ecs/workflow-api`) |

Variables de entorno (Environment):

| Key | Value |
|---|---|
| `PORT` | `3000` |
| `DB_HOST` | *endpoint de RDS* |
| `DB_PORT` | `5432` |
| `DB_USER` | `app` |
| `DB_PASSWORD` | *tu contraseña* (mejor Secrets Manager en un siguiente paso) |
| `DB_NAME` | `workflow` |
| `CORS_ORIGIN` | `*` por ahora; luego el DNS del ALB del frontend (`http://workflow-web-alb-....`) |
| `TYPEORM_SYNC` | `true` (solo ejercicio) |

Create.

> No montes volúmenes de código. En producción la imagen ya lleva `dist/`.

## Paso 5: Servicio del API + Application Load Balancer

1. Cluster `workflow-app` → **Services** → **Create**.
2. Compute: Launch type **FARGATE** (o capacity provider strategy con FARGATE).
3. Task definition: `workflow-api` (última revisión).
4. Service name: `workflow-api`.
5. Desired tasks: `1`.
6. Networking:
   - VPC: la misma que RDS.
   - Subnets: al menos dos públicas si usas **Public IP = Turned on** (más simple para el ejercicio).
   - Security group: crea `workflow-api-sg`. Entrada: TCP **3000** desde el security group del ALB (o, temporalmente, desde `0.0.0.0/0` solo para depurar).
   - Public IP: **Turned on** si las subnets son públicas y no hay NAT (así Docker Hub y, si RDS es público, la base son alcanzables).
7. Load balancing:
   - Type: **Application Load Balancer**.
   - Create new ALB: nombre `workflow-api-alb`, listener HTTP:80.
   - Container to load balance: `api` puerto `3000`.
   - Target group: tipo **IP** (obligatorio con `awsvpc`/Fargate), health check path `**/health`**.

Create service. Espera a que la tarea pase a **RUNNING** y el target a **healthy**.

### Probar el API

En EC2 → Load Balancers → `workflow-api-alb` copia el **DNS name**.

```bash
curl -s http://<DNS-del-ALB-api>/health
curl -s -X POST http://<DNS-del-ALB-api>/tasks \
  -H "Content-Type: application/json" \
  -d '{"title":"Primera tarea en ECS"}'
curl -s http://<DNS-del-ALB-api>/tasks
```

PowerShell:

```powershell
Invoke-RestMethod http://<DNS-del-ALB-api>/health
Invoke-RestMethod http://<DNS-del-ALB-api>/tasks -Method Post `
  -ContentType "application/json" -Body '{"title":"Primera tarea en ECS"}'
Invoke-RestMethod http://<DNS-del-ALB-api>/tasks
```

### Si las tareas se reinician sin parar

Casi siempre es el **health check** del target group. La ruta por defecto `/` en Nest devuelve 404. Debe ser `/health`. También revisa:

- El SG del API permite el puerto 3000 desde el SG del ALB.
- `DB_HOST` / credenciales correctas (mira CloudWatch Logs del contenedor `api`).
- RDS acepta 5432 desde el SG de las tasks.

## Paso 6: Frontend (multi-stage) y segundo servicio

### 6.1 Reconstruir con la URL real del API

```bash
docker build -f dockerfiles/frontend.prod.dockerfile \
  --build-arg API_URL=http://<DNS-del-ALB-api> \
  -t <tu-usuario>/workflow-web:latest ./frontend

docker push <tu-usuario>/workflow-web:latest
```

### 6.2 Task definition `workflow-web`

| Campo | Valor |
|---|---|
| Family | `workflow-web` |
| Launch type | Fargate |
| CPU / Memory | `0.25 vCPU` / `0.5 GB` |
| Container name | `web` |
| Image | `<tu-usuario>/workflow-web:latest` |
| Port | `80` |
| Logs | `/ecs/workflow-web` |

Sin variables de entorno: la URL del API ya está en el bundle.

### 6.3 Servicio + ALB del frontend

1. Service name: `workflow-web`, desired tasks `1`, mismas subnets, Public IP on.
2. Security group `workflow-web-sg`: entrada TCP **80** desde Internet (`0.0.0.0/0`) o desde el SG de su ALB.
3. ALB nuevo `workflow-web-alb`, listener HTTP:80, target group tipo **IP**, health check path `**/`**.
4. Container to load balance: `web:80`.

### 6.4 CORS

Cuando tengas el DNS del ALB del frontend, crea una **nueva revisión** de `workflow-api` y cambia:

| Key | Value |
|---|---|
| `CORS_ORIGIN` | `http://<DNS-del-ALB-web>` |

Luego **Update service** → marca **Force new deployment**.

Abre `http://<DNS-del-ALB-web>` en el navegador, agrega una tarea y comprueba que aparece.

> Dos contenedores HTTP en la **misma** task no pueden compartir el puerto 80. Por eso frontend y API son **task definitions y servicios distintos**, cada uno con su ALB (igual que en el curso con React + Node).

## Paso 7: Actualizar tras un cambio de código

ECS **no** detecta solo un `docker push`. Flujo:

1. `docker build` + `docker tag` + `docker push` de la imagen que cambió.
2. Si cambió solo el tag `latest` (mutable): Cluster → Service → **Update** → **Force new deployment**.
3. Si cambió la task definition (CPU, env, imagen con tag nuevo): crea revisión → Update service eligiendo esa revisión → Force new deployment.

Tras un Force new deployment verás una tarea nueva en `PROVISIONING` → `RUNNING` y la vieja se drena.

## Paso 8: Limpieza (obligatoria si no quieres factura)

Borra **en este orden**:

1. Servicios ECS (`workflow-api`, `workflow-web`) → Delete.
2. Cluster `workflow-app` → Delete cluster.
3. Load balancers `workflow-api-alb`, `workflow-web-alb` (💲 cobran por hora).
4. Target groups asociados.
5. Instancia RDS (💲) → Delete; quita retención final si es un ejercicio.
6. Security groups creados para el ejercicio (si nada más los usa).
7. Log groups de CloudWatch `/ecs/workflow-api` y `/ecs/workflow-web` (opcional).
8. Task definitions: Deregister (sin costo, opcional).
9. En Docker Hub puedes borrar los repos o las tags si ya no las necesitas (no generan factura de AWS).

Revisa **Billing → Bills** unos días después.

## Problemas frecuentes

`**CannotPullContainerError`.** Comprueba que el Image URI sea exactamente `<tu-usuario>/workflow-api:latest` (o `workflow-web`), que el repo sea **público**, que hayas hecho `docker push` y que la task tenga salida a Internet (Public IP o NAT) para bajar de Docker Hub.

**Target unhealthy.** Health check path incorrecto (`/health` en API, `/` en web), puerto mal mapeado, o el SG bloquea el tráfico del ALB al contenedor.

**CORS en el navegador.** `CORS_ORIGIN` del API debe ser exactamente el origen del frontend (`http://dns-del-alb-web`), sin barra final. Tras cambiarlo, Force new deployment.

**La SPA llama a `localhost:3000` en producción.** Reconstruiste el frontend sin `--build-arg API_URL=...` o no empujaste/forzaste el despliegue de `workflow-web`.

**RDS timeout.** El security group de RDS no admite 5432 desde el SG de las tasks, o `DB_HOST` está mal.

**Arquitectura de imagen distinta.** Si construyes en Apple Silicon (`arm64`) y la task es `X86_64`, el contenedor no arranca. Usa `--platform linux/amd64` en el `docker build` o elige Linux/ARM64 en la task.

## Resumen

1. Imágenes de producción: `backend.prod.dockerfile` y `frontend.prod.dockerfile` (multi-stage + nginx).
2. Push a Docker Hub (`<tu-usuario>/workflow-api` y `workflow-web`); cluster Fargate `workflow-app`.
3. RDS para Postgres; variables `DB_*` en la task del API.
4. Servicio `workflow-api` + ALB; health check `/health`.
5. Rebuild del frontend con `API_URL` = DNS del ALB del API; servicio `workflow-web` + su ALB.
6. Ajusta `CORS_ORIGIN` y Force new deployment.
7. Borra ALB, servicios, RDS y cluster al terminar.

Sigue en [APRENDIZAJE.md](APRENDIZAJE.md) para el porqué de cada decisión frente al Compose local.
