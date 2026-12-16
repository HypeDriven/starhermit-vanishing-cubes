import { DIRS, posKey, surfacePath } from '../rules/engine.js';
import { Rng } from '../rules/rng.js';

const starter = [
  { id: 'A', pos: [2, 0, 3], face: 4, dir: 0 },
  { id: 'B', pos: [3, 0, 2], face: 0, dir: 2 },
  { id: 'C', pos: [2, 3, 2], face: 2, dir: 5 },
  { id: 'D', pos: [-2, 0, 3], face: 4, dir: 1 },
  { id: 'E', pos: [-2, 0, -3], face: 5, dir: 1 },
  { id: 'F', pos: [-3, -2, 0], face: 1, dir: 3 },
  { id: 'G', pos: [0, -3, 0], face: 3, dir: 4 },
];

function foldCandidate(size, count, seed) {
  const rng = new Rng(seed);
  const slots = [];
  for (let face = 0; face < DIRS.length; face++) {
    const axis = face >> 1;
    for (let u = 1 - size; u < size; u += 2) {
      for (let v = 1 - size; v < size; v += 2) {
        const pos = [u, v];
        pos.splice(axis, 0, DIRS[face][axis] * size);
        slots.push({ pos, face });
      }
    }
  }
  const occ = new Map();
  const state = { surface: { size } };
  const cubes = [];
  // Reverse construction leaves a known legal sequence. Later tiles can
  // obstruct earlier ones, but removing in reverse insertion order clears it.
  for (const slot of rng.shuffle(slots)) {
    const choices = rng.shuffle([0, 1, 2, 3, 4, 5]).filter(dir => dir >> 1 !== slot.face >> 1);
    const dir = choices.find(candidate => !surfacePath(state, { ...slot, dir: candidate }, occ).blockedBy);
    if (dir == null) continue;
    const tile = { ...slot, id: `T${cubes.length + 1}`, dir };
    occ.set(posKey(tile.pos), tile);
    cubes.push(tile);
    if (cubes.length === count) break;
  }
  return cubes;
}

function foldLayout(size, count, seed) {
  let best = [];
  for (let attempt = 0; attempt < 24; attempt++) {
    const candidate = foldCandidate(size, count, `${seed}:${attempt}`);
    if (candidate.length === count && new Set(candidate.map(tile => tile.face)).size === 6) return candidate;
    if (candidate.length > best.length && new Set(candidate.map(tile => tile.face)).size === 6) best = candidate;
  }
  return best;
}

export const FOLDED_COUNT = 3;

export function foldedLevel(index = 0) {
  const n = Math.max(0, Math.min(FOLDED_COUNT - 1, index | 0));
  const size = n === 2 ? 4 : 3;
  const seed = `folded-${n + 1}`;
  const layout = n === 0 ? starter : foldLayout(size, n === 1 ? 23 : 43, seed);
  return {
    id: seed, seed, name: 'Folded Cube', version: 1,
    mechanics: [], surface: { size },
    cubes: layout.map(c => ({ ...c, pos: c.pos.slice(), kind: 'arrow' })),
    par: { taps: layout.length, rotations: Math.max(6, Math.floor(layout.length / 2)), timeMs: 15000 * layout.length },
  };
}
