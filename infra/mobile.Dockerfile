FROM node:22-bookworm-slim
WORKDIR /app
ENV EXPO_NO_TELEMETRY=1
COPY --chown=node:node mobile/package*.json ./
RUN npm ci --no-audit --no-fund \
    && sha256sum package-lock.json | cut -d ' ' -f 1 > node_modules/.smartroom-lock \
    && chown -R node:node /app
COPY --chown=node:node mobile/ ./
COPY --chown=node:node infra/mobile-entrypoint.sh /usr/local/bin/smartroom-mobile
RUN mkdir -p /home/node/.expo && chown node:node /home/node/.expo
COPY --chown=node:node shared/privacy/ /shared/privacy/
USER node
ENTRYPOINT ["sh", "/usr/local/bin/smartroom-mobile"]
CMD ["npx", "expo", "start", "--lan", "--port", "8081"]
