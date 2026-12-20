import { bucketPath } from '../../../web/js/images.js';
import { getOfficial } from '../../lib/official.js';
import { json } from '../../lib/response.js';

export async function onRequestGet({ params, env, request }) {
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return json({ error: '无效的卡片密码' }, { status: 400 });
  }

  const card = await env.DB.prepare(
    'SELECT id, cid, name, name_sc, name_ja, name_en, name_ko, names_all, type_bits, errata_count, has_script FROM cards WHERE id = ?1',
  ).bind(id).first();
  if (!card) return json({ error: '没有这张卡' }, { status: 404 });

  const asset = path => env.ASSETS.fetch(new Request(new URL(path, request.url)));
  let response = await asset(`/data/cards/${id}.json`);
  const bundled = response.status === 404;
  if (bundled) response = await asset(bucketPath(id));
  const data = response.ok ? await response.json() : null;
  const detail = bundled ? data?.[id] : data;
  if (!detail) return json({ error: '卡片数据缺失' }, { status: 500 });

  const official = card.cid ? await getOfficial(env.DB, card.cid) : { firstReleases: { ocg: null, tcg: null } };
  return json({ ...detail, ...card, official });
}
