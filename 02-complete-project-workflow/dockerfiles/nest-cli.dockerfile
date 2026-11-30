# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim

WORKDIR /app

# npx resuelve el binario local node_modules/.bin/nest (paquete @nestjs/cli).
USER node

ENTRYPOINT ["npx", "nest"]
