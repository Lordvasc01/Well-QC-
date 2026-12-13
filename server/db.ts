import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const dataDir = path.resolve(process.cwd(), "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, "wellqc.db");
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS well_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    well_label TEXT NOT NULL,
    raw_file_name TEXT NOT NULL,
    raw_mime TEXT NOT NULL,
    raw_data_b64 TEXT NOT NULL,
    cleaned_file_name TEXT NOT NULL,
    cleaned_xlsx_b64 TEXT NOT NULL,
    total_rows INTEGER NOT NULL,
    anomalies_count INTEGER NOT NULL,
    imputed_count INTEGER NOT NULL,
    completeness_pct REAL NOT NULL,
    snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_well_files_user ON well_files(user_id, updated_at DESC);
`);

export interface DbUser {
  id: number;
  username: string;
  password_hash: string;
  created_at: string;
}

export interface DbWellFileSummary {
  id: number;
  user_id: number;
  well_label: string;
  raw_file_name: string;
  cleaned_file_name: string;
  total_rows: number;
  anomalies_count: number;
  imputed_count: number;
  completeness_pct: number;
  created_at: string;
  updated_at: string;
}

export interface DbWellFileRow extends DbWellFileSummary {
  raw_mime: string;
  raw_data_b64: string;
  cleaned_xlsx_b64: string;
  snapshot_json: string;
}
