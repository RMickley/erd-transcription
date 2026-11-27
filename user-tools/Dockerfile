# Eine einzige Stufe: nur Node samt Server. Kein Python, keine Verbindung
# nach außen (Konzept 9.1).
#
# Die im Konzept vorgesehene Baustufe für ein Frontend-Bündel gibt es nicht.
# Der Browser lädt die ES-Module direkt aus public/, und core/ liefert der
# Server unverändert aus — der Kern ist genau dafür React-frei gehalten.
# Damit bleibt es bei null Abhängigkeiten, keinem `npm ci` und keinem Netz
# beim Bauen. Sollte doch einmal ein Bündler nötig werden, käme hier eine
# `FROM node:22-alpine AS build`-Stufe davor.

FROM node:22-alpine

WORKDIR /app

# Keine Laufzeitabhängigkeiten — der Server kommt mit node:http aus.
COPY package.json ./
COPY core/ ./core/
COPY server/ ./server/
COPY public/ ./public/
# core/ wird zweimal gebraucht: vom Server und, unverändert, vom Browser.

ENV DATA_DIR=/data \
    OUT_DIR=/out \
    SHOP_DIR=/shop \
    PORT=8080 \
    NODE_ENV=production

EXPOSE 8080

# Nicht als root schreiben — /out gehört dem Benutzer node.
USER node

HEALTHCHECK --interval=30s --timeout=3s \
  CMD node -e "fetch('http://127.0.0.1:8080/api/session').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
