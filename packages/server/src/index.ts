import { createServer } from './server.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

async function main(): Promise<void> {
  const { app, store } = await createServer();

  const shutdown = async () => {
    await app.close();
    await store.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await app.listen({ port: PORT, host: HOST });
  console.log(`[n8n-manager-folder] Folder Service listening on http://${HOST}:${PORT}`);
}

main().catch((err) => {
  console.error('[n8n-manager-folder] Fatal startup error:', err);
  process.exit(1);
});
