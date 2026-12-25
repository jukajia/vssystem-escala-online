import { webhookHandler } from '../_shared/asaas.mjs';
Deno.serve(webhookHandler(Deno.env.toObject()));
