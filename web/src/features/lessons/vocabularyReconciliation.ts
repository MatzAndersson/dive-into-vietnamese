import type { Recording } from "./audioRecorder";
import { isVocabularyId, validateVocabularyJson } from "./lessonJsonValidation.ts";
import type { VocabularyItem } from "./types";

export type PreparedVocabulary = VocabularyItem & { id: string };
const slots = [
  { slot: "word", text: "vietnamese", url: "audioUrl" },
  { slot: "example", text: "vietnameseExample", url: "exampleAudioUrl" },
] as const;

type Target = {
  vocabularyId: string;
  slot: typeof slots[number]["slot"];
  spokenText: string;
};

export type AcceptedDraft = Target & { kind: "draft"; clip: Recording };
export type UploadedReference = Target & { kind: "uploaded"; url: string };
type Pending = AcceptedDraft | UploadedReference;
type Reference = Pending | (Target & { kind: "published" | "unresolved"; url: string });
type Warning = {
  code: "ambiguous" | "changed-id" | "removed" | "spoken-text-changed" | "unresolved";
  vocabularyId: string;
  slot?: Target["slot"];
};

export interface VocabularyReconciliation {
  entries: PreparedVocabulary[];
  recordings: Pending[];
  displaced: Reference[];
  warnings: Warning[];
  errors: { code: "invalid-json" | "id-generation"; message: string }[];
}

function same(a: string, b: string) {
  return a.normalize("NFC") === b.normalize("NFC");
}

function confidence(a: VocabularyItem, b: VocabularyItem) {
  const word = same(a.vietnamese, b.vietnamese);
  const example = same(a.vietnameseExample, b.vietnameseExample);
  const translations = same(a.english, b.english) && same(a.englishExample, b.englishExample);
  if (word && example && translations) return "exact";
  if ((word && example) || (translations && (word || example))) return "context";
}

function matchEntries(previous: readonly PreparedVocabulary[], rows: VocabularyItem[]) {
  const available = new Set(previous);
  const matches = new Map<VocabularyItem, PreparedVocabulary>();
  const ambiguous = new Set<VocabularyItem>();
  const byId = new Map(previous.map(item => [item.id.toLowerCase(), item]));

  for (const row of rows) {
    const existing = row.id && byId.get(row.id.toLowerCase());
    if (existing) {
      matches.set(row, existing);
      available.delete(existing);
    }
  }

  // Decide a whole pass before consuming candidates so input order cannot break ties.
  for (const level of ["exact", "context"]) {
    const candidates = new Map<VocabularyItem, PreparedVocabulary[]>();
    const claims = new Map<PreparedVocabulary, number>();
    for (const row of rows) {
      if (matches.has(row) || ambiguous.has(row)) continue;
      const options = [...available].filter(old => confidence(row, old) === level);
      if (!options.length) continue;
      candidates.set(row, options);
      for (const old of options) claims.set(old, (claims.get(old) ?? 0) + 1);
    }
    for (const [row, options] of candidates) {
      // An unfamiliar explicit ID can contest a match but cannot inherit it.
      if (!row.id && options.length === 1 && claims.get(options[0]) === 1) matches.set(row, options[0]);
      else ambiguous.add(row);
      // Even contested exact matches must stay unavailable to weaker fallbacks.
      for (const old of options) available.delete(old);
    }
  }
  return { matches, ambiguous };
}

function allocateId(used: Set<string>, generate: () => string) {
  // Bound retries for faulty injected generators.
  for (let attempt = 0; attempt <= used.size; attempt++) {
    const id = generate();
    if (isVocabularyId(id) && !used.has(id.toLowerCase())) {
      used.add(id.toLowerCase());
      return id;
    }
  }
  throw new Error("Unable to generate a unique vocabulary UUID.");
}

