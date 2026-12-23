using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using DiveIntoVietnamese.Api.Features.Media;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.DataProtection.Repositories;
using System.Xml.Linq;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace DiveIntoVietnamese.Tests.Features.Media;

public class MediaUploadTests
{
    [Theory]
    [InlineData("vocabulary-audio", "voice.webm", "audio/webm", HttpStatusCode.OK)]
    [InlineData("vocabulary-audio", "voice.m4a", "audio/mp4", HttpStatusCode.OK)]
    [InlineData("vocabulary-audio", "voice.mp4", "audio/mp4", HttpStatusCode.OK)]
    [InlineData("vocabulary-audio", "voice.exe", "audio/webm", HttpStatusCode.BadRequest)]
    [InlineData("vocabulary-audio", "voice.webm", "video/webm", HttpStatusCode.BadRequest)]
    [InlineData("vocabulary-audio", "voice.m4a", "audio/webm", HttpStatusCode.BadRequest)]
    [InlineData("vocabulary-audio", "voice.webm", null, HttpStatusCode.BadRequest)]
    [InlineData("vocabulary-audio", "voice.webm", "application/octet-stream", HttpStatusCode.BadRequest)]
    [InlineData("vocabulary-audio", "voice.m4a", "audio/x-m4a", HttpStatusCode.OK)]
    public async Task ValidatesVocabularyType(string category, string name, string? mime, HttpStatusCode expected)
    {
        await using var host = await CreateHost();
        var response = await Upload(host.Client, category, name, mime, [1, 2, 3]);
        Assert.Equal(expected, response.StatusCode);
        Assert.Equal(expected == HttpStatusCode.OK, host.Storage.Path is not null);
        if (host.Storage.Path is not null)
            Assert.Matches(@"^vocabulary/\d{4}/\d{2}/[0-9a-f]{32}\.(webm|m4a|mp4)$", host.Storage.Path);
    }

    [Theory]
    [InlineData("lesson-image", "x.png", null)]
    [InlineData("lesson-image", "x.png", "application/octet-stream")]
    [InlineData("conversation-audio", "x.mp3", null)]
    [InlineData("conversation-audio", "x.mp3", "application/octet-stream")]
    public async Task LegacyCategoriesStillAcceptMissingAndGenericMime(string category, string name, string? mime)
    {
        await using var host = await CreateHost();
        byte[] bytes = category == "lesson-image" ? [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] : [0x49, 0x44, 0x33];
        Assert.Equal(HttpStatusCode.OK, (await Upload(host.Client, category, name, mime, bytes)).StatusCode);
    }

