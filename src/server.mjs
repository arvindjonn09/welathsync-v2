import { resolve } from "node:path";
import { createPersistentBackendApp } from "./backend/app.mjs";
import { createHttpServer, createStaticServer } from "./api/http-server.mjs";

const frontendPort = Number(process.env.FRONTEND_PORT ?? 7000);
const backendPort = Number(process.env.BACKEND_PORT ?? 7001);
const app = await createPersistentBackendApp({
  emailSender: ({ to }) => {
    console.log(`Invite delivery queued for ${to}`);
  }
});

await seedDefaultRates(app.services.currency);

const publicDir = resolve("public");
const backendServer = createHttpServer({ services: app.services, publicDir });
const frontendServer = createStaticServer({ publicDir });

backendServer.listen(backendPort, () => {
  console.log(`Wealthsync backend API running at http://localhost:${backendPort}/api`);
});

frontendServer.listen(frontendPort, () => {
  console.log(`Wealthsync frontend running at http://localhost:${frontendPort}`);
});

async function seedDefaultRates(currency) {
  const effectiveAt = new Date("2026-04-17T00:00:00.000Z");
  for (const rate of [
    ["USD", "AUD", 1.5],
    ["EUR", "AUD", 1.65],
    ["INR", "AUD", 0.018],
    ["GBP", "AUD", 1.9]
  ]) {
    await currency.setRate({ baseCurrency: rate[0], quoteCurrency: rate[1], rate: rate[2], effectiveAt });
  }
}
