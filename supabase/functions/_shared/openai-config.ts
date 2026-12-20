/**
 * MizanAssess — OpenAI backend configuration
 *
 * SERVER-SIDE ONLY. Do not import this file into index.html/assets/js/app.js.
 *
 * Add the real OPENAI_API_KEY as a Supabase Edge Function Secret.
 * For local Edge Function development, copy openai-config.env.example to an
 * ignored local env file and insert the key there.
 */
// Legacy environment names are still present in some Supabase deployments.
// They have produced model_not_found from the OpenAI Responses API.
// Resolve only known obsolete IDs; preserve any other deliberately selected model.
export function resolveOpenAIModel(requested: string | null | undefined, fallback = "gpt-6.1-terra") {
  const value = (requested ?? "").trim() || fallback;
  const legacy: Record<string, string> = {
    "gpt-5-mini": "gpt-6.1-terra",
    "gpt-5.6-terra": "gpt-6.1-terra",
    "gpt-5.6-sol": "gpt-6.2-sol"
  };
  return legacy[value] || value;
}

export function getOpenAIConfig() {
  throw new Error('Paid AI is disabled in this development preview until budget and examiner-review tests pass.');
  // Provider configuration retained for a reviewed future enablement.
  const apiKey = Deno.env.get('OPENAI_API_KEY') ?? '';
  const model = resolveOpenAIModel(Deno.env.get('OPENAI_MODEL'));
  const baseUrl = Deno.env.get('OPENAI_BASE_URL') ?? 'https://api.openai.com/v1';

  if (!apiKey) {
    throw new Error('OPENAI_API_KEY is not configured in the Supabase Edge Function environment.');
  }

  return { apiKey, model, baseUrl };
}
