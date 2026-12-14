#!/bin/sh
set -eu

if [ -z "${DATABASE_URL:-}" ] && [ -n "${DB_HOST:-}" ]; then
  DATABASE_URL="$(node -e 'const user=encodeURIComponent(process.env.DB_USER||""); const pass=encodeURIComponent(process.env.DB_PASSWORD||""); const host=process.env.DB_HOST; const port=process.env.DB_PORT||"5432"; const name=process.env.DB_NAME||"sieora"; process.stdout.write(`postgresql://${user}:${pass}@${host}:${port}/${name}?schema=public`);')"
  export DATABASE_URL
fi

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL is not set. Provide it, or set DB_HOST, DB_USER, and DB_PASSWORD." >&2
  exit 1
fi

mode="${1:-web}"
case "$mode" in
  web)
    npx prisma db push
    exec npm start
    ;;
  worker)
    exec npx tsx scripts/worker.ts
    ;;
  seed)
    exec npx tsx prisma/seed.ts
    ;;
  *)
    exec "$@"
    ;;
esac
