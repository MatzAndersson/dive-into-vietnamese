import type { VocabularyItem } from "./types";
import { isAudioUrl } from "./vocabulary.ts";

type ConversationLine = {
  speaker: string;
  vietnamese: string;
  english: string;
};

type QuestionItem = {
  question: string;
  answer?: string;
};

type GrammarItem = {
  title: string;
  explanation: string;
  vietnameseExample: string;
  englishExample: string;
};

type ExerciseItem = {
  type: "practiceLink";
  title: string;
  description: string;
  url: string;
  buttonText: string;
  note?: string;
};

export function isVocabularyId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function validateVocabularyJson(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(value);

    if (!Array.isArray(parsed)) {
      throw new Error("Vocabulary JSON must be an array.");
    }

    const ids = new Set<string>();
    const hasInvalidItem = parsed.some((item) => {
      if (typeof item !== "object" || item === null) {
        return true;
      }

      const vocabularyItem = item as Partial<VocabularyItem>;

      if ("id" in vocabularyItem) {
        if (!isVocabularyId(vocabularyItem.id) || ids.has(vocabularyItem.id.toLowerCase())) return true;
        ids.add(vocabularyItem.id.toLowerCase());
      }
      if ([vocabularyItem.audioUrl, vocabularyItem.exampleAudioUrl].some(
        (url) => url !== undefined && url !== null && url !== "" && !isAudioUrl(url),
      )) return true;

      return (
        typeof vocabularyItem.vietnamese !== "string" ||
        typeof vocabularyItem.english !== "string" ||
        typeof vocabularyItem.vietnameseExample !== "string" ||
        typeof vocabularyItem.englishExample !== "string" ||
        !vocabularyItem.vietnamese.trim() ||
        !vocabularyItem.english.trim() ||
        !vocabularyItem.vietnameseExample.trim() ||
        !vocabularyItem.englishExample.trim()
      );
    });

    if (hasInvalidItem) {
      throw new Error(
        "Each vocabulary item must include the required text fields and valid optional IDs and audio URLs; IDs must be unique.",
      );
    }

    return value;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(error.message);
    }

    throw new Error("Invalid vocabulary JSON.");
  }
}

export function validateConversationJson(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(value);

    if (!Array.isArray(parsed)) {
      throw new Error("Conversation JSON must be an array.");
    }

    const hasInvalidLine = parsed.some((item) => {
      if (typeof item !== "object" || item === null) {
        return true;
      }

      const conversationLine = item as Partial<ConversationLine>;

      return (
        typeof conversationLine.speaker !== "string" ||
        typeof conversationLine.vietnamese !== "string" ||
        typeof conversationLine.english !== "string" ||
        !conversationLine.speaker.trim() ||
        !conversationLine.vietnamese.trim() ||
        !conversationLine.english.trim()
      );
    });

    if (hasInvalidLine) {
      throw new Error(
        "Each conversation line must include speaker, vietnamese, and english fields.",
      );
    }

    return value;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(error.message);
    }

    throw new Error("Invalid conversation JSON.");
  }
}
export function validateQuestionsJson(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(value);

    if (!Array.isArray(parsed)) {
      throw new Error("Questions JSON must be an array.");
    }

    for (const item of parsed) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        throw new Error("Each question item must include a non-empty question string.");
      }

      const questionItem = item as Partial<QuestionItem>;

      if (
        typeof questionItem.question !== "string" ||
        !questionItem.question.trim()
      ) {
        throw new Error("Each question item must include a non-empty question string.");
      }

      if (
        questionItem.answer !== undefined &&
        (typeof questionItem.answer !== "string" || !questionItem.answer.trim())
      ) {
        throw new Error("The optional answer field must be a non-empty string.");
      }
    }

    return value;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(error.message);
    }

    throw new Error("Invalid questions JSON.");
  }
}
export function validateGrammarJson(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(value);

    if (!Array.isArray(parsed)) {
      throw new Error("Grammar JSON must be an array.");
    }

    const hasInvalidItem = parsed.some((item) => {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        return true;
      }

      const grammarItem = item as Partial<GrammarItem>;

      return (
        typeof grammarItem.title !== "string" ||
        typeof grammarItem.explanation !== "string" ||
        typeof grammarItem.vietnameseExample !== "string" ||
        typeof grammarItem.englishExample !== "string" ||
        !grammarItem.title.trim() ||
        !grammarItem.explanation.trim() ||
        !grammarItem.vietnameseExample.trim() ||
        !grammarItem.englishExample.trim()
      );
    });

    if (hasInvalidItem) {
      throw new Error(
        "Each grammar item must include title, explanation, vietnameseExample, and englishExample fields.",
      );
    }

    return value;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(error.message);
    }

    throw new Error("Invalid grammar JSON.");
  }
}

export function validateExercisesJson(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(value);

    if (!Array.isArray(parsed)) {
      throw new Error("Exercises JSON must be an array.");
    }

    const hasInvalidItem = parsed.some((item: unknown) => {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        return true;
      }

      const exerciseItem = item as Partial<ExerciseItem>;

      if (
        exerciseItem.type !== "practiceLink" ||
        typeof exerciseItem.title !== "string" ||
        typeof exerciseItem.description !== "string" ||
        typeof exerciseItem.url !== "string" ||
        typeof exerciseItem.buttonText !== "string" ||
        !exerciseItem.title.trim() ||
        !exerciseItem.description.trim() ||
        !exerciseItem.url.trim() ||
        !exerciseItem.buttonText.trim()
      ) {
        return true;
      }

      if (
        exerciseItem.note !== undefined &&
        typeof exerciseItem.note !== "string"
      ) {
        return true;
      }

      try {
        new URL(exerciseItem.url);
      } catch {
        return true;
      }

      return false;
    });

    if (hasInvalidItem) {
      throw new Error(
        "Each practice item must include type, title, description, url, and buttonText. Type must be practiceLink.",
      );
    }

    return value;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(error.message);
    }

    throw new Error("Invalid exercises JSON.");
  }
}
