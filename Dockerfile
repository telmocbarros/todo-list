# syntax=docker/dockerfile:1

# glibc, not Alpine: the libSQL and argon2 native modules ship prebuilt binaries for it
ARG NODE_IMAGE=node:22-bookworm-slim

# Compile the TypeScript, with the dev dependencies that needs
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# Only what the server needs at runtime
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    API_PORT=3000 \
    DATABASE_PATH=/data/todo-list.db
WORKDIR /app
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Applied automatically at startup
COPY migrations ./migrations

# The database lives in a volume, owned by the unprivileged user the server runs as
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data

EXPOSE 3000
# Readiness, so an unhealthy container is one whose database does not answer. Plain HTTP: if you set
# TLS_KEY_PATH and TLS_CERT_PATH the server speaks HTTPS, and this check has to change with it.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.API_PORT + '/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

# Not `npm start`: node must be the main process to receive SIGTERM and close the database cleanly
CMD ["node", "dist/server.js"]
