import assert from "node:assert/strict";
import { test } from "node:test";
import { reconcileVocabulary } from "../src/features/lessons/vocabularyReconciliation.ts";

const uuid = n => `abcdef00-0000-4000-8000-${String(n).padStart(12, "0")}`;
const avocado = { vietnamese: "bơ", english: "avocado", vietnameseExample: "Ăn quả bơ.", englishExample: "Eat an avocado." };
const butter = { vietnamese: "bơ", english: "butter", vietnameseExample: "Phết bơ.", englishExample: "Spread butter." };
const first = Object.freeze({ ...avocado, id: uuid(1), audioUrl: "https://a.test/1", exampleAudioUrl: "https://a.test/ex" });
const second = { ...butter, id: uuid(2), audioUrl: "https://a.test/2" };
const draft = Object.freeze({ kind: "draft", vocabularyId: first.id, slot: "word", spokenText: "bơ",
  clip: { blob: new Blob(["clip"]), contentType: "audio/webm", extension: ".webm" } });
const upload = { kind: "uploaded", vocabularyId: first.id, slot: "example", spokenText: first.vietnameseExample, url: "https://a.test/new" };

function edit(previous, rows, recordings = []) {
  let n = 0;
  return reconcileVocabulary(previous, JSON.stringify(rows), recordings, () => uuid(++n));
}

test("legacy IDs survive serialization with opaque metadata and Vietnamese text", () => {
  const rows = [{ ...avocado, extra: { note: "quả" }, audioUrl: first.audioUrl }, butter];
  const { entries } = edit([], rows);
  assert.deepEqual(entries, rows.map((row, i) => ({ ...row, id: uuid(i + 1) })));
  assert.deepEqual(edit(entries, entries).entries, entries);
  assert.equal(new Set(reconcileVocabulary([], JSON.stringify(rows), []).entries.map(e => e.id)).size, 2);
});

test("reordered meanings and translation edits retain published audio separately from replacements", () => {
  const translated = { ...avocado, english: "pear fruit", englishExample: "Try it." };
  const result = edit([first, second], [butter, translated], [draft, upload]);
  assert.deepEqual(result.entries, [second, { ...first, ...translated }]);
  assert.deepEqual(result.recordings, [draft, upload]);
  assert.deepEqual(result.displaced, []);
  assert.deepEqual(edit(result.entries, result.entries).entries, result.entries);
});

test("explicit IDs reserve matches before insertions and removed IDs are never recycled", () => {
  const result = edit([first, second], [avocado, { ...avocado, id: first.id.toUpperCase() }]);
  assert.equal(result.entries[0].id, uuid(3));
  assert.equal(result.entries[0].audioUrl, undefined);
  assert.deepEqual(result.entries[1], first);
  assert.equal(result.displaced[0].url, second.audioUrl);
});

test("exact translations disambiguate identical spoken pairs before looser matches", () => {
  const other = { ...first, english: "other", id: second.id, audioUrl: second.audioUrl };
  const result = edit([first, other], [{ ...avocado, english: "edited" }, avocado]);
  assert.deepEqual(result.entries.map(e => e.id), [other.id, first.id]);
});

test("ambiguous matches in either direction and changed IDs quarantine copied audio", () => {
  for (const [previous, rows, code] of [
    [[first], [avocado, { ...avocado, audioUrl: first.audioUrl }], "ambiguous"],
    [[first, { ...avocado, id: second.id }], [avocado], "ambiguous"],
    [[first], [{ ...first, id: second.id }], "changed-id"],
  ]) {
    const result = edit(previous, rows, [draft]);
    assert.ok(result.warnings.some(w => w.code === code));
    assert.ok(result.entries.every(e => e.id !== first.id && !e.audioUrl && !e.exampleAudioUrl));
    assert.ok(result.displaced.includes(draft));
    assert.equal(result.displaced.length, 3);
  }
});

test("a changed ID competes with an ID-less copy without transferring the original audio", () => {
  const result = edit([first], [{ ...avocado, id: second.id }, avocado], [draft]);
  assert.ok(result.entries.every(e => !e.audioUrl && e.id !== first.id));
  assert.ok(result.displaced.includes(draft));
});

test("conflicting pasted URLs remain unresolved alongside the original published reference", () => {
  const result = edit([first], [{ ...first, audioUrl: second.audioUrl }], [draft]);
  assert.deepEqual(result.entries, [first]);
  assert.deepEqual(result.recordings, [draft]);
  assert.equal(result.displaced[0].url, second.audioUrl);
});

