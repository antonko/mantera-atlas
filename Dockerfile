FROM node:26.13.1-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS tooling
RUN npm install -g pnpm@12.21.0
# Explicit native dependency: npm may omit pnpm optional platform packages.
RUN npm install --prefix /usr/local/lib/node_modules/pnpm --ignore-scripts --no-audit --no-fund "@pnpm/exe.linux-$(node -p 'process.arch')@12.21.0" && node /usr/local/lib/node_modules/pnpm/install.js
# Certificates and native tool dependencies for the minimal tooling image.
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 ca-certificates && rm -rf /var/lib/apt/lists/*

FROM tooling AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS dev
COPY . .
CMD ["sh", "scripts/docker/dev-entrypoint.sh"]

FROM deps AS builder
COPY . .
RUN pnpm build

FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:98f3e55809fbef854a14bbcfc7a83e70906ff818643b60ff1c997a1c9ff49ac9 AS runner
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production APP_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/dist/db-cli.cjs ./dist/db-cli.cjs
COPY --from=builder /app/src/server/db/migrations ./src/server/db/migrations
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=4s --start-period=10s CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["server.js"]
