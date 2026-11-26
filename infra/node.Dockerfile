FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
ARG APP_DIR
COPY --chown=node:node ${APP_DIR}/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node ${APP_DIR}/ ./
USER node
CMD ["npm", "start"]
