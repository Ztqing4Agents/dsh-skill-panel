/**
 * Bounded concurrency that preserves input order.
 *
 * Every fan-out in this plugin is bounded: package files, category counts, icon
 * lookups, the skills scan, the file listing of a skill directory. One implementation
 * keeps the bound honest, so the constant next to each caller is the only thing that
 * decides how hard the disk or an upstream is hit.
 */

/**
 * Run tasks with a fixed number of workers, in order, and collect the results.
 *
 * Returns values in the order of `items`, not in completion order: `results[index]` is
 * whatever `task(item, index)` resolved to. One task throwing rejects the whole call
 * with that error; the workers stop pulling new items, while any task already running
 * is left to settle on its own. The result array is pre-sized, so a hole (an item that
 * never ran because a sibling rejected) stays `undefined` rather than shifting later
 * positions.
 * @template T, R
 * @param {T[]} items - one argument per task.
 * @param {number} limit - worker count; clamped to at least one and at most `items.length`.
 * @param {(item: T, index: number) => Promise<R>|R} task - work for one item.
 * @returns {Promise<R[]>} results in input order.
 */
export async function mapLimit(items, limit, task) {
  const list = Array.isArray(items) ? items : [];
  const results = new Array(list.length);
  let next = 0;
  const run = async () => {
    for (;;) {
      const index = next;
      if (index >= list.length) return;
      next += 1;
      results[index] = await task(list[index], index);
    }
  };
  const workers = Math.max(1, Math.min(limit, list.length));
  await Promise.all(Array.from({ length: workers }, run));
  return results;
}
