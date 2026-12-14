FROM nginx:1.30.9-alpine

# Saját nginx-konfiguráció és a weboldal fájljai
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY public/ /usr/share/nginx/html/

EXPOSE 80

# A Docker 15 mp-enként ellenőrzi, válaszol-e a webszerver
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1/health || exit 1