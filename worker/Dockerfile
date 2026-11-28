# Oracle's Always Free Ampere A1 is arm64 (PRD 2.1). Cross-building from an x86 dev
# box needs `--platform linux/arm64`; building on the instance itself needs nothing.
FROM oven/bun:1.3.5-alpine

# git is the entire point of this container. ca-certificates so the HTTPS clone can
# verify github.com. zip packages download-mode rewrites.
RUN apk add --no-cache git ca-certificates zip

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY env.js ballast.js ./
COPY src ./src

# Clones land here. docker-compose mounts a named volume at this path; a fresh named
# volume inherits ownership from the image, which is why the chown has to happen at
# build time rather than being left to the volume.
ENV GIT_WORK_ROOT=/var/tmp/gitready
RUN mkdir -p /var/tmp/gitready && chown -R bun:bun /var/tmp/gitready /app

USER bun
EXPOSE 8080

CMD ["bun", "src/server.js"]
