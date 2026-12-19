FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl git zstd libgmp10 libstdc++6 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -m -s /bin/bash lean

USER lean
ENV HOME=/home/lean
ENV PATH="/home/lean/.elan/bin:${PATH}"
WORKDIR /home/lean
ARG ELAN_VERSION=v4.5.0
RUN curl -fsSL "https://github.com/leanprover/elan/releases/download/${ELAN_VERSION}/elan-$(uname -m)-unknown-linux-gnu.tar.gz" -o elan.tar.gz \
    && tar -xzf elan.tar.gz \
    && ./elan-init -y --no-modify-path --default-toolchain none \
    && rm elan.tar.gz elan-init

COPY lean-toolchain /tmp/lean-toolchain
RUN elan toolchain install "$(cat /tmp/lean-toolchain)"