    [Fact]
    public async Task StorageFailureReturnsSanitizedResponse()
    {
        await using var host = await CreateHost();
        host.Storage.Failure = new InvalidOperationException("secret storage detail");
        var response = await Upload(host.Client, "vocabulary-audio", "x.webm", "audio/webm", [1]);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.DoesNotContain("secret", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task StorageTimeoutReturnsSanitizedResponse()
    {
        await using var host = await CreateHost();
        host.Storage.Failure = new OperationCanceledException("secret timeout detail");
        var response = await Upload(host.Client, "vocabulary-audio", "x.webm", "audio/webm", [1]);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.DoesNotContain("secret", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task RequestCancellationReachesStorage()
    {
        await using var host = await CreateHost();
        host.Storage.WaitForCancellation = true;
        using var cancellation = new CancellationTokenSource();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/media/upload/vocabulary-audio");
        request.Headers.Add("X-File-Name", "x.webm");
        request.Content = new ByteArrayContent([1]);
        request.Content.Headers.ContentType = new("audio/webm");
        var upload = host.Client.SendAsync(request, cancellation.Token);
        await host.Storage.Started.Task.WaitAsync(TimeSpan.FromSeconds(5));
        cancellation.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => upload);
        await host.Storage.Cancelled.Task.WaitAsync(TimeSpan.FromSeconds(5));
    }

    [Fact]
    public async Task RejectsEmptyVocabularyFileBeforeStorage()
    {
        await using var host = await CreateHost();
        using var response = await Upload(host.Client, "vocabulary-audio", "x.webm", "audio/webm", []);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Null(host.Storage.Path);
    }

    [Fact]
    public async Task EnforcesVocabularyLimitWhileRetainingConversationLimit()
    {
        await using var host = await CreateHost();
        Assert.Equal(HttpStatusCode.OK, (await Upload(host.Client, "vocabulary-audio", "x.webm", "audio/webm", new byte[2 * 1024 * 1024])).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await Upload(host.Client, "vocabulary-audio", "x.webm", "audio/webm", new byte[2 * 1024 * 1024 + 1])).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Upload(host.Client, "conversation-audio", "x.mp3", "audio/mpeg", new byte[] { 0x49, 0x44, 0x33 })).StatusCode);
    }

    [Fact]
    public async Task RejectsOversizedBodyWithoutContentLengthBeforeStorage()
    {
        await using var host = await CreateHost();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/media/upload/vocabulary-audio");
        request.Headers.Add("X-File-Name", "x.webm");
        request.Content = new UnknownLengthContent(new byte[2 * 1024 * 1024 + 1]);
        request.Content.Headers.ContentType = new("audio/webm");
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await host.Client.SendAsync(request)).StatusCode);
        Assert.Null(host.Storage.Path);
    }

    [Theory]
    [InlineData(AudioInspectionResult.Invalid, HttpStatusCode.BadRequest)]
    [InlineData(AudioInspectionResult.Unavailable, HttpStatusCode.ServiceUnavailable)]
    public async Task RejectsWhenInspectionDoesNotSucceed(AudioInspectionResult result, HttpStatusCode status)
    {
        await using var host = await CreateHost(result);
        Assert.Equal(status, (await Upload(host.Client, "vocabulary-audio", "x.webm", "audio/webm", [1])).StatusCode);
        Assert.Null(host.Storage.Path);
    }

    [Fact]
    public async Task ExistingImageUploadDoesNotRequireAudioInspection()
    {
        await using var host = await CreateHost(AudioInspectionResult.Unavailable);
        Assert.Equal(HttpStatusCode.OK, (await Upload(host.Client, "lesson-image", "x.png", "image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).StatusCode);
    }

    [Theory]
    [InlineData("x.mp3", "audio/mpeg")]
    [InlineData("x.m4a", "audio/mp4")]
    public async Task ConversationAudioDoesNotRequireAudioInspection(string name, string contentType)
    {
        await using var host = await CreateHost(useDefaultInspector: true);
        byte[] bytes = contentType == "audio/mpeg" ? [0x49, 0x44, 0x33] : [0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0];
        Assert.Equal(HttpStatusCode.OK, (await Upload(host.Client, "conversation-audio", name, contentType, bytes)).StatusCode);
        Assert.NotNull(host.Storage.Path);
    }

    [Fact]
    public async Task SuccessfulUploadsUseUniquePaths()
    {
        await using var host = await CreateHost();
        await Upload(host.Client, "vocabulary-audio", "../../name.webm", "audio/webm", [1]);
        var first = host.Storage.Path;
        await Upload(host.Client, "vocabulary-audio", "../../name.webm", "audio/webm", [1]);
        Assert.NotEqual(first, host.Storage.Path);
        Assert.Matches(@"^vocabulary/\d{4}/\d{2}/[0-9a-f]{32}\.webm$", host.Storage.Path!);
    }

    [Theory]
    [InlineData("opus.webm", "x.webm", "audio/webm", "audio/webm")]
    [InlineData("opus.webm", "x.webm", "audio/webm;codecs=opus", "audio/webm")]
    [InlineData("aac.m4a", "x.m4a", "audio/mp4", "audio/mp4")]
    [InlineData("aac.m4a", "x.m4a", "audio/x-m4a", "audio/mp4")]
    [InlineData("aac.m4a", "x.mp4", "audio/mp4;codecs=mp4a.40.2", "audio/mp4")]
    [InlineData("opus.mka", "x.webm", "audio/webm", null)]
    [InlineData("mixed.webm", "x.webm", "audio/webm", null)]
    [InlineData("opus.webm", "x.m4a", "audio/mp4", null)]
    public async Task RealInspectionControlsStorage(string fixture, string filename, string mime, string? expectedStoredType)
    {
        using var inspector = new FfprobeAudioInspector(Options.Create(new AudioInspectionOptions
        {
            ExecutablePath = Environment.GetEnvironmentVariable("FFPROBE_TEST_PATH") ?? "ffprobe"
        }));
        await using var host = await CreateHost(inspector: inspector);
        var bytes = File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Fixtures", fixture));
        using var response = await Upload(host.Client, "vocabulary-audio", filename, mime, bytes);
        if (expectedStoredType is null)
        {
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Null(host.Storage.Path);
            return;
        }

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(expectedStoredType, host.Storage.ContentType);
        Assert.EndsWith(Path.GetExtension(filename), host.Storage.Path!);
        var result = await response.Content.ReadFromJsonAsync<MediaUploadResult>();
        Assert.NotNull(result);
        Assert.Equal(host.Storage.Path, result.Path);
        Assert.Equal("https://example.test/asset", result.Url);
    }

    [Theory]
    [InlineData("Admin", HttpStatusCode.OK)]
    [InlineData("Teacher", HttpStatusCode.OK)]
    [InlineData("Learner", HttpStatusCode.Forbidden)]
    [InlineData(null, HttpStatusCode.Unauthorized)]
    public async Task AuthorizationMatrix(string? role, HttpStatusCode expected)
    {
        await using var host = await CreateHost(role: role);
        Assert.Equal(expected, (await Upload(host.Client, "vocabulary-audio", "x.webm", "audio/webm", [1])).StatusCode);
        Assert.Equal(expected == HttpStatusCode.OK, host.Storage.Path is not null);
    }

    private static async Task<HttpResponseMessage> Upload(HttpClient client, string category, string name, string? mime, byte[] bytes)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/media/upload/{category}");
        request.Headers.Add("X-File-Name", name);
        request.Content = new ByteArrayContent(bytes);
        if (mime is not null) request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(mime);
        return await client.SendAsync(request);
    }

    private static async Task<TestHost> CreateHost(AudioInspectionResult result = AudioInspectionResult.Valid, bool useDefaultInspector = false, string? role = "Admin", IAudioInspector? inspector = null)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.Configure<KeyManagementOptions>(options => options.XmlRepository = new TestKeyRepository());
        builder.Services.AddAuthentication("test").AddCookie("test", options =>
        {
            options.Events.OnRedirectToAccessDenied = context => { context.Response.StatusCode = 403; return Task.CompletedTask; };
            options.Events.OnRedirectToLogin = context => { context.Response.StatusCode = 401; return Task.CompletedTask; };
        });
        builder.Services.AddAuthorization(options => options.AddPolicy("CanManageLessons", policy => policy.RequireRole("Admin", "Teacher")));
        var storage = new FakeStorage();
        builder.Services.AddSingleton<IMediaStorage>(storage);
        builder.Services.AddSingleton<IAudioInspector>(inspector ?? (useDefaultInspector ? new UnavailableAudioInspector() : new FakeInspector(result)));
        var app = builder.Build();
        app.Use(async (context, next) =>
        {
            if (role is not null) context.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, role)], "test"));
            await next();
        });
        app.UseAuthorization();
        app.MapMediaEndpoints();
        await app.StartAsync();
        return new TestHost(app, storage);
    }

    private sealed record TestHost(WebApplication App, FakeStorage Storage) : IAsyncDisposable
    {
        public HttpClient Client { get; } = App.GetTestClient();
        public async ValueTask DisposeAsync() { Client.Dispose(); await App.DisposeAsync(); }
    }

    private sealed class FakeInspector(AudioInspectionResult result) : IAudioInspector
    {
        public Task<AudioInspectionResult> InspectAsync(byte[] bytes, string contentType, CancellationToken cancellationToken) => Task.FromResult(result);
    }

    private sealed class TestKeyRepository : IXmlRepository
    {
        private readonly List<XElement> _keys = [];
        public IReadOnlyCollection<XElement> GetAllElements() => _keys.AsReadOnly();
        public void StoreElement(XElement element, string friendlyName) => _keys.Add(element);
    }

    private sealed class UnknownLengthContent(byte[] bytes) : HttpContent
    {
        protected override bool TryComputeLength(out long length) { length = 0; return false; }
        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) => stream.WriteAsync(bytes).AsTask();
    }

    private sealed class FakeStorage : IMediaStorage
    {
        public string? Path { get; private set; }
        public string? ContentType { get; private set; }
        public Exception? Failure { get; set; }
        public bool WaitForCancellation { get; set; }
        public TaskCompletionSource Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Cancelled { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public async Task<MediaUploadResult> UploadAsync(Stream fileStream, string contentType, string objectPath, CancellationToken cancellationToken)
        {
            if (Failure is not null) throw Failure;
            if (WaitForCancellation)
            {
                Started.SetResult();
                try { await Task.Delay(TimeSpan.FromSeconds(5), cancellationToken); }
                catch (OperationCanceledException) { Cancelled.SetResult(); throw; }
            }
            Path = objectPath;
            ContentType = contentType;
            return new MediaUploadResult("https://example.test/asset", objectPath);
        }
    }
}
