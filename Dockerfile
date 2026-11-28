FROM node:24-alpine AS build
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build"
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build
RUN npm prune --omit=dev

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
RUN apk add --no-cache openssl
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --chown=app:app package.json prisma.config.ts ./
COPY --chown=app:app prisma ./prisma
USER app
EXPOSE 3000
CMD ["node", "dist/main.js"]
