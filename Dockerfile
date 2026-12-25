FROM node:26-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir /data && chown node:node /data
COPY collector/ collector/
COPY scripts/ scripts/
RUN npm run build:collectors
COPY src/ src/
COPY public/ public/
COPY pricing/ pricing/
ENV HOST=0.0.0.0 PORT=8086 DATABASE_PATH=/data/dashboard.sqlite
VOLUME ["/data"]
EXPOSE 8086
USER node
CMD ["node", "src/index.ts"]
