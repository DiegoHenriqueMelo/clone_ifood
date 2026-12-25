import { buildApp } from "./app.js";

const app = buildApp();
const port = 3000;

await app.listen({ port: port });

console.log(`Subiu na porta http://localhost:${port}`);
