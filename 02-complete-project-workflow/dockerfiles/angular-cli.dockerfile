# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim

WORKDIR /app

# npx resuelve el binario local node_modules/.bin/ng (paquete @angular/cli).
USER node

ENTRYPOINT ["npx", "ng"]
