/*
 * MizanAssess data-service frontend configuration
 *
 * Add ONLY the two public Supabase values below.
 * These values are permitted in a browser application.
 *
 * NEVER add:
 *   - sb_secret_... keys
 *   - service_role keys
 *   - OPENAI_API_KEY
 */
window.MAM_CONFIG = Object.freeze({
  SUPABASE_URL: window.MIZAN_RUNTIME_CONFIG?.SUPABASE_URL || '',
  SUPABASE_PUBLISHABLE_KEY: window.MIZAN_RUNTIME_CONFIG?.SUPABASE_PUBLISHABLE_KEY || '',
  USE_SUPABASE_AUTH: true
});

(function initialiseSupabaseClient() {
  const cfg = window.MAM_CONFIG || {};
  const url = (cfg.SUPABASE_URL || '').trim();
  const key = (cfg.SUPABASE_PUBLISHABLE_KEY || '').trim();

  const configured = Boolean(
    url && key &&
    !url.startsWith('PASTE_') &&
    !key.startsWith('PASTE_')
  );

  window.MAM_SUPABASE_CONFIGURED = configured;
  window.MAM_SUPABASE_STATUS = configured ? 'checking' : 'not-configured';

  if (!configured) {
    window.supabaseClient = null;
    return;
  }

  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    window.supabaseClient = null;
    window.MAM_SUPABASE_STATUS = 'sdk-error';
    return;
  }

  window.supabaseClient = window.supabase.createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });
})();
