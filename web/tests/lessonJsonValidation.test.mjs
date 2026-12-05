import assert from "node:assert/strict";
import { test } from "node:test";
import { validateQuestionsJson, validateVocabularyJson } from "../src/features/lessons/lessonJsonValidation.ts";
import { parseVocabulary } from "../src/features/lessons/vocabulary.ts";

const word = { vietnamese: "xin chào", english: "hello", vietnameseExample: "Xin chào bạn!", englishExample: "Hello, friend!" };
const id = "12345678-1234-1234-1234-123456789abc";

test("vocabulary accepts legacy and audio metadata without changing JSON", () => {
  assert.equal(validateVocabularyJson(undefined), undefined);
  for (const items of [[], [word, word], [{ ...word, id, audioUrl: "https://example.com/word.mp3", exampleAudioUrl: "http://example.com/example.mp3", metadata: { note: "tiếng Việt" } }]]) {
    const json = JSON.stringify(items);
    assert.equal(validateVocabularyJson(json), json);
  }
});

test("vocabulary rejects invalid metadata and duplicate identifiers", () => {
  for (const item of [{ id: null }, { id: "bad" }, { audioUrl: "" }, { audioUrl: null }, { audioUrl: "javascript:alert(1)" }, { exampleAudioUrl: 3 }, { exampleAudioUrl: "https://" }]) {
    assert.throws(() => validateVocabularyJson(JSON.stringify([{ ...word, ...item }])));
  }
  assert.throws(() => validateVocabularyJson(JSON.stringify([{ ...word, id }, { ...word, id: id.toUpperCase() }])));
  for (const json of ["[", "{}", JSON.stringify([{ ...word, englishExample: "" }])]) assert.throws(() => validateVocabularyJson(json));
});

test("learner parsing keeps legacy words and hides invalid audio", () => {
  const parsed = parseVocabulary(JSON.stringify([null, { vietnamese: "chào", english: "hello", audioUrl: "javascript:alert(1)" }, { ...word, audioUrl: "https://example.com/audio.mp3" }]));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].audioUrl, undefined);
  assert.equal(parsed[1].audioUrl, "https://example.com/audio.mp3");
});

test("twenty realistic audio entries fit the existing JSON limit", () => {
  const items = Array.from({ length: 20 }, (_, i) => ({ ...word, id: `12345678-1234-1234-1234-${String(i).padStart(12, "0")}`, audioUrl: `https://storage.example.com/storage/v1/object/public/audio/lessons/12345678-1234-1234-1234-123456789abc/word-${i}.mp3`, exampleAudioUrl: `https://storage.example.com/storage/v1/object/public/audio/lessons/12345678-1234-1234-1234-123456789abc/example-${i}.mp3` }));
  const json = JSON.stringify(items);
  assert.ok(json.length < 20000, `length: ${json.length}`);
  assert.equal(validateVocabularyJson(json), json);
});

test("Questions JSON remains optional", () => {
  assert.equal(validateQuestionsJson(undefined), undefined);
  assert.equal(validateQuestionsJson(""), undefined);
});

test("accepts question-only, answered, and mixed lists without altering content", () => {
  for (const items of [
    [],
    [{ question: "Bạn tên gì?" }],
    [{ question: "Bạn tên gì?", answer: "Tôi tên là An." }],
    [{ question: "First?" }, { question: "Second?", answer: "Answer" }],
  ]) {
    const json = JSON.stringify(items);
    assert.equal(validateQuestionsJson(json), json);
  }
});

test("rejects blank and non-string answers when supplied", () => {
  for (const answer of ["", "  \n ", null, 42, true, {}, [], ["Answer"]]) {
    assert.throws(
      () => validateQuestionsJson(JSON.stringify([{ question: "Question?", answer }])),
      /optional answer field must be a non-empty string/,
    );
  }
});

test("continues to reject missing, blank, and non-string questions", () => {
  for (const item of [null, [], "Question?", {}, { answer: "Answer" },
    { question: "" }, { question: " \n " }, { question: 42 },
    { question: null }, { question: false }, { question: {} }]) {
    assert.throws(() => validateQuestionsJson(JSON.stringify([item])));
  }
  assert.throws(() => validateQuestionsJson(JSON.stringify([
    { question: "Valid?", answer: "Yes" }, { question: "" },
  ])));
});

test("rejects malformed JSON and non-array roots", () => {
  for (const json of ["[", "null", "{}", '"question"', "42"]) {
    assert.throws(() => validateQuestionsJson(json));
  }
});
