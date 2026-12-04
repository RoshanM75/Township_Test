FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
# Next also reads the config at server startup. The config in this image is
# the compiled project config, so no TypeScript compiler is needed at runtime.
RUN node --input-type=module -e "import fs from 'node:fs'; import ts from 'typescript'; fs.writeFileSync('next.config.mjs', ts.transpile(fs.readFileSync('next.config.ts','utf8'), {module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}));" \
    && npm prune --omit=dev --offline --ignore-scripts \
    && rm -rf .next/cache

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
COPY --from=build --chown=node:node /app/package*.json /app/next.config.mjs /app/precinct.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/db ./db
COPY --from=build --chown=node:node /app/data ./data
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/lib ./lib
RUN mkdir .local && chown node:node .local
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0"]
