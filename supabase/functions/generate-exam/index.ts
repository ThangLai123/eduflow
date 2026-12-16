import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

// Historical route. Hybrid generation is handled by ai-teaching-assistant.
serve(() => Response.json({ success: false, errorCode: 'V1_AI_API_DEPRECATED' }, { status: 410 }));
