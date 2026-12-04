# RicedOS v2: one container serves the desktop, the Debian files and the network relay.
# Linux itself runs in the visitor's browser; this server only serves files and relays TCP/UDP.
#
#   docker build -t ricedos . && docker run -p 8080:8080 -e RICEDOS_ALLOWED_HOSTS=localhost ricedos

# 1. Debian root: download WebVM's Debian 10 i386 ext2 image and unpack it into the
#    content-addressed 9p tree (same steps as `npm run rootfs:prepare`).
FROM alpine:3.19 AS rootfs
ARG DEBIAN_EXT2_URL=https://github.com/leaningtech/webvm/releases/download/ext2_image/debian_mini_20230519_5022088024.ext2
RUN apk add --no-cache python3 e2fsprogs-extra curl
WORKDIR /tools
COPY tools/vendor/ /tools/vendor/
COPY tools/guest/ /tools/guest/
COPY tools/prepare-rootfs.sh /tools/prepare-rootfs.sh
RUN curl -fL --retry 3 -o /disk.ext2 "$DEBIAN_EXT2_URL" \
 && mkdir -p /output \
 && sh /tools/prepare-rootfs.sh \
 && rm -rf /disk.ext2 /tree

# 2. Build the desktop. Vite copies public/ (including debian-9p) into dist/.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
COPY --from=rootfs /output/ /app/public/debian-9p/
RUN npm run build

# 3. Runtime: Node, the server, `ws`, and the built site.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/ ./server/
COPY --from=build /app/dist/ ./dist/
EXPOSE 8080
# Railway sets PORT and RAILWAY_PUBLIC_DOMAIN. The relay accepts only that Host.
CMD ["sh", "-c", "RICEDOS_ALLOWED_HOSTS=\"${RICEDOS_ALLOWED_HOSTS:-$RAILWAY_PUBLIC_DOMAIN}\" exec node server/serve.mjs"]
