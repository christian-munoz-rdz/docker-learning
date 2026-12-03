# De Compose local a ECS Fargate

Esta lectura explica las decisiones del despliegue. Los pasos concretos están en [INSTRUCCIONES.md](INSTRUCCIONES.md).

## Qué cambia al salir de tu máquina

En desarrollo, Docker Compose en un solo host te da DNS de servicio (`db`, `api`), bind mounts y volúmenes de `node_modules`. En la nube:

| Idea local | Realidad en ECS |
|---|---|
| Un `docker-compose.yml` arranca todo | Defines **task definitions** y **services**; Compose no lleva CPU, IAM ni ALB |
| Hostname `db` en la red bridge | Contenedores de **distintas tasks** no comparten ese DNS de Compose |
| Bind mount del código | Prohibido como modelo: la imagen lleva el código (`COPY`) |
| `ng serve` / `nest start --watch` | Build de producción + proceso mínimo (`nginx`, `node dist/main.js`) |
| Postgres en un contenedor al lado | Preferible **RDS** (backups, parches, un solo escritor claro) |

Compose sigue siendo la mejor referencia de *qué* corre y *qué variables* necesita. No es el orquestador de producción en AWS.

## Los cuatro conceptos de ECS

```mermaid
flowchart TB
  cluster["Cluster workflow-app"]
  svcApi["Service workflow-api"]
  svcWeb["Service workflow-web"]
  taskApi["Task: contenedor api"]
  taskWeb["Task: contenedor web"]
  albApi["ALB api"]
  albWeb["ALB web"]
  rds["RDS PostgreSQL"]

  cluster --> svcApi
  cluster --> svcWeb
  albApi --> svcApi
  albWeb --> svcWeb
  svcApi --> taskApi
  svcWeb --> taskWeb
  taskApi --> rds
```

| Concepto | Qué es |
|---|---|
| **Task definition** | Plano: imagen, puerto, CPU/memoria de la tarea, variables, logs, roles |
| **Task** | Una ejecución concreta de ese plano (uno o varios contenedores juntos) |
| **Service** | Mantiene N tasks vivas, las reemplaza si caen y las engancha al balanceador |
| **Cluster** | Contenedor lógico de servicios; con Fargate no administras EC2 |

**Fargate** es el modo en el que AWS elige y parchea la capacidad. Cada task recibe su propia ENI (`awsvpc`). No hay `docker run` en un servidor tuyo.

### Execution role vs task role

| Rol | Quién lo usa | Para qué |
|---|---|---|
| **Execution role** | El agente de ECS / Fargate | Escribir CloudWatch Logs, leer secretos al **arrancar**; con repos privados, autenticar el pull |
| **Task role** | Tu proceso dentro del contenedor | Llamar a S3, DynamoDB, etc. desde el código |

Este API no llama a AWS: el task role puede quedar vacío. El execution role es obligatorio en Fargate.

## Contenedores en la misma task: `localhost`

Si metes API y base en **la misma** task definition, comparten red de task y pueden hablarse por `localhost` (como en el curso con Node + Mongo). Eso **no** escala bien para una base con estado:

- Un rolling update levanta una task nueva mientras vive la vieja → dos escritores sobre el mismo volumen EFS chocan.
- Quieres N réplicas del API y **una** base, no N bases.

Por eso el ejercicio va directo a **RDS**: el API recibe `DB_HOST=<endpoint-rds>`. Es el equivalente de pasar de Mongo en la task a MongoDB Atlas en el curso.

Varios contenedores HTTP en la misma task **no** pueden mapear el mismo puerto (p. ej. dos procesos en `:80`). Frontend (nginx:80) y API (:3000) podrían coexistir en una task por tener puertos distintos, pero entonces el ALB y el ciclo de vida quedan acoplados. El patrón del curso —**un servicio (y un ALB) por servidor web**— mantiene despliegues independientes.

## Por qué el navegador no usa el hostname `api`

El bundle de Angular se descarga al navegador del usuario. Ese proceso no está en la VPC ni en la task.

```mermaid
flowchart LR
  browser["Navegador del usuario"]
  albWeb["ALB web"]
  nginx["nginx en Fargate"]
  albApi["ALB api"]
  nest["NestJS en Fargate"]

  browser -->|"HTML/JS"| albWeb --> nginx
  browser -->|"HTTP /tasks"| albApi --> nest
```