function reconcileAudio(
  result: VocabularyReconciliation,
  previous: readonly PreparedVocabulary[],
  matches: Map<VocabularyItem, PreparedVocabulary>,
  pending: readonly Pending[],
  uncertain: Set<string>,
) {
  const retained = new Map<string, PreparedVocabulary>();
  const knownUrls = new Set(previous.flatMap(item => slots.map(({ url }) => item[url])));
  for (const recording of pending) {
    if (recording.kind === "uploaded") knownUrls.add(recording.url);
  }

  for (const entry of result.entries) {
    const old = matches.get(entry);
    if (old) retained.set(old.id.toLowerCase(), entry);
    for (const { slot, text, url } of slots) {
      const pasted = entry[url];
      const changed = old && !same(old[text], entry[text]);
      const published = old?.[url];
      // An empty slot on a matched row may have been cleared by an earlier paste.
      // Only the existing published URL is trusted without a recording snapshot.
      if (pasted && pasted !== published &&
          (old || uncertain.has(entry.id) || knownUrls.has(pasted))) {
        result.warnings.push({ code: "unresolved", vocabularyId: entry.id, slot });
        if (!knownUrls.has(pasted)) {
          result.displaced.push({ kind: "unresolved", vocabularyId: entry.id, slot, spokenText: entry[text], url: pasted });
        }
        delete entry[url];
      }
      if (changed) delete entry[url];
      else if (published) entry[url] = published;
    }
  }

  for (const old of previous) {
    const entry = retained.get(old.id.toLowerCase());
    for (const { slot, text, url } of slots) {
      const published = old[url];
      if (!published || (entry && same(old[text], entry[text]))) continue;
      result.displaced.push({ kind: "published", vocabularyId: old.id, spokenText: old[text], slot, url: published });
      result.warnings.push({ code: entry ? "spoken-text-changed" : "removed", vocabularyId: old.id, slot });
    }
  }

  for (const recording of pending) {
    const { vocabularyId, slot, spokenText } = recording;
    const entry = retained.get(vocabularyId.toLowerCase());
    const text = slot === "word" ? "vietnamese" : "vietnameseExample";
    if (entry && same(entry[text], spokenText)) result.recordings.push(recording);
    else {
      result.displaced.push(recording);
      result.warnings.push({ code: entry ? "spoken-text-changed" : "unresolved", vocabularyId, slot });
    }
  }
}

// Prepare legacy JSON with an empty previous snapshot. Serialize only result.entries.
export function reconcileVocabulary(
  previous: readonly PreparedVocabulary[],
  json: string,
  pending: readonly Pending[],
  generateId: () => string = () => crypto.randomUUID(),
): VocabularyReconciliation {
  const result: VocabularyReconciliation = {
    entries: [], recordings: [], displaced: [], warnings: [], errors: [],
  };
  let code: "invalid-json" | "id-generation" = "invalid-json";
  try {
    if (!validateVocabularyJson(json)) throw new Error("Expected a vocabulary array.");
    const rows: VocabularyItem[] = JSON.parse(json);
    const { matches, ambiguous } = matchEntries(previous, rows);
    const used = new Set(previous.map(item => item.id.toLowerCase()));
    for (const row of rows) if (row.id) used.add(row.id.toLowerCase());
    for (const recording of pending) used.add(recording.vocabularyId.toLowerCase());

    code = "id-generation";
    const uncertain = new Set<string>();
    for (const row of rows) {
      const old = matches.get(row);
      const id = old?.id ?? row.id ?? allocateId(used, generateId);
      if (ambiguous.has(row)) {
        uncertain.add(id);
        result.warnings.push({ code: row.id ? "changed-id" : "ambiguous", vocabularyId: id });
      }
      result.entries.push(Object.assign(row, { id }));
    }
    reconcileAudio(result, previous, matches, pending, uncertain);
    return result;
  } catch (error) {
    return {
      entries: [...previous], recordings: [...pending], displaced: [], warnings: [],
      errors: [{ code, message: error instanceof Error ? error.message : String(error) }],
    };
  }
}
