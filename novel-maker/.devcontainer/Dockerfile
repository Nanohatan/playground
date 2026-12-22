FROM mcr.microsoft.com/devcontainers/python:1-3.12-bookworm
COPY requirements.txt /tmp/novel-requirements.txt
RUN python -m venv /opt/novel && /opt/novel/bin/pip install --no-cache-dir -r /tmp/novel-requirements.txt
ENV PATH="/opt/novel/bin:${PATH}"
USER vscode
RUN curl -fsSL https://claude.ai/install.sh -o /tmp/install-claude.sh && bash /tmp/install-claude.sh
ENV PATH="/home/vscode/.local/bin:${PATH}"
