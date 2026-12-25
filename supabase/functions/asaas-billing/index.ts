import { billingHandler } from '../_shared/asaas.mjs';
Deno.serve(billingHandler(Deno.env.toObject()));
