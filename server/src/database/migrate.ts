import { ConfigService } from '../config/config.service.ts';
import { PostgresClient } from './postgres.client.ts';

const config = new ConfigService(process.env, { validateRequired: false }).get();
if (!config.databaseUrl) {
  throw new Error('DATABASE_URL is required to run migrations.');
}

const postgres = new PostgresClient(config.databaseUrl);
try {
  const applied = await postgres.migrate();
  console.log(applied.length > 0 ? `Applied migrations: ${applied.join(', ')}` : 'Database migrations are current.');
} finally {
  await postgres.close();
}
