FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
ENV DATABASE_URL="postgresql://build:build@localhost:5432/sieora?schema=public"
RUN npm ci
COPY . .
# Production image talks to RDS Postgres. Local dev and CI keep provider = "sqlite" in the source tree.
RUN sed -i 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma \
  && npx prisma generate \
  && npm run build
ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000
RUN chmod +x scripts/docker-entrypoint.sh
ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
CMD ["web"]
