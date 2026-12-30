import type { AuthSession } from "@/lib/types/auth.types";
import type { Bill } from "./bill";
import type { BillItemSelections, ImportChoices, Review } from "./bill-import";
import type { PartyRecord } from "./bill-match";
import type { ChargeInput } from "./extra-charges";

export type BillDraft = {
  id: string;
  scope: string;
  revision: string;
  updatedAt: number;
  file: File;
  additionalFiles?: File[];
  fromCamera: boolean;
  bill?: Bill;
  selectedParty?: PartyRecord;
  selectedItems: BillItemSelections;
  stockPlace?: number | null;
  review?: Review;
  choices?: ImportChoices;
  chargeInputs: Record<number, ChargeInput>;
  companyConfirmed: boolean;
  status: "draft" | "ready" | "posting";
  issue?: string;
};

export function billDraftScope(session: AuthSession | null, type: number) {
  if (!session?.company || session.user?.user_ID == null) return null;
  return JSON.stringify([session.company.id, session.company.shortCode, session.user.user_ID, type]);
}

const storeName = "drafts";

export function newBillDraftKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function openDrafts(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") throw new Error("This browser does not support saved bill drafts.");
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("bay53-bill-drafts", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: ["scope", "id"] }).createIndex("scope", "scope");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Could not open saved drafts. Check your browser storage settings."));
  });
}

async function withDrafts<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, done: (value: T) => void, fail: (error: Error) => void) => void) {
  const db = await openDrafts();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      let value: T;
      let problem: Error | undefined;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(problem ?? new Error(tx.error?.name === "QuotaExceededError"
        ? "Browser storage is full. Delete unused drafts or free up space and try again."
        : "Could not update saved drafts. Check your browser storage settings and try again."));
      run(tx.objectStore(storeName), (result) => { value = result; }, (error) => {
        problem = error;
        tx.abort();
      });
    });
  } finally {
    db.close();
  }
}

export async function listBillDrafts(scope: string) {
  const drafts = await withDrafts<BillDraft[]>("readonly", (store, done) => {
    const request = store.index("scope").getAll(scope);
    request.onsuccess = () => done(request.result);
  });
  return drafts.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function countBillDrafts(scope: string) {
  return withDrafts<number>("readonly", (store, done) => {
    const request = store.index("scope").count(scope);
    request.onsuccess = () => done(request.result);
  });
}

function changeDraft(draft: Pick<BillDraft, "id" | "scope">, expected: string | undefined, next?: BillDraft) {
  return withDrafts<void>("readwrite", (store, done, fail) => {
    const key = [draft.scope, draft.id];
    const existing = store.get(key);
    existing.onsuccess = () => {
      if (existing.result?.revision !== expected) {
        fail(new Error("This draft changed in another tab. Reopen Drafts to see the latest version."));
        return;
      }
      if (next) store.put(next);
      else store.delete(key);
      done();
    };
  });
}

export function saveBillDraft(draft: BillDraft, expected?: string) {
  return changeDraft(draft, expected, draft);
}

export function removeBillDraft(draft: BillDraft) {
  return changeDraft(draft, draft.revision);
}
