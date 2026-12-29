# Dev and CI image.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0

RUN corepack enable

# Where the compose mounts the images' volume, which takes this owner.
RUN install --directory --owner=node --group=node /data/images

USER node
WORKDIR /app

# Fetch the pnpm version that package.json pins, and its native binary, so
# containers start offline.
COPY --chown=node:node package.json ./
RUN corepack install && pnpm --version
