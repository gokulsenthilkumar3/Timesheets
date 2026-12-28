# The Timesheets website. Build from the repository root: docker build -t timesheets .
FROM node:24-slim AS build
WORKDIR /src/app
COPY app/package.json app/package-lock.json ./
# --ignore-scripts: skips downloading the Electron program, which the website does not need
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY docs /src/docs
COPY app ./
RUN npm run web:build

FROM node:24-slim
ENV NODE_ENV=production TIMESHEETS_DATA=/data PORT=8080
COPY --from=build /src/app/dist/web /srv/web
COPY --from=build /src/app/dist/server /srv/server
EXPOSE 8080
# The mounted disk belongs to root at first: hand it to the unprivileged user, then run as that user.
CMD ["sh", "-c", "mkdir -p /data && chown -R node:node /data && exec setpriv --reuid=node --regid=node --init-groups node /srv/server/index.mjs"]
