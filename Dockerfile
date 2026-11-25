# agy-web — one web UI for every ACP coding agent.
#   docker build -t agy-web .                                   # OpenCode only (default)
#   docker build -t agy-web --build-arg AGENTS="opencode-ai @google/gemini-cli @qwen-code/qwen-code @zed-industries/claude-code-acp @zed-industries/codex-acp" .
#   docker run -d -p 4097:4097 -e AGY_WEB_PASSWORD=change-me -v agyweb-home:/home/node -v $PWD:/workspace agy-web
FROM node:22-bookworm-slim

# python3 → real PTY terminals (server/pty-bridge.py); git → review panel; uv → python MCP servers (optional)
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 git ca-certificates curl bash procps \
 && rm -rf /var/lib/apt/lists/*

# Agents to bake into the image (npm packages). Antigravity (agy) is installed separately if you need it.
ARG AGENTS="opencode-ai"
RUN if [ -n "$AGENTS" ]; then npm install -g $AGENTS && npm cache clean --force; fi

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY public ./public
COPY bin ./bin
COPY scripts ./scripts

ENV NODE_ENV=production \
    AGY_WEB_HOST=0.0.0.0 \
    AGY_WEB_PORT=4097 \
    AGY_WEB_DATA=/home/node/.local/share/agy-web \
    SHELL=/bin/bash

RUN mkdir -p /workspace /home/node/.local/share/agy-web && chown -R node:node /workspace /home/node
USER node
WORKDIR /workspace
# /home/node keeps agent logins/config (opencode auth, gemini oauth, …) and agy-web state
VOLUME ["/home/node", "/workspace"]
EXPOSE 4097
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.AGY_WEB_PORT||4097)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "/app/server/index.js", "--dir", "/workspace"]
