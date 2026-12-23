FROM node:24-alpine
# for backup.sh
RUN apk add --no-cache sqlite zip
WORKDIR /app
COPY --chmod=644 package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --chmod=755 server.mjs ./
COPY --chmod=755 public ./public
RUN mkdir /data && chown node /data
ENV NODE_ENV=production DATA_DIR=/data
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