- En local: `environment.apiUrl = http://localhost:3000`.
- En producción: la URL pública del ALB del API se escribe en `environment.prod.ts` **en el `docker build`** (`--build-arg API_URL=...`).

Las variables de entorno del contenedor nginx **no** llegan al JavaScript que ya se compiló. Por eso no basta con poner `API_URL` en la task definition del frontend: hay que **reconstruir** la imagen.

`CORS_ORIGIN` en Nest debe coincidir con el origen del ALB del frontend (`http://dns-web`), porque el navegador trata puertos y hosts distintos como orígenes distintos.

## Multi-stage build del frontend

```dockerfile
FROM node:22-bookworm-slim AS build
# npm ci + ng build → dist/frontend/browser

FROM nginx:1.27-alpine AS production
COPY --from=build /app/dist/frontend/browser /usr/share/nginx/html
```

La imagen final no lleva Node ni `node_modules` de Angular: solo estáticos y nginx. Eso reduce superficie y tamaño.

El API usa el mismo patrón: stage `build` con `npm run build` y `npm prune --omit=dev`; stage final con `CMD ["node", "dist/main.js"]`.

Los Dockerfiles `backend.dockerfile` / `frontend.dockerfile` siguen siendo de **desarrollo** (watch, bind mounts vía Compose). No los subas a Docker Hub para este ejercicio: usa los `*.prod.dockerfile`.

## Balanceador y health checks

La IP pública de una task Fargate cambia en cada despliegue. El **ALB** da un DNS estable y reparte tráfico.

El target group con Fargate debe ser tipo **IP** (la task tiene ENI propia, no es un EC2 “instance”).

El health check tiene que pegarle a una ruta que exista:

| Servicio | Ruta sana |
|---|---|
| API Nest | `/health` |
| Frontend nginx | `/` |

Si el check usa `/` contra el API, Nest responde 404 → target unhealthy → el service tumba y recrea la task en bucle. Es el mismo fallo clásico del curso cuando el check no apuntaba a `/goals`.

## Docker Hub como registro

Este ejercicio usa **Docker Hub**, igual que el curso: construyes en local, haces `docker push <tu-usuario>/workflow-api` y en la task definition pones esa misma URI.

- Repos **públicos**: Fargate hace pull sin configurar credenciales en ECS. Es lo esperado aquí.
- Repos **privados**: habría que crear un secret de Docker Hub en AWS y asociarlo a la task; no hace falta para el laboratorio.
- La task necesita salida a Internet (IP pública en subnet pública, o NAT) para descargar la imagen.
- Tag `latest` mutable es cómodo para el ejercicio; en equipos reales conviene tags inmutables (`git sha`) y fijar la revisión de la task a un digest concreto.

`docker login` en tu máquina solo sirve para el **push**. ECS no usa esa sesión: tira de Hub por su cuenta al arrancar la task.

## Actualizar sin magia

`docker push` **no** redepliega solo. ECS sigue con las tasks que ya corren hasta que:

1. Creas una revisión nueva de la task definition, o
2. Haces **Update service → Force new deployment** (vuelve a tirar la misma revisión, útil si solo cambió el contenido detrás del tag `latest`).

Eso evita que un push accidental cambie producción sin un paso explícito.

## Qué queda de desarrollo y qué es de producción

| Decisión | Desarrollo (Compose) | Producción (este módulo) |
|---|---|---|
| Código | Bind mount | Capas de la imagen |
| API | `npm run start:dev` | `node dist/main.js` |
| Web | `ng serve` | nginx + `ng build` |
| Base | Contenedor `postgres:17-alpine` | Amazon RDS |
| DNS interno | `db` | Endpoint RDS |
| URL del API en el browser | `http://localhost:3000` | DNS del ALB del API (build-arg) |
| Esquema | `TYPEORM_SYNC=true` | En serio: migraciones; aquí sync solo para el laboratorio |
| CLI nest/ng | Perfil `tools` | No se despliegan |

## Lecturas útiles

- [Amazon ECS Developer Guide](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)
- [Task definitions](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definitions.html)
- [Application Load Balancer con ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/alb.html)
- [Docker Hub](https://docs.docker.com/docker-hub/)