test("a broken UUID source cannot overwrite a valid snapshot", () => {
  const result = reconcileVocabulary([first], JSON.stringify([butter]), [draft], () => first.id);
  assert.equal(result.errors[0].code, "id-generation");
  assert.deepEqual(result.entries, [first]);
  assert.deepEqual(result.recordings, [draft]);
});

test("word alone cannot transfer identity or a pasted URL", () => {
  const result = edit([first], [{ ...butter, audioUrl: first.audioUrl }]);
  assert.notEqual(result.entries[0].id, first.id);
  assert.equal(result.entries[0].audioUrl, undefined);
});

test("NFC preserves audio but tone, case, punctuation and spaces invalidate only the edited slot", () => {
  const decomposed = { ...avocado, vietnamese: "bơ".normalize("NFD") };
  assert.deepEqual(edit([first], [decomposed]).entries, [{ ...first, ...decomposed }]);
  for (const vietnamese of ["bờ", "Bơ", "bơ!", "bơ "]) {
    const result = edit([first], [{ ...first, vietnamese }], [draft, upload]);
    assert.equal(result.entries[0].audioUrl, undefined);
    assert.equal(result.entries[0].exampleAudioUrl, first.exampleAudioUrl);
    assert.deepEqual(result.recordings, [upload]);
    assert.ok(result.displaced.includes(draft));
    assert.ok(result.displaced.some(r => r.url === first.audioUrl && r.spokenText === "bơ"));
  }
  const result = edit([first], [{ ...avocado, vietnameseExample: "Ăn quả bơ!" }], [draft, upload]);
  assert.equal(result.entries[0].audioUrl, first.audioUrl);
  assert.equal(result.entries[0].exampleAudioUrl, undefined);
  assert.deepEqual(result.recordings, [draft]);
  assert.ok(result.displaced.includes(upload));
});

for (const [slot, text, replacement, url, unaffected] of [
  ["word", "vietnamese", "bờ", "audioUrl", "exampleAudioUrl"],
  ["example", "vietnameseExample", "Ăn quả bờ.", "exampleAudioUrl", "audioUrl"],
]) {
  for (const withId of [true, false]) {
    test(`repeated paste keeps stale ${slot} audio detached ${withId ? "with" : "without"} an explicit ID`, () => {
      const row = { ...first, [text]: replacement };
      if (!withId) delete row.id;
      const initial = edit([first], [row]);
      assert.equal(initial.entries[0][url], undefined);
      assert.equal(initial.entries[0][unaffected], first[unaffected]);
      assert.deepEqual(initial.displaced, [{
        kind: "published", vocabularyId: first.id, slot, spokenText: first[text], url: first[url],
      }]);

      const repeated = edit(initial.entries, [row], initial.recordings);
      assert.equal(repeated.entries[0][url], undefined);
      assert.deepEqual(repeated.entries, initial.entries);
      assert.deepEqual(repeated.warnings, [{ code: "unresolved", vocabularyId: first.id, slot }]);
      assert.ok(repeated.displaced.some(ref => ref.kind === "unresolved" && ref.url === first[url]));
    });
  }
}

test("a new URL is imported initially but requires review on an existing empty slot", () => {
  const row = { ...avocado, id: first.id };
  const pasted = { ...row, audioUrl: first.audioUrl };
  assert.deepEqual(edit([], [pasted]).entries, [pasted]);
  const result = edit([row], [pasted]);
  assert.deepEqual(result.entries, [row]);
  assert.deepEqual(result.warnings, [{ code: "unresolved", vocabularyId: row.id, slot: "word" }]);
  assert.deepEqual(result.displaced, [{
    kind: "unresolved", vocabularyId: row.id, slot: "word", spokenText: row.vietnamese, url: pasted.audioUrl,
  }]);
});

test("stale snapshots and orphaned replacements remain recoverable", () => {
  const stale = { ...draft, spokenText: "bờ" };
  const orphan = { ...upload, vocabularyId: uuid(4) };
  const result = edit([first], [first], [stale, orphan]);
  assert.deepEqual(result.recordings, []);
  assert.deepEqual(result.displaced, [stale, orphan]);
  assert.ok(result.warnings.length);
});

test("invalid intermediate JSON, IDs and metadata preserve the complete prior state", () => {
  for (const json of ["", "[", "{}", "[{}]", ...[
    [first, { ...second, id: first.id.toUpperCase() }], [{ ...first, id: "bad" }], [{ ...first, audioUrl: "bad" }],
  ].map(rows => JSON.stringify(rows))]) {
    const result = reconcileVocabulary([first], json, [draft]);
    assert.ok(result.errors.length);
    assert.deepEqual(result.entries, [first]);
    assert.deepEqual(result.recordings, [draft]);
    assert.deepEqual(result.displaced, []);
  }
});
