# syntax=docker/dockerfile:1.7
# Node blockchain lokal (Anvil) untuk simulasi. State disimpan di /data agar persisten.
FROM ghcr.io/foundry-rs/foundry:stable AS runtime
# Patch paket OS base image (Trivy menemukan CVE HIGH yang sudah ada perbaikannya).
USER root
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /data \
 && chown 1000:1000 /data
USER 1000
EXPOSE 8545
VOLUME ["/data"]
HEALTHCHECK --interval=5s --timeout=3s --retries=20 CMD ["cast", "block-number", "--rpc-url", "http://127.0.0.1:8545"]
ENTRYPOINT ["anvil"]
CMD ["--host=0.0.0.0", "--chain-id=31337", "--block-time=2", "--state=/data/anvil-state.json", "--state-interval=5"]
