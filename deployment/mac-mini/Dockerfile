FROM node:22-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS build
COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S wyx && adduser -S -G wyx wyx
COPY --from=build --chown=wyx:wyx /app/package.json /app/package-lock.json ./
COPY --from=build --chown=wyx:wyx /app/node_modules ./node_modules
COPY --from=build --chown=wyx:wyx /app/dist ./dist
COPY --from=build --chown=wyx:wyx /app/.openai ./.openai
USER wyx
EXPOSE 3000
CMD ["npm","run","start"]

