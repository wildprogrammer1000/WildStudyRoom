FROM node:24-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm test && npm run build
RUN npm prune --omit=dev --omit=optional --no-audit --no-fund && if [ -d .next/cache ]; then rm -r .next/cache; fi

FROM node:24-alpine
LABEL org.opencontainers.image.source="https://github.com/wildprogrammer1000/WildStudyRoom"
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOST=0.0.0.0 PORT=3000 DATABASE_PATH=/app/data/room.sqlite
RUN mkdir /app/data && chown node:node /app/data
COPY --from=build /app/.next ./.next
COPY --from=build /app/node_modules ./node_modules
COPY public ./public
COPY server ./server
COPY lib ./lib
COPY package.json next.config.mjs ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=4s --start-period=12s --retries=3 \
  CMD ["node","-e","fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server/index.ts"]
