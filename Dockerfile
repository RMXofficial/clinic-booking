FROM node:26-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./

# Migrations, seed, backup, restore and the fake provider
FROM base AS tools
RUN npm ci --omit=dev
COPY . .
RUN mkdir backups && chown node:node backups
USER node
CMD ["node", "scripts/migrate.ts"]

FROM base AS build
RUN npm ci
COPY . .
RUN STANDALONE=1 npm run build

# The web app: only the files it needs, not as root
FROM node:26-slim AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=4340
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 4340
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4340/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.js"]
