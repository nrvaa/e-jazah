# syntax=docker/dockerfile:1.7
# Image "deployer": compile kontrak saat build; saat run hanya menjalankan skrip ethers
# (tanpa Hardhat) sehingga bisa berjalan dengan root filesystem read-only dan tanpa internet.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY hardhat.config.js ./
COPY contracts ./contracts
RUN npx hardhat compile
# Runtime hanya butuh ethers (versi sama dengan yang dipakai Hardhat).
WORKDIR /out
RUN echo '{"name":"deployer","private":true,"overrides":{"ws":"^8.23.0"}}' > package.json \
 && npm install --omit=dev --no-audit --no-fund "ethers@$(node -p "require('/app/node_modules/ethers/package.json').version")"

FROM node:22-alpine AS runtime
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* \
 && mkdir -p /deployments && chown 1000:1000 /deployments
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /app/artifacts/contracts/IjazahRegistry.sol ./artifacts/contracts/IjazahRegistry.sol
COPY scripts/deploy.js ./scripts/deploy.js
USER 1000
ENV RPC_URL=http://chain:8545 \
    DEPLOYMENT_FILE=/deployments/localchain.json
# Job sekali jalan (bukan service), jadi healthcheck tidak relevan.
HEALTHCHECK NONE
CMD ["node", "scripts/deploy.js"]
