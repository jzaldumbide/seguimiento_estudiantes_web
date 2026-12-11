import { JsonStore } from './json_store.js';
import { PostgresStore } from './postgres_store.js';

export async function createStore(config) {
  const store = config.databaseUrl
    ? new PostgresStore(config.databaseUrl)
    : new JsonStore(config.dataFilePath);
  await store.init();
  return store;
}
