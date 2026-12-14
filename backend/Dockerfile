# Stage 1: Build TypeScript + Prisma Client
FROM node:22-alpine AS builder
WORKDIR /app

RUN apk add --no-cache openssl

COPY backend/package*.json ./
RUN npm ci

COPY backend/prisma ./prisma
RUN npx prisma generate

COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

# Stage 2: Production runtime
FROM node:22-alpine AS runner
WORKDIR /app

RUN apk add --no-cache openssl

ENV NODE_ENV=production
ENV PORT=4020

COPY backend/package*.json ./
RUN npm ci --omit=dev && npm install tsx@^4.19.3

COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/dist ./dist
COPY deploy/scripts/backend-entrypoint.sh /usr/local/bin/backend-entrypoint.sh

RUN sed -i 's/\r$//' /usr/local/bin/backend-entrypoint.sh && chmod +x /usr/local/bin/backend-entrypoint.sh
RUN mkdir -p /app/storage/uploads

EXPOSE 4020

ENTRYPOINT ["/usr/local/bin/backend-entrypoint.sh"]
