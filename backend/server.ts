/** Runs the Halo API on your own computer. Start it with `npm run dev:api` from the project root. */
import { existsSync } from 'node:fs';
import { createApp } from '../server/app.js';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const port = Number(process.env.PORT) || 3001;
createApp().listen(port, () => { console.log(`Halo API running on http://localhost:${port}`); });
