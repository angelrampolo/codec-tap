FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY --chown=node:node study ./study
COPY scripts ./scripts
COPY --chown=node:node audio ./audio
# Códec propio para la vista "Comprime tu audio": Python + PyTorch (solo CPU) + el modelo (codec/modelo, codec/postfiltro)
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip \
 && rm -rf /var/lib/apt/lists/* \
 && pip3 install --no-cache-dir --break-system-packages --only-binary=:all: \
      --extra-index-url https://download.pytorch.org/whl/cpu "torch==2.16.0+cpu" numpy \
 && python3 -c "import torch, numpy; print('torch', torch.__version__, 'numpy', numpy.__version__)"
COPY --chown=node:node codec ./codec
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.mjs"]
