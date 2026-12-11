import { createWebServer } from './app.js';
import { loadWebConfig } from './config.js';

async function main(): Promise<void> {
    const config = loadWebConfig();
    const { app, authStatus } = await createWebServer({
        config,
        logger: false,
        watchCatalog: true,
    });

    const shutdown = async (signal: string) => {
        console.log(`\nReceived ${signal} — shutting down Human Hub Research Library server...`);
        await app.close();
        process.exit(0);
    };

    process.once('SIGINT', () => void shutdown('SIGINT'));
    process.once('SIGTERM', () => void shutdown('SIGTERM'));

    await app.listen({ host: config.host, port: config.port });

    console.log(`\nHuman Hub Research Library Web Server running at http://${config.host}:${config.port}`);
    console.log(
        `Basic Auth : ${config.authEnabled ? `ENABLED (user=${config.authUser})` : 'DISABLED'}`,
    );
    console.log(`Catalog    : ${config.app.catalogPath}`);
    console.log(`Papers dir : ${config.app.papersDir}`);
    const authSnap = authStatus.getSnapshot();
    console.log(
        `CUHK Auth  : ${authSnap.authStateExists ? 'state file found (click refresh in UI to verify)' : 'not configured (Free Open-Access mode ready)'}\n`,
    );
}

main().catch((err) => {
    console.error('Failed to start web server:', err);
    process.exit(1);
});
