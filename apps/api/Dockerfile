# Build context is the repository root (npm workspaces share one lockfile):
#   docker build -f apps/api/Dockerfile .
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/api/prisma apps/api/prisma
COPY apps/api/prisma.config.ts apps/api/
# postinstall runs `prisma generate`, which needs only the schema.
RUN npm ci -w apps/api

FROM deps AS build
COPY apps/api apps/api
RUN npm run build -w apps/api

# One-off: migrate, seed an empty database, export the ML training set.
FROM build AS setup
WORKDIR /app/apps/api
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx scripts/bootstrap.ts"]

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci -w apps/api --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/apps/api/dist apps/api/dist
WORKDIR /app/apps/api
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/index.js"]
