FROM node:20-alpine AS base
WORKDIR /app
COPY server/package.json server/package-lock.json ./
COPY shared /shared

FROM base AS dev
RUN npm ci
COPY --chown=node:node server/ .
USER node
EXPOSE 4000
CMD ["./node_modules/.bin/nodemon", "--legacy-watch", "--watch", "src", "src/index.js"]

FROM base AS prod
RUN npm ci --omit=dev
COPY --chown=node:node server/src ./src
COPY --chown=node:node mocks ./mocks
USER node
ENV NODE_ENV=production
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=5 CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "src/index.js"]
