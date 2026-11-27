FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
ARG APP_DIR
COPY --chown=node:node ${APP_DIR}/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node ${APP_DIR}/ ./
COPY --chown=node:node shared/security-node/ /shared/security-node/
COPY --chown=node:node shared/privacy/ /shared/privacy/
USER node
CMD ["npm", "start"]
