import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Member,
  OfflineQueuedSession,
  SavingsCategory,
  SavingsGroup,
  SavingsTransaction,
  SystemSettings,
  WeeklySession,
} from '../types/sacco.ts';

export interface SaccoLocalSnapshot {
  uid: string;
  syncedAt: string;
  settings: SystemSettings | null;
  groups: SavingsGroup[];
  members: Member[];
  categories: SavingsCategory[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
}

interface SaccoOfflineDB extends DBSchema {
  snapshots: {
    key: string;
    value: SaccoLocalSnapshot;
  };
  syncQueue: {
    key: string;
    value: OfflineQueuedSession & { ownerUid: string };
  };
}

let dbPromise: Promise<IDBPDatabase<SaccoOfflineDB>> | null = null;

function getOfflineDb() {
  if (!dbPromise) {
    dbPromise = openDB<SaccoOfflineDB>('sacco-ledger-offline-v1', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('snapshots')) {
          db.createObjectStore('snapshots', { keyPath: 'uid' });
        }
        if (!db.objectStoreNames.contains('syncQueue')) {
          db.createObjectStore('syncQueue', { keyPath: 'localId' });
        }
      },
    });
  }
  return dbPromise;
}

export async function saveLocalSnapshot(snapshot: SaccoLocalSnapshot): Promise<void> {
  try {
    const db = await getOfflineDb();
    await db.put('snapshots', snapshot);
  } catch {
    // Ignore IndexedDB errors when storage is restricted
  }
}

export async function loadLocalSnapshot(uid: string): Promise<SaccoLocalSnapshot | undefined> {
  try {
    const db = await getOfflineDb();
    return await db.get('snapshots', uid);
  } catch {
    return undefined;
  }
}

export async function enqueueOfflineSession(
  ownerUid: string,
  item: OfflineQueuedSession
): Promise<void> {
  const db = await getOfflineDb();
  await db.put('syncQueue', { ...item, ownerUid });
}

export async function getQueuedSessions(ownerUid: string): Promise<OfflineQueuedSession[]> {
  try {
    const db = await getOfflineDb();
    const all = await db.getAll('syncQueue');
    return all.filter((item) => item.ownerUid === ownerUid);
  } catch {
    return [];
  }
}

export async function removeQueuedSession(localId: string): Promise<void> {
  try {
    const db = await getOfflineDb();
    await db.delete('syncQueue', localId);
  } catch {
    // Ignore cleanup errors
  }
}

export async function clearOfflineStorageForUser(uid: string): Promise<void> {
  try {
    const db = await getOfflineDb();
    await db.delete('snapshots', uid);
    const all = await db.getAll('syncQueue');
    for (const item of all) {
      if (item.ownerUid === uid) {
        await db.delete('syncQueue', item.localId);
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}
