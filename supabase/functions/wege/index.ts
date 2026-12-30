// Zwischenstelle für Routen und Adressen: Die App fragt hier, der Schlüssel für openrouteservice bleibt auf dem Server.
// Einrichtung: README, „Routen und Adressen“.
import { createHandler } from './handler.js';

export default {
  fetch: createHandler({
    key: Deno.env.get('ORS_KEY') ?? '',
    appKeys: Object.values(JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}')) as string[],
  }),
};
