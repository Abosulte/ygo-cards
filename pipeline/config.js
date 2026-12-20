import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

const env = (name, fallback) => process.env[name] ?? fallback;

export const paths = {
  root,
  cdb: env('YGO_CDB_ROOT', `${root}../repos/ygopro-database`),
  arts: env('YGO_ARTS_ROOT', `${root}../repos/hd-arts/arts`),
  scripts: env('YGO_SCRIPTS_ROOT', `${root}../repos/upstream-scripts`),
  cardAssets: env('YGO_CARD_ASSETS', `${root}../repos/yugioh-card/src/assets/yugioh-card`),
  raw: `${root}out/raw`,
  dist: `${root}out/dist`,
  manual: `${root}data`,
};

/** 脚本在 GitHub 上的原链接（展示时保留出处，GPL-2.0）。 */
export const SCRIPT_REPO = env('YGO_SCRIPT_REPO', 'https://github.com/Fluorohydride/ygopro-scripts');

/** 站点对外的三个基地址，写进 meta.json，前端据此拼接资源地址。 */
export const site = {
  apiBase: env('YGO_API_BASE', '/api'),
  dataBase: env('YGO_DATA_BASE', '/data'),
  imgBase: env('YGO_IMG_BASE', '/img').replace(/\/+$/, ''),
  imgPattern: env('YGO_IMG_PATTERN', '{base}/{size}/{id}.webp'),
};
