// After every ingest: publish the finished story pool to Workers KV, so readers are served from it and never touch Supabase for story content.
// That protects the free 5 GB Supabase transfer allowance and the Worker's 10 ms CPU limit (the Worker streams the text; it does not build it).
// Optional: with no KV namespace configured this exits quietly and the site keeps working through its edge cache.
// Needs: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN (with "Workers KV Storage: Edit"), CLOUDFLARE_KV_NAMESPACE_ID.
import { pathToFileURL } from 'node:url';
import { buildPoolBody, buildBriefPoolBody } from '../worker/src/briefing.js';

export async function publishArtifacts(env, fetchImpl = fetch) {
  const account = env.CLOUDFLARE_ACCOUNT_ID, namespace = env.CLOUDFLARE_KV_NAMESPACE_ID, token = env.CLOUDFLARE_API_TOKEN;
  if (!account || !namespace || !token) return { skipped: 'CLOUDFLARE_KV_NAMESPACE_ID is not set, so readers use the edge cache instead' };
  const put = async (key, body) => {
    // expiration_ttl: if the ingest ever stops for two days the published copy disappears and the Worker falls back to building from Supabase.
    const res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${account}/storage/kv/namespaces/${namespace}/values/${encodeURIComponent(key)}?expiration_ttl=172800`,
      { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'text/plain' }, body });
    if (!res.ok) throw new Error(`KV write for ${key} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  };
  const pool = await buildPoolBody(env, 'lite');
  if (!pool.cache) throw new Error('The story pool is empty, so nothing was published (the previous copy stays).');
  const brief = await buildBriefPoolBody(env);
  if (!brief.cache) throw new Error('The brief pool is empty, so nothing was published (the previous copy stays).');
  await put('pool:lite', pool.body);
  await put('pool:pro', pool.body.replace('{"plan":"lite"', '{"plan":"pro"'));
  await put('briefpool', brief.body);
  return { published: { 'pool:lite': pool.body.length, 'pool:pro': pool.body.length, briefpool: brief.body.length } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  publishArtifacts(process.env).then((r) => console.log(JSON.stringify(r))).catch((error) => { console.error(error.message || error); process.exit(1); });
}
