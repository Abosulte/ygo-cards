import { join } from 'node:path';
import { paths } from './config.js';
import { loadSnapshot, saveSnapshot } from './lib/snapshot.js';
import { updateHistory } from './lib/changelog.js';

const meta = await loadSnapshot(join(paths.dist, 'meta.json'));
const state = await loadSnapshot(join(paths.root, 'out/build-state.json'));
const prev = await loadSnapshot(join(paths.root, 'out/changelog.prev.json')) ?? [];
const entries = updateHistory(prev, meta, state?.cdb);
await saveSnapshot(join(paths.dist, 'changelog.json'), {
  site: '连锁兔', updatedAt: entries[0].date, entries,
});
await saveSnapshot(join(paths.root, 'out/changelog.next.json'), entries);
console.log(`[changelog] 共 ${entries.length} 条，最新 ${entries[0].date}`);
