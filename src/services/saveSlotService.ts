import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { SeasonStateSchema } from '../types/schemas';
import {
  estimateUtf8ByteSize,
  extractSaveSlotMetadata,
  isSaveSlotId,
  MAX_SAFE_PAYLOAD_BYTES,
  normalizeFirestoreTimestamp,
  SAVE_SLOT_IDS,
  SAVE_SLOT_SCHEMA_VERSION,
  SaveSlotIdSchema,
  SaveSlotMetadataSchema,
  SaveSlotPayloadSchema,
  SLOT_ID_TO_NUMBER,
  stripUndefinedDeep,
  type SaveSlotId,
  type SaveSlotMetadata,
  type SaveSlotSummary,
} from '../types/saveSlot';
import type { SeasonState } from '../types/tournament';
import { requireFirebaseDb } from './firebase';

export interface LoadedSaveSlot {
  readonly metadata: SaveSlotMetadata;
  readonly seasonState: SeasonState;
}

function readFirestoreErrorCode(error: unknown): string | null {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code;
  }
  return null;
}

export function mapFirestoreErrorMessage(error: unknown): string {
  const code = readFirestoreErrorCode(error);
  switch (code) {
    case 'permission-denied':
      return 'Akses Cloud Firestore ditolak. Pastikan Anda sudah login dan rules sudah ter-deploy.';
    case 'unauthenticated':
      return 'Sesi akun berakhir. Silakan masuk kembali dengan Google.';
    case 'unavailable':
      return 'Layanan Cloud Firestore tidak terjangkau. Periksa koneksi internet Anda.';
    case 'not-found':
      return 'Data slot penyimpanan tidak ditemukan di Cloud Firestore.';
    case 'resource-exhausted':
      return 'Kuota baca/tulis Firestore sedang tercapai.';
    default:
      return error instanceof Error && error.message
        ? error.message
        : 'Terjadi kesalahan saat mengakses Cloud Firestore.';
  }
}

export function assertValidSlotId(slotId: string): SaveSlotId {
  const parsed = SaveSlotIdSchema.safeParse(slotId);
  if (!parsed.success) {
    throw new Error(
      `slotId "${slotId}" tidak valid. Hanya diizinkan: slot_1, slot_2, atau slot_3.`,
    );
  }
  return parsed.data;
}

function parseSlotMetadataDoc(
  slotId: SaveSlotId,
  rawData: Record<string, unknown>,
): SaveSlotMetadata | null {
  const parsed = SaveSlotMetadataSchema.safeParse({
    ...rawData,
    slotId,
    updatedAt: normalizeFirestoreTimestamp(rawData.updatedAt),
  });
  return parsed.success ? parsed.data : null;
}

export async function listUserSlots(uid: string): Promise<readonly SaveSlotSummary[]> {
  const db = requireFirebaseDb();
  const slotsCollection = collection(db, 'users', uid, 'saveSlots');
  const snapshot = await getDocs(slotsCollection);

  const byId = new Map<SaveSlotId, SaveSlotMetadata>();
  for (const docSnap of snapshot.docs) {
    if (!isSaveSlotId(docSnap.id)) {
      continue;
    }
    const parsed = parseSlotMetadataDoc(
      docSnap.id,
      docSnap.data({ serverTimestamps: 'estimate' }),
    );
    if (parsed) {
      byId.set(docSnap.id, parsed);
    }
  }

  return SAVE_SLOT_IDS.map((slotId): SaveSlotSummary => {
    const metadata = byId.get(slotId);
    if (!metadata) {
      return {
        slotId,
        slotNumber: SLOT_ID_TO_NUMBER[slotId],
        status: 'empty',
        metadata: null,
      };
    }
    return {
      slotId,
      slotNumber: SLOT_ID_TO_NUMBER[slotId],
      status: 'occupied',
      metadata,
    };
  });
}

