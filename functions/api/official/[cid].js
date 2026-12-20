import { getOfficial } from '../../lib/official.js';
import { json } from '../../lib/response.js';

export async function onRequestGet({ params, env }) {
  const cid = Number(params.cid);
  if (!Number.isSafeInteger(cid) || cid <= 0) {
    return json({ error: '无效的 cid' }, { status: 400 });
  }

  const known = await env.DB.prepare('SELECT id FROM cards WHERE cid=? LIMIT 1').bind(cid).first();
  if (!known) return json({ error: '未知的 cid' }, { status: 404 });
  const data = await getOfficial(env.DB, cid);
  const failed = data.firstReleases.ocg?.error || data.firstReleases.tcg?.error;
  return json(data, { cache: failed ? 'no-store' : 'public, max-age=300' });
}
