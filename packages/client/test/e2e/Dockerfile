# Runs the e2e tests in a virtual display, so VS Code windows never take the focus of your desktop.
# From the repo root: pnpm test:e2e
FROM node:24-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb xauth php-cli \
      libasound2 libatk-bridge2.0-0 libatk1.0-0 libgbm1 libgtk-3-0 libnss3 libsecret-1-0 libxkbfile1 libxss1 \
    && rm -rf /var/lib/apt/lists/*
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/client/package.json packages/client/
RUN CI=true pnpm install --frozen-lockfile
COPY . .
CMD ["xvfb-run", "-a", "pnpm", "--filter", "twig-intellisense", "test:e2e"]
