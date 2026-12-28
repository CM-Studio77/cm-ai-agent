# Author/Credit: Keshav Raj — Creative Mind Studios
FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    CM_AI_HOME=/state \
    GATEWAY_HOST=0.0.0.0 \
    GATEWAY_PUBLIC_HOST=127.0.0.1 \
    GATEWAY_PORT=8000 \
    CM_AI_DOCKER_LOCAL_UI=true

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /state && chown -R node:node /app /state
COPY --chown=node:node . .
USER node

EXPOSE 8000
VOLUME ["/state"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.GATEWAY_PORT || 8000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "src/server.mjs"]
