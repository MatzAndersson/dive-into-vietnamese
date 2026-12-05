using DiveIntoVietnamese.Api.Domain;
using DiveIntoVietnamese.Api.Features.Lessons;
using FluentValidation.TestHelper;

namespace DiveIntoVietnamese.Tests.Features.Lessons;

public class LessonValidatorTests
{
    [Theory]
    [InlineData(null, true)]
    [InlineData("", true)]
    [InlineData("[]", true)]
    [InlineData("[", false)]
    [InlineData("{}", false)]
    [InlineData("[{\"vietnamese\":\"xin chào\"}]", false)]
    public void Vocabulary_ValidatesRootsAndRequiredFields(string? json, bool valid) => AssertVocabulary(json, valid);

    [Fact]
    public void Vocabulary_ValidatesAudioAndIdentifiersForCreateAndUpdate()
    {
        const string fields = "\"vietnamese\":\"xin chào\",\"english\":\"hello\",\"vietnameseExample\":\"Xin chào bạn\",\"englishExample\":\"Hello friend\"";
        const string id = "12345678-1234-1234-1234-123456789abc";
        AssertVocabulary($"[{{{fields}}},{{{fields}}}]", true);
        AssertVocabulary($"[{{{fields},\"id\":\"{id}\",\"audioUrl\":\"https://example.com/word.mp3\",\"exampleAudioUrl\":\"http://example.com/example.mp3\",\"metadata\":{{\"note\":\"tiếng Việt\"}}}}]", true);
        AssertVocabulary($"[{{{fields},\"id\":\"{id}\"}},{{{fields},\"id\":\"{id.ToUpperInvariant()}\"}}]", false);
        foreach (var extra in new[] { "\"id\":null", "\"id\":\"bad\"", "\"audioUrl\":\"\"", "\"audioUrl\":null", "\"audioUrl\":\"javascript:alert(1)\"", "\"exampleAudioUrl\":3", "\"exampleAudioUrl\":\"https://\"" })
            AssertVocabulary($"[{{{fields},{extra}}}]", false);
    }

    private static void AssertVocabulary(string? json, bool valid)
    {
        var create = new Create.Validator().TestValidate(ValidCreateRequest() with { VocabularyJson = json });
        var update = new Update.Validator().TestValidate(ValidUpdateRequest() with { VocabularyJson = json });
        if (valid)
        {
            create.ShouldNotHaveValidationErrorFor(x => x.VocabularyJson);
            update.ShouldNotHaveValidationErrorFor(x => x.VocabularyJson);
        }
        else
        {
            create.ShouldHaveValidationErrorFor(x => x.VocabularyJson);
            update.ShouldHaveValidationErrorFor(x => x.VocabularyJson);
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_RejectsMissingTitle(string? title)
    {
        var request = ValidCreateRequest() with { Title = title! };

        var result = new Create.Validator().TestValidate(request);

        result.ShouldHaveValidationErrorFor(x => x.Title)
            .WithErrorMessage("Title is required.")
            .Only();
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Update_RejectsMissingTitle(string? title)
    {
        var request = ValidUpdateRequest() with { Title = title! };

        var result = new Update.Validator().TestValidate(request);

        result.ShouldHaveValidationErrorFor(x => x.Title)
            .WithErrorMessage("Title is required.")
            .Only();
    }

    [Fact]
    public void Create_AcceptsNonEmptyTitle()
    {
        var result = new Create.Validator().TestValidate(ValidCreateRequest());

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public void Update_AcceptsNonEmptyTitle()
    {
        var result = new Update.Validator().TestValidate(ValidUpdateRequest());

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Theory]
    [InlineData(LessonLevel.Beginner)]
    [InlineData(LessonLevel.Intermediate)]
    [InlineData(LessonLevel.Advanced)]
    public void Create_AcceptsDefinedLessonLevel(LessonLevel level)
    {
        var request = ValidCreateRequest() with { Level = level };

        var result = new Create.Validator().TestValidate(request);

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Theory]
    [InlineData(LessonLevel.Beginner)]
    [InlineData(LessonLevel.Intermediate)]
    [InlineData(LessonLevel.Advanced)]
    public void Update_AcceptsDefinedLessonLevel(LessonLevel level)
    {
        var request = ValidUpdateRequest() with { Level = level };

        var result = new Update.Validator().TestValidate(request);

        result.ShouldNotHaveAnyValidationErrors();
    }

    private static Create.Request ValidCreateRequest() => new(
        Title: "Xin chào",
        Description: null,
        Level: LessonLevel.Beginner,
        ImageUrl: null,
        Explanation: null,
        ConversationJson: null,
        AudioUrl: null,
        VocabularyJson: null,
        QuestionsJson: null,
        GrammarJson: null,
        ExercisesJson: null);

    private static Update.UpdateLessonRequest ValidUpdateRequest() => new(
        Title: "Xin chào",
        Description: null,
        Level: LessonLevel.Beginner,
        ImageUrl: null,
        Explanation: null,
        ConversationJson: null,
        AudioUrl: null,
        VocabularyJson: null,
        QuestionsJson: null,
        GrammarJson: null,
        ExercisesJson: null);
}
