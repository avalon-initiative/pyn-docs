# syntax=docker/dockerfile:1.7
# The docs site: serves the last good builds from /data and rebuilds changed product versions in the same process.
# Build: docker build --secret id=npm_token,env=NODE_AUTH_TOKEN . (a token with read:packages for the component library).
ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# The token is a BuildKit secret, so it never lands in a layer.
RUN --mount=type=secret,id=npm_token,required=true \
    NODE_AUTH_TOKEN="$(cat /run/secrets/npm_token)" npm ci --no-audit --no-fund \
    && rm -rf /root/.npm

FROM ${NODE_IMAGE}
ARG REVISION=unknown
LABEL org.opencontainers.image.title="pyn-docs" \
      org.opencontainers.image.source="https://github.com/avalon-initiative/pyn-docs" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.revision="${REVISION}"
RUN apk add --no-cache git tini \
    && mkdir /data && chown node:node /data
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json sources.yml ./
COPY nav ./nav
COPY scripts ./scripts
COPY site ./site
COPY .vitepress ./.vitepress
# Everything written at runtime goes to /data (builds, git cache, state) or /tmp, so the root filesystem can be read-only.
ENV NODE_ENV=production \
    HOME=/tmp \
    PYN_DOCS_DATA=/data \
    PYN_DOCS_HOST=0.0.0.0 \
    PYN_DOCS_PORT=8080
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "scripts/serve.mjs", "--refresh"]
