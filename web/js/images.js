export function imageUrl(meta, id, size = 'thumb') {
  return (meta.imgPattern ?? '{base}/{size}/{id}.webp')
    .replace('{base}', meta.imgBase).replace('{size}', size).replace('{id}', id);
}

export const BUCKETS = 1024;
export const bucketPath = id => `/data/buckets/${id % BUCKETS}.json`;

// 专用后缀避免下载管理器接管 .bin 请求。无缩略图索引时兼容旧版取模包。
export const imagePackDir = size => `/img/packs/${size}`;
export const thumbnailPath = leader => `${imagePackDir('thumb')}/t${leader}.ygop`;
export function imagePackPath(id, size, thumbs) {
  if (size === 'thumb' && thumbs) return thumbnailPath(thumbs.get(id) ?? id);
  return `${imagePackDir(size)}/${id % (8 * BUCKETS)}.ygop`;
}

export function thumbnailIndex(groups) {
  const index = new Map();
  for (const group of groups) for (const id of group) index.set(id, group[0]);
  return index;
}

// 每条记录是小端 uint32 密码、uint32 字节数、原始 WebP。
export function extractWebP(buffer, id) {
  const view = new DataView(buffer);
  for (let offset = 0; offset + 8 <= view.byteLength;) {
    const key = view.getUint32(offset, true);
    const length = view.getUint32(offset + 4, true);
    offset += 8;
    if (length < 12 || offset + length > view.byteLength) throw new Error('卡图包长度异常');
    if (key === id) {
      if (view.getUint32(offset) !== 0x52494646 || view.getUint32(offset + 8) !== 0x57454250) {
        throw new Error('卡图格式异常');
      }
      return new Blob([new Uint8Array(buffer, offset, length)], { type: 'image/webp' });
    }
    offset += length;
  }
  throw new Error(`卡图包缺少 ${id}`);
}
