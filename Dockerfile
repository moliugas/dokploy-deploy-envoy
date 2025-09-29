# syntax=docker/dockerfile:1
FROM node:20-alpine AS runtime

WORKDIR /app

# Install production dependencies
# Prefer npm ci when a lockfile exists; fall back to npm install otherwise.
COPY package*.json ./
RUN if [ -f package-lock.json ]; then \
      npm ci --omit=dev --no-audit --no-fund; \
    else \
      npm install --omit=dev --no-audit --no-fund; \
    fi

# Copy app sources (static files + server)
COPY index.html ./
COPY assets ./assets
COPY templates ./templates
COPY server.js ./

EXPOSE 3000

ENV NODE_ENV=production

CMD ["node", "server.js"]
