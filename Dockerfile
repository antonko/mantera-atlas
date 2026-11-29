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

FROM base AS runner
ENV NODE_ENV=production APP_ENV=production HOSTNAME=0.0.0.0 PORT=3000
# Bookworm security updates and npm that vendors fixed brace-expansion and undici.
RUN apt-get update \
 && apt-get install -y --no-install-recommends --only-upgrade \
    libpam-modules libpam-modules-bin libpam-runtime libpam0g libzstd1 \
 && rm -rf /var/lib/apt/lists/* \
 && npm install -g npm@12.2.3 \
 && rm -rf /root/.npm
RUN groupadd --system --gid 1001 atlas && useradd --system --uid 1001 --gid atlas atlas
COPY --from=builder --chown=atlas:atlas /app/.next/standalone ./
COPY --from=builder --chown=atlas:atlas /app/.next/static ./.next/static
COPY --from=builder --chown=atlas:atlas /app/dist/db-cli.cjs ./dist/db-cli.cjs
COPY --from=builder /app/src/server/db/migrations ./src/server/db/migrations
USER atlas
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=4s --start-period=10s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
