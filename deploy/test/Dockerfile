# Where the deploy tests run: the tools a server has (bash, git, Docker's
# client), those of GitHub's runner that deploy/github.sh needs (curl, jq, ssh)
# with an SSH server to answer it, and Node for the tests. It drives the host's
# Docker.
FROM docker:29.10.2-cli@sha256:cc8dfc3346c62e18fef4a763004e6a4a09edbe23c2796b5a531bc416fea27439 AS docker

# Same Node as the app (Dockerfile).
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates curl git jq openssh-client openssh-server \
  && rm -rf /var/lib/apt/lists/*
COPY --from=docker /usr/local/bin/docker /usr/local/bin/
COPY --from=docker /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/