export async function loadSlot(uid: string, slotId: SaveSlotId): Promise<LoadedSaveSlot> {
  const validSlotId = assertValidSlotId(slotId);
  const db = requireFirebaseDb();

  const metadataRef = doc(db, 'users', uid, 'saveSlots', validSlotId);
  const payloadRef = doc(db, 'users', uid, 'saveSlots', validSlotId, 'payload', 'state');

  const [metadataSnap, payloadSnap] = await Promise.all([
    getDoc(metadataRef),
    getDoc(payloadRef),
  ]);

  if (!metadataSnap.exists()) {
    throw new Error(`Metadata slot ${validSlotId} tidak ditemukan di Cloud Firestore.`);
  }
  if (!payloadSnap.exists()) {
    throw new Error(`Payload SeasonState untuk ${validSlotId} tidak ditemukan di Cloud Firestore.`);
  }

  const rawMetadata = metadataSnap.data({ serverTimestamps: 'estimate' });
  const metadata = SaveSlotMetadataSchema.parse({
    ...rawMetadata,
    slotId: validSlotId,
    updatedAt: normalizeFirestoreTimestamp(rawMetadata.updatedAt),
  });

  const rawPayload = payloadSnap.data({ serverTimestamps: 'estimate' });
  const payload = SaveSlotPayloadSchema.parse({
    ...rawPayload,
    updatedAt: normalizeFirestoreTimestamp(rawPayload.updatedAt, metadata.updatedAt),
  });

  return { metadata, seasonState: payload.seasonState };
}

export async function saveSlot(
  uid: string,
  slotId: SaveSlotId,
  seasonState: SeasonState,
  seasonName?: string,
): Promise<SaveSlotMetadata> {
  const validSlotId = assertValidSlotId(slotId);
  const db = requireFirebaseDb();

  const resolvedName = (
    seasonName ?? `Championship 2026 — Slot ${SLOT_ID_TO_NUMBER[validSlotId]}`
  ).trim();
  if (resolvedName.length < 1 || resolvedName.length > 80) {
    throw new Error('Nama musim harus antara 1 sampai 80 karakter.');
  }

  const validatedState = SeasonStateSchema.parse(seasonState);
  const sanitizedState = stripUndefinedDeep(validatedState);
  const payloadBytes = estimateUtf8ByteSize(sanitizedState);
  if (payloadBytes > MAX_SAFE_PAYLOAD_BYTES) {
    throw new Error(
      `Ukuran data musim (${payloadBytes} byte) melebihi batas aman Firestore (${MAX_SAFE_PAYLOAD_BYTES} byte).`,
    );
  }

  const metadata = extractSaveSlotMetadata(
    validSlotId,
    resolvedName,
    sanitizedState,
    new Date().toISOString(),
  );

  const metadataRef = doc(db, 'users', uid, 'saveSlots', validSlotId);
  const payloadRef = doc(db, 'users', uid, 'saveSlots', validSlotId, 'payload', 'state');

  const batch = writeBatch(db);
  // Key dokumen metadata harus cocok persis dengan `hasOnly` di firestore.rules
  batch.set(metadataRef, {
    slotNumber: metadata.slotNumber,
    seasonName: metadata.seasonName,
    seasonId: metadata.seasonId,
    currentStage: metadata.currentStage,
    completedRaces: metadata.completedRaces,
    totalRaces: metadata.totalRaces,
    champion: metadata.champion,
    schemaVersion: SAVE_SLOT_SCHEMA_VERSION,
    updatedAt: serverTimestamp(),
  });
  batch.set(payloadRef, {
    schemaVersion: SAVE_SLOT_SCHEMA_VERSION,
    seasonState: sanitizedState,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  return metadata;
}

export async function deleteSlot(uid: string, slotId: SaveSlotId): Promise<void> {
  const validSlotId = assertValidSlotId(slotId);
  const db = requireFirebaseDb();

  const metadataRef = doc(db, 'users', uid, 'saveSlots', validSlotId);
  const payloadRef = doc(db, 'users', uid, 'saveSlots', validSlotId, 'payload', 'state');

  const batch = writeBatch(db);
  batch.delete(payloadRef);
  batch.delete(metadataRef);
  await batch.commit();
}
