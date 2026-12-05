using System.Text.Json;

namespace DiveIntoVietnamese.Api.Features.Lessons
{
    internal static class LessonValidationRules
    {
        public const int TitleMaxLength = 120;
        public const int DescriptionMaxLength = 300;
        public const int UrlMaxLength = 1000;
        public const int ExplanationMaxLength = 5000;
        public const int StructuredJsonMaxLength = 20000;

        public static bool BeValidConversationJson(string? json)
        {
            if (string.IsNullOrWhiteSpace(json))
            {
                return true;
            }

            try
            {
                using var document = JsonDocument.Parse(json);

                if (document.RootElement.ValueKind != JsonValueKind.Array)
                {
                    return false;
                }

                foreach (var item in document.RootElement.EnumerateArray())
                {
                    if (item.ValueKind != JsonValueKind.Object)
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "speaker"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "vietnamese"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "english"))
                    {
                        return false;
                    }
                }

                return true;
            }
            catch (JsonException)
            {
                return false;
            }
        }

        public static bool BeValidVocabularyJson(string? json)
        {
            if (string.IsNullOrWhiteSpace(json))
            {
                return true;
            }

            try
            {
                using var document = JsonDocument.Parse(json);

                if (document.RootElement.ValueKind != JsonValueKind.Array)
                {
                    return false;
                }

                var ids = new HashSet<Guid>();
                foreach (var item in document.RootElement.EnumerateArray())
                {
                    if (item.ValueKind != JsonValueKind.Object)
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "vietnamese"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "english"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "vietnameseExample"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "englishExample"))
                    {
                        return false;
                    }

                    if (item.TryGetProperty("id", out var id) &&
                        (id.ValueKind != JsonValueKind.String ||
                         id.GetString()!.Length != 36 || !Guid.TryParseExact(id.GetString(), "D", out var parsedId) || !ids.Add(parsedId)))
                    {
                        return false;
                    }

                    if (!HasValidOptionalAudioUrl(item, "audioUrl") || !HasValidOptionalAudioUrl(item, "exampleAudioUrl"))
                    {
                        return false;
                    }
                }

                return true;
            }
            catch (JsonException)
            {
                return false;
            }
        }

        public static bool BeValidQuestionsJson(string? json)
        {
            if (string.IsNullOrWhiteSpace(json))
            {
                return true;
            }

            try
            {
                using var document = JsonDocument.Parse(json);

                if (document.RootElement.ValueKind != JsonValueKind.Array)
                {
                    return false;
                }

                foreach (var item in document.RootElement.EnumerateArray())
                {
                    if (item.ValueKind != JsonValueKind.Object)
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "question"))
                    {
                        return false;
                    }
                }

                return true;
            }
            catch (JsonException)
            {
                return false;
            }
        }

        public static bool BeValidGrammarJson(string? json)
        {
            if (string.IsNullOrWhiteSpace(json))
            {
                return true;
            }

            try
            {
                using var document = JsonDocument.Parse(json);

                if (document.RootElement.ValueKind != JsonValueKind.Array)
                {
                    return false;
                }

                foreach (var item in document.RootElement.EnumerateArray())
                {
                    if (item.ValueKind != JsonValueKind.Object)
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "title"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "explanation"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "vietnameseExample"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "englishExample"))
                    {
                        return false;
                    }
                }

                return true;
            }
            catch (JsonException)
            {
                return false;
            }
        }

        public static bool BeValidExercisesJson(string? json)
        {
            if (string.IsNullOrWhiteSpace(json))
            {
                return true;
            }

            try
            {
                using var document = JsonDocument.Parse(json);

                if (document.RootElement.ValueKind != JsonValueKind.Array)
                {
                    return false;
                }

                foreach (var item in document.RootElement.EnumerateArray())
                {
                    if (item.ValueKind != JsonValueKind.Object)
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "type"))
                    {
                        return false;
                    }

                    if (item.GetProperty("type").GetString() != "practiceLink")
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "title"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "description"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "url"))
                    {
                        return false;
                    }

                    if (!HasNonEmptyStringProperty(item, "buttonText"))
                    {
                        return false;
                    }

                    var url = item.GetProperty("url").GetString();

                    if (!Uri.TryCreate(url, UriKind.Absolute, out _))
                    {
                        return false;
                    }

                    if (item.TryGetProperty("note", out var note) &&
                        note.ValueKind != JsonValueKind.String)
                    {
                        return false;
                    }
                }

                return true;
            }
            catch (JsonException)
            {
                return false;
            }
        }

        private static bool HasValidOptionalAudioUrl(JsonElement item, string propertyName)
        {
            if (!item.TryGetProperty(propertyName, out var property) || property.ValueKind == JsonValueKind.Null) return true;
            if (property.ValueKind != JsonValueKind.String) return false;
            var value = property.GetString();
            if (value == "") return true;
            return !string.IsNullOrWhiteSpace(value) && value.Length <= UrlMaxLength &&
                   !value.Any(char.IsWhiteSpace) && !value.Contains('\\') &&
                   (value.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || value.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) &&
                   Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
                   (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps) &&
                   !string.IsNullOrEmpty(uri.Host);
        }

        private static bool HasNonEmptyStringProperty(JsonElement item, string propertyName)
        {
            return item.TryGetProperty(propertyName, out var property)
                   && property.ValueKind == JsonValueKind.String
                   && !string.IsNullOrWhiteSpace(property.GetString());
        }
    }
}
