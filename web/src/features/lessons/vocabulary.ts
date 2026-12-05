import type { VocabularyItem } from "./types";

export type LearnerVocabularyItem = Omit<VocabularyItem, "vietnameseExample" | "englishExample"> &
  Partial<Pick<VocabularyItem, "vietnameseExample" | "englishExample">>;

export function isAudioUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1000 || /[\s\\]/.test(value) || !/^https?:\/\/[^/?#]+/i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function parseVocabulary(json?: string | null): LearnerVocabularyItem[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is LearnerVocabularyItem =>
      typeof item === "object" && item !== null && !Array.isArray(item) &&
      typeof item.vietnamese === "string" && typeof item.english === "string")
      .map((item) => ({ ...item,
        audioUrl: isAudioUrl(item.audioUrl) ? item.audioUrl : undefined,
        exampleAudioUrl: isAudioUrl(item.exampleAudioUrl) ? item.exampleAudioUrl : undefined,
      }));
  } catch {
    return [];
  }
}
