# syntax=docker/dockerfile:1
# Multi-stage: Angular build → nginx sirve los estáticos.
#
# Contexto de build: ./frontend
#   docker build -f dockerfiles/frontend.prod.dockerfile \
#     --build-arg API_URL=http://alb-xxxx.elb.amazonaws.com \
#     -t workflow-web:prod ./frontend

FROM node:22-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG API_URL=http://localhost:3000
RUN printf 'export const environment = {\n  production: true,\n  apiUrl: "%s",\n};\n' "$API_URL" \
  > src/environments/environment.prod.ts \
  && npm run build

FROM nginx:1.27-alpine AS production

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/frontend/browser /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
