import type { User } from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "./firebase";
import { handleFirestoreError, OperationType } from "./firestoreErrors";
import type { HistoryItemSummary } from "../components/HistoryView";
import type { WellMatrixMeta } from "../types/well";

const CHUNK_SIZE = 600_000;
const MAX_CHUNKS_PER_KIND = 50; // Up to ~30 MB per payload kind

function splitPayloadChunks(text: string): string[] {
  if (!text) return [];
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += CHUNK_SIZE) {
    chunks.push(text.slice(i, i + CHUNK_SIZE));
  }
  if (chunks.length > MAX_CHUNKS_PER_KIND) {
    throw new Error("Fichier trop volumineux (limite ~25 Mo par fichier).");
  }
  return chunks;
}

function generateWellFileId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `wf_${ts}_${rand}`;
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === "object" && "seconds" in val) {
    const sec = Number((val as { seconds: unknown }).seconds);
    if (Number.isFinite(sec)) return new Date(sec * 1000).toISOString();
  }
  return new Date().toISOString();
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, "users", user.uid);
  const displayName = (user.displayName?.trim() || user.email?.trim() || "Ingénieur").slice(0, 120);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
}

export async function listWellHistory(uid: string): Promise<HistoryItemSummary[]> {
  const path = "wellFiles";
  try {
    const q = query(collection(db, path), where("ownerId", "==", uid), limit(100));
    const snap = await getDocs(q);

    const items: HistoryItemSummary[] = snap.docs.map((d) => {
      const data = d.data();
      const matrixMeta: WellMatrixMeta = {
        fileFormat:
          data.fileFormat === "las" || data.fileFormat === "csv" ? data.fileFormat : "xlsx",
        indexType: data.indexType === "depth" ? "depth" : "time",
        formation: typeof data.formation === "string" && data.formation ? data.formation : undefined,
        curves: Array.isArray(data.curvesMeta) ? data.curvesMeta : [],
      };
      return {
        id: d.id,
        user_id: uid,
        well_label: String(data.wellLabel ?? ""),
        raw_file_name: String(data.rawFileName ?? ""),
        cleaned_file_name: String(data.cleanedFileName ?? ""),
        total_rows: Number(data.totalRows ?? 0),
        anomalies_count: Number(data.anomaliesCount ?? 0),
        imputed_count: Number(data.imputedCount ?? 0),
        completeness_pct: Number(data.completenessPct ?? 100),
        matrix_meta_json: JSON.stringify(matrixMeta),
        created_at: tsToIso(data.createdAt),
        updated_at: tsToIso(data.updatedAt),
      };
    });

    items.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface SaveWellFirestoreInput {
  uid: string;
  historyId: string | null;
  wellLabel: string;
  rawFileName: string;
  rawMime: string;
  rawDataB64: string;
  cleanedFileName: string;
  cleanedXlsxB64: string;
  totalRows: number;
  anomaliesCount: number;
  imputedCount: number;
  completenessPct: number;
  snapshotJson: string;
  matrixMeta: WellMatrixMeta;
}

export async function saveWellToFirestore(input: SaveWellFirestoreInput): Promise<string> {
  const isUpdate = Boolean(input.historyId);
  const wellFileId = input.historyId || generateWellFileId();
  const wellPath = `wellFiles/${wellFileId}`;
  const chunksColPath = `wellFiles/${wellFileId}/chunks`;
  const wellRef = doc(db, "wellFiles", wellFileId);

  const rawChunks = splitPayloadChunks(input.rawDataB64);
  const cleanedChunks = splitPayloadChunks(input.cleanedXlsxB64);
  const snapshotChunks = splitPayloadChunks(input.snapshotJson);

  const safeCurvesMeta = input.matrixMeta.curves.slice(0, 60).map((c) => ({
    name: String(c.name).slice(0, 64),
    standardMnemonic: String(c.standardMnemonic ?? c.name).slice(0, 32),
    role: String(c.role).slice(0, 32),
    unit: String(c.unit ?? "").slice(0, 32),
    completenessPct: Math.max(0, Math.min(100, Number(c.completenessPct) || 0)),
    qualityScorePct: Math.max(0, Math.min(100, Number(c.qualityScorePct ?? 100) || 0)),
    defects: Math.max(0, Math.round(Number(c.defects) || 0)),
    imputedCount: Math.max(0, Math.round(Number(c.imputedCount) || 0)),
  }));

  const safePayload = {
    ownerId: input.uid,
    wellLabel: (input.wellLabel.trim() || "Puits").slice(0, 120),
    rawFileName: (input.rawFileName.trim() || "well.xlsx").slice(0, 160),
    rawMime: (input.rawMime.trim() || "application/octet-stream").slice(0, 150),
    cleanedFileName: (input.cleanedFileName.trim() || "well_cleaned.xlsx").slice(0, 160),
    totalRows: Math.max(0, Math.min(1_000_000, Math.round(input.totalRows))),
    anomaliesCount: Math.max(0, Math.min(10_000_000, Math.round(input.anomaliesCount))),
    imputedCount: Math.max(0, Math.min(10_000_000, Math.round(input.imputedCount))),
    completenessPct: Math.max(0, Math.min(100, Number(input.completenessPct) || 0)),
    fileFormat: input.matrixMeta.fileFormat,
    indexType: input.matrixMeta.indexType,
    formation: (input.matrixMeta.formation ?? "").slice(0, 120),
    curvesMeta: safeCurvesMeta,
    chunkCountRaw: rawChunks.length,
    chunkCountCleaned: cleanedChunks.length,
    chunkCountSnapshot: snapshotChunks.length,
  };

  let existingChunkDocs: Array<{ ref: ReturnType<typeof doc> }> = [];
  if (isUpdate) {
    try {
      const existingSnap = await getDocs(
        query(collection(db, chunksColPath), where("ownerId", "==", input.uid), limit(200))
      );
      existingChunkDocs = existingSnap.docs.map((d) => ({ ref: d.ref }));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, chunksColPath);
    }
  }

  const revision = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const newChunkRecords: Array<{ id: string; kind: "raw" | "cleaned" | "snapshot"; index: number; payload: string }> = [
    ...rawChunks.map((payload, index) => ({ id: `${revision}_raw_${index}`, kind: "raw" as const, index, payload })),
    ...cleanedChunks.map((payload, index) => ({
      id: `${revision}_cleaned_${index}`,
      kind: "cleaned" as const,
      index,
      payload,
    })),
    ...snapshotChunks.map((payload, index) => ({
      id: `${revision}_snapshot_${index}`,
      kind: "snapshot" as const,
      index,
      payload,
    })),
  ];

  const totalOps = 1 + existingChunkDocs.length + newChunkRecords.length;

  try {
    if (totalOps <= 450) {
      const batch = writeBatch(db);
      if (isUpdate) {
        batch.update(wellRef, { ...safePayload, updatedAt: serverTimestamp() });
      } else {
        batch.set(wellRef, { ...safePayload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const oldDoc of existingChunkDocs) {
        batch.delete(oldDoc.ref);
      }
      for (const ch of newChunkRecords) {
        batch.set(doc(db, chunksColPath, ch.id), {
          ownerId: input.uid,
          kind: ch.kind,
          chunkIndex: ch.index,
          payload: ch.payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } else {
      // Multi-batch commit for very large multi-megabyte files: commit parent first, then chunk writes/deletes
      const parentBatch = writeBatch(db);
      if (isUpdate) {
        parentBatch.update(wellRef, { ...safePayload, updatedAt: serverTimestamp() });
      } else {
        parentBatch.set(wellRef, {
          ...safePayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await parentBatch.commit();

      const allChunkOps: Array<() => void> = [];
      let currentBatch = writeBatch(db);
      let opCount = 0;

      const flushIfNeeded = async () => {
        if (opCount >= 400) {
          await currentBatch.commit();
          currentBatch = writeBatch(db);
          opCount = 0;
        }
      };

      for (const oldDoc of existingChunkDocs) {
        currentBatch.delete(oldDoc.ref);
        opCount++;
        await flushIfNeeded();
      }
      for (const ch of newChunkRecords) {
        currentBatch.set(doc(db, chunksColPath, ch.id), {
          ownerId: input.uid,
          kind: ch.kind,
          chunkIndex: ch.index,
          payload: ch.payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount++;
        await flushIfNeeded();
      }
      if (opCount > 0) {
        await currentBatch.commit();
      }
      void allChunkOps;
    }

    return wellFileId;
  } catch (error) {
    handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, wellPath);
  }
}

export async function loadWellSnapshotFromFirestore(
  uid: string,
  wellFileId: string
): Promise<{
  rawMime: string;
  rawDataB64: string;
  snapshot: Record<string, unknown>;
} | null> {
  const wellPath = `wellFiles/${wellFileId}`;
  const chunksPath = `wellFiles/${wellFileId}/chunks`;

  let wellSnap;
  try {
    wellSnap = await getDoc(doc(db, "wellFiles", wellFileId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, wellPath);
  }

  if (!wellSnap.exists()) return null;
  const wellData = wellSnap.data();

  let chunkSnap;
  try {
    chunkSnap = await getDocs(
      query(collection(db, chunksPath), where("ownerId", "==", uid), limit(200))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chunksPath);
  }

  const rawList: Array<{ idx: number; payload: string }> = [];
  const snapshotList: Array<{ idx: number; payload: string }> = [];

  for (const d of chunkSnap.docs) {
    const cd = d.data();
    const item = { idx: Number(cd.chunkIndex ?? 0), payload: String(cd.payload ?? "") };
    if (cd.kind === "raw") rawList.push(item);
    else if (cd.kind === "snapshot") snapshotList.push(item);
  }

  rawList.sort((a, b) => a.idx - b.idx);
  snapshotList.sort((a, b) => a.idx - b.idx);

  const rawDataB64 = rawList.map((c) => c.payload).join("");
  const snapshotJson = snapshotList.map((c) => c.payload).join("");

  return {
    rawMime: String(wellData.rawMime ?? "application/octet-stream"),
    rawDataB64,
    snapshot: snapshotJson ? (JSON.parse(snapshotJson) as Record<string, unknown>) : {},
  };
}

export async function downloadWellFileFromFirestore(
  uid: string,
  wellFileId: string,
  kind: "raw" | "cleaned",
  fallbackFileName: string
): Promise<void> {
  const wellPath = `wellFiles/${wellFileId}`;
  const chunksPath = `wellFiles/${wellFileId}/chunks`;

  let wellSnap;
  try {
    wellSnap = await getDoc(doc(db, "wellFiles", wellFileId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, wellPath);
  }

  if (!wellSnap.exists()) {
    throw new Error("Fichier introuvable dans votre historique.");
  }
  const wellData = wellSnap.data();

  let chunkSnap;
  try {
    chunkSnap = await getDocs(
      query(collection(db, chunksPath), where("ownerId", "==", uid), limit(200))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chunksPath);
  }

  const parts = chunkSnap.docs
    .map((d) => d.data())
    .filter((cd) => cd.kind === kind)
    .map((cd) => ({ idx: Number(cd.chunkIndex ?? 0), payload: String(cd.payload ?? "") }))
    .sort((a, b) => a.idx - b.idx);

  const b64 = parts.map((p) => p.payload).join("");
  if (!b64) {
    throw new Error("Contenu du fichier introuvable.");
  }

  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const mime =
    kind === "raw"
      ? String(wellData.rawMime ?? "application/octet-stream")
      : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const fileName =
    (kind === "raw" ? String(wellData.rawFileName ?? "") : String(wellData.cleanedFileName ?? "")) ||
    fallbackFileName;

  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function deleteWellFromFirestore(uid: string, wellFileId: string): Promise<void> {
  const wellPath = `wellFiles/${wellFileId}`;
  const chunksPath = `wellFiles/${wellFileId}/chunks`;

  let chunkSnap;
  try {
    chunkSnap = await getDocs(
      query(collection(db, chunksPath), where("ownerId", "==", uid), limit(200))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chunksPath);
  }

  try {
    const batch = writeBatch(db);
    for (const d of chunkSnap.docs) {
      batch.delete(d.ref);
    }
    batch.delete(doc(db, "wellFiles", wellFileId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, wellPath);
  }
}
