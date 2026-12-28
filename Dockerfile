FROM node:22-alpine AS client-build
WORKDIR /app
COPY package*.json ./
COPY client/package*.json ./client/
COPY server/package*.json ./server/
RUN npm ci --workspace=client
COPY client ./client
RUN npm run build --workspace=client

FROM node:22-alpine AS server-build
WORKDIR /app
COPY package*.json ./
COPY server/package*.json ./server/
RUN npm ci --workspace=server
COPY server ./server
RUN npm run build --workspace=server

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S darasa && adduser -S darasa -G darasa
COPY --from=server-build --chown=darasa:darasa /app/server ./server
COPY --from=client-build --chown=darasa:darasa /app/client/dist ./client/dist
COPY --from=server-build --chown=darasa:darasa /app/node_modules ./node_modules
USER darasa
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/dist/main.js"]
