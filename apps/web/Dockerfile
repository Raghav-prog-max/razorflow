# Build context is the repository root:  docker build -f apps/web/Dockerfile .
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
RUN npm ci -w apps/web
# The lockfile was written on Windows, so npm skips the Linux native binaries of the
# web app's Tailwind and lightningcss (npm/cli#4828). Unpack the matching versions.
RUN set -e; cd apps/web/node_modules; for dep in @tailwindcss/oxide lightningcss; do \
      v=$(node -p "require('./$dep/package.json').version"); pkg="$dep-linux-x64-gnu"; \
      mkdir -p "$pkg" && npm pack --silent "$pkg@$v" --pack-destination /tmp >/dev/null \
      && tar -xzf /tmp/$(echo "$pkg" | sed 's#^@##; s#/#-#')-$v.tgz -C "$pkg" --strip-components=1; \
    done
COPY apps/web apps/web
# /api/* is proxied to the API; the address is fixed into the build's routes.
ARG API_URL=http://api:4000
ENV API_URL=$API_URL NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w apps/web

FROM node:22-slim AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
