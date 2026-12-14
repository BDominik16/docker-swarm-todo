# 1. fázis: függőségek telepítése
FROM node:24.24.0-alpine AS deps
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

# 2. fázis: a futtatható, kicsi image
FROM node:24.24.0-alpine
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src

# Nem root felhasználóként fut (biztonság)
USER node
EXPOSE 3000

# A Docker 15 mp-enként ellenőrzi, él-e az API
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1

CMD ["node", "src/server.js"]