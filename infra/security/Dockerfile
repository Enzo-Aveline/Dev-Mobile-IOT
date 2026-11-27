FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --chown=node:node enrollment/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node enrollment/ ./
COPY --chown=node:node shared/security-node/ /shared/security-node/
USER node
CMD ["node", "server.js"]
