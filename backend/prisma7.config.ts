import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // Client generation does not need a live database. Migration commands do,
  // and must be given Neon’s direct (non-pooled) connection string.
  datasource: {
    url: process.env.DIRECT_URL ?? '',
  },
});
