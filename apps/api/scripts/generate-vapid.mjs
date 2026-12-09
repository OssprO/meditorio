// Prints a new VAPID key pair and an action-token secret, as .env lines (PLAN.md §2.1).
// Run it once, on your computer: `pnpm vapid:generate`. Paste the lines into the VPS's
// /opt/meditorio/.env and keep a copy off the VPS. A new pair drops every phone's
// subscription, so do not regenerate it for an existing deployment.
import { randomBytes } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';

const { publicKey, privateKey } = generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log(`ACTION_TOKEN_SECRET=${randomBytes(48).toString('base64')}`);
