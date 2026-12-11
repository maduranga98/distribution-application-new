import { writeBatch, type WriteBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { BATCH_WRITE_LIMIT, chunkByWrites } from '../lib/productImport';

export type Progress = {
  batch: number;
  batches: number;
  rowsDone: number;
  rowsTotal: number;
};

/** A commit failed part way: earlier batches were saved. */
export class PartialWriteError extends Error {
  readonly rowsDone: number;
  readonly rowsTotal: number;
  constructor(rowsDone: number, rowsTotal: number, cause: unknown) {
    super('Write stopped part way', { cause });
    this.name = 'PartialWriteError';
    this.rowsDone = rowsDone;
    this.rowsTotal = rowsTotal;
  }
}

/**
 * Writes `items` in batches of at most 400 writes each (Firestore allows 500).
 * `write` adds one item's documents to the batch and `writesOf` says how many
 * writes that is. A failure after the first batch throws PartialWriteError;
 * batches already committed stay saved.
 */
export async function commitInChunks<T>(params: {
  items: readonly T[];
  writesOf: (item: T) => number;
  write: (batch: WriteBatch, item: T) => void;
  onProgress?: (progress: Progress) => void;
  limit?: number;
}): Promise<void> {
  const { items, writesOf, write, onProgress, limit = BATCH_WRITE_LIMIT } = params;
  const batches = chunkByWrites(items, writesOf, limit);
  let rowsDone = 0;
  for (const [index, chunk] of batches.entries()) {
    onProgress?.({ batch: index + 1, batches: batches.length, rowsDone, rowsTotal: items.length });
    const batch = writeBatch(db);
    for (const item of chunk) write(batch, item);
    try {
      await batch.commit();
    } catch (error) {
      throw rowsDone > 0 ? new PartialWriteError(rowsDone, items.length, error) : error;
    }
    rowsDone += chunk.length;
  }
  onProgress?.({
    batch: batches.length,
    batches: batches.length,
    rowsDone,
    rowsTotal: items.length,
  });
}
