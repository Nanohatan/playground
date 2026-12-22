FROM node:22-bookworm-slim AS codex
RUN npm install --global --prefix /opt/codex @openai/codex


FROM mcr.microsoft.com/devcontainers/python:1-3.12-bookworm
COPY --from=codex /usr/local/bin/node /opt/codex/bin/node
COPY --from=codex /opt/codex/ /opt/codex/
ENV PATH="/opt/codex/bin:${PATH}"
RUN apt-get update && apt-get install -y --no-install-recommends bubblewrap \
    && rm -rf /var/lib/apt/lists/* && codex --version
COPY requirements.txt /tmp/novel-requirements.txt
RUN python -m venv /opt/novel && /opt/novel/bin/pip install --no-cache-dir -r /tmp/novel-requirements.txt
ENV PATH="/opt/novel/bin:${PATH}"
USER vscode
RUN mkdir -m 700 /home/vscode/.codex
RUN curl -fsSL https://claude.ai/install.sh -o /tmp/install-claude.sh && bash /tmp/install-claude.sh
ENV PATH="/home/vscode/.local/bin:${PATH}"
