// Run locally after configuring a dedicated assessment project.
// Only a publicly distributable browser key may enter the generated output.
import fs from 'node:fs';
const url = new URL(process.env.MIZAN_SUPABASE_URL || 'http://127.0.0.1:54321');
const key = process.env.MIZAN_SUPABASE_PUBLISHABLE_KEY || '';
const local = url.protocol === 'http:' && ['127.0.0.1','localhost'].includes(url.hostname);
const hosted = url.protocol === 'https:' && /^[a-z0-9]+\.supabase\.co$/.test(url.hostname) && !url.port;
if ((!local && !hosted) || url.username || url.password || url.search || url.hash || url.pathname !== '/')
  throw new Error('Use an independent HTTPS Supabase project origin or the local CLI origin.');
let anon = false;
try { anon = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon'; } catch {}
if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key) && !anon)
  throw new Error('A publishable key (or legacy anon key) is required; never use a service role key.');
fs.writeFileSync('assets/js/runtime-config.js', 'window.MIZAN_RUNTIME_CONFIG = Object.freeze('+JSON.stringify({SUPABASE_URL:url.origin,SUPABASE_PUBLISHABLE_KEY:key,MOCK_AI_ENABLED:local&&process.env.MIZAN_AI_MODE==="mock"})+');\n');
const config = JSON.parse(fs.readFileSync('vercel.json','utf8'));
const csp = config.headers[0].headers.find(h => h.key === 'Content-Security-Policy');
csp.value = csp.value.replace(/connect-src [^;]+;/, "connect-src 'self' "+url.origin+' '+url.origin.replace(/^http/,'ws')+';');
fs.writeFileSync('vercel.json',JSON.stringify(config,null,2)+'\n');
console.log('Generated browser configuration for the selected independent project.');
