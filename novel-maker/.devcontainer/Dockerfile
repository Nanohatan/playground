FROM node:22-bookworm-slim AS codex
RUN npm install --global --prefix /opt/codex @openai/codex


FROM mcr.microsoft.com/devcontainers/python:1-3.12-bookworm
COPY --from=codex /usr/local/bin/node /opt/codex/bin/node
COPY --from=codex /opt/codex/ /opt/codex/
ENV PATH="/opt/codex/bin:${PATH}"
# The Python base image includes an unused Yarn repository with a stale signing key.
RUN rm -f /etc/apt/sources.list.d/yarn.list /etc/apt/sources.list.d/yarn.sources \
    && apt-get update && apt-get install -y --no-install-recommends bubblewrap \
    && rm -rf /var/lib/apt/lists/* && codex --version
COPY requirements.txt /tmp/novel-requirements.txt
RUN python -m venv /opt/novel && /opt/novel/bin/pip install --no-cache-dir -r /tmp/novel-requirements.txt
ENV PATH="/opt/novel/bin:${PATH}"
COPY colab-requirements.txt /tmp/colab-requirements.txt
RUN python -m venv /opt/colab \
    && /opt/colab/bin/pip install --no-cache-dir -r /tmp/colab-requirements.txt \
    && /opt/colab/bin/pip check \
    && ln -s /opt/colab/bin/colab /usr/local/bin/colab \
    && colab --help > /dev/null
USER vscode
RUN mkdir -m 700 /home/vscode/.codex
RUN curl -fsSL https://claude.ai/install.sh -o /tmp/install-claude.sh && bash /tmp/install-claude.sh
ENV PATH="/home/vscode/.local/bin:${PATH}"
