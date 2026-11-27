# Der Shop als eigenes Abbild (Konzept 9.1).
#
# Es enthält nichts aus `server/` und nichts aus `public/` — was hier
# hineinkopiert wird, ist die ganze Kopplung: drei Dateien aus `core/`,
# alle drei reine Funktionen ohne Dateizugriff. Wer diesen Dienst wegwirft,
# wirft nichts weg, was die Erfassung braucht.
#
# Gebaut wird aus dem Wurzelverzeichnis:
#   docker build -f shop/Dockerfile .

FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY core/shop.js core/avatar.js core/points.js ./core/
COPY shop/ ./shop/

ENV LEDGER_DIR=/ledger \
    SHOP_DIR=/shop \
    PORT=8081 \
    NODE_ENV=production

EXPOSE 8081

# /shop gehört dem Benutzer node — /ledger wird nur gelesen.
USER node

HEALTHCHECK --interval=30s --timeout=3s \
  CMD node -e "fetch('http://127.0.0.1:8081/api/bestand').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "shop/server.js"]
