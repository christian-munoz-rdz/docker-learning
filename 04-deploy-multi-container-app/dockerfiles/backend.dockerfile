# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim

WORKDIR /app

RUN chown node:node /app

COPY --chown=node:node package.json package-lock.json ./

USER node

RUN npm ci

COPY --chown=node:node . .

EXPOSE 3000

CMD ["npm", "run", "start:dev"]
