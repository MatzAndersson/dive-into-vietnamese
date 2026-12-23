using DiveIntoVietnamese.Api.Features.Media;
using Microsoft.Extensions.Options;
using System.Buffers.Binary;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace DiveIntoVietnamese.Tests.Features.Media;

public class FfprobeAudioInspectorTests
{
    private static FfprobeAudioInspector Create(string? path = null) => new(Options.Create(new AudioInspectionOptions
    {
        ExecutablePath = path ?? Environment.GetEnvironmentVariable("FFPROBE_TEST_PATH") ?? "ffprobe"
    }));

    private static byte[] Fixture(string name) => File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Fixtures", name));

    [Theory]
    [InlineData("opus.webm", "audio/webm", AudioInspectionResult.Valid)]
    [InlineData("opus.mka", "audio/webm", AudioInspectionResult.Invalid)]
    [InlineData("aac.m4a", "audio/mp4", AudioInspectionResult.Valid)]
    [InlineData("aac-tail.m4a", "audio/mp4", AudioInspectionResult.Valid)]
    [InlineData("no-packets.m4a", "audio/mp4", AudioInspectionResult.Invalid)]
    [InlineData("opus.webm", "audio/mp4", AudioInspectionResult.Invalid)]
    [InlineData("aac.m4a", "audio/webm", AudioInspectionResult.Invalid)]
    [InlineData("video.webm", "audio/webm", AudioInspectionResult.Invalid)]
    [InlineData("mixed.webm", "audio/webm", AudioInspectionResult.Invalid)]
    [InlineData("vorbis.webm", "audio/webm", AudioInspectionResult.Invalid)]
    public async Task InspectsActualMediaThroughStandardInput(string name, string mime, AudioInspectionResult expected)
    {
        using var inspector = Create();
        Assert.Equal(expected, await inspector.InspectAsync(Fixture(name), mime, CancellationToken.None));
    }

    [Theory]
    [InlineData("opus.webm", "audio/webm", 100)]
    [InlineData("aac.m4a", "audio/mp4", 500)]
    public async Task RejectsEmptyMalformedAndTruncatedMedia(string fixture, string mime, int length)
    {
        using var inspector = Create();
        foreach (var bytes in new[] { Array.Empty<byte>(), new byte[] { 1, 2, 3 }, Fixture(fixture)[..length] })
            Assert.Equal(AudioInspectionResult.Invalid, await inspector.InspectAsync(bytes, mime, CancellationToken.None));
    }

    [Fact]
    public async Task MissingExecutableIsUnavailable()
    {
        using var inspector = Create(Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString()));
        Assert.Equal(AudioInspectionResult.Unavailable, await inspector.InspectAsync([1], "audio/mp4", CancellationToken.None));
    }

    [Fact]
    public async Task PropagatesCancellation()
    {
        using var inspector = Create();
        using var token = new CancellationTokenSource();
        token.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => inspector.InspectAsync(Fixture("opus.webm"), "audio/webm", token.Token));
    }

    private static string StallingProbe => Path.Combine(AppContext.BaseDirectory, "ProbeTestHelper",
        OperatingSystem.IsWindows() ? "ProbeTestHelper.exe" : "ProbeTestHelper");

    [Fact]
    public async Task ProcessReceivesRestrictionsButNotApplicationSecrets()
    {
        Environment.SetEnvironmentVariable("FFPROBE_TEST_SECRET", "test-only-secret");
        try
        {
            using var inspector = Create(StallingProbe);
            Assert.Equal(AudioInspectionResult.Valid, await inspector.InspectAsync([255], "audio/mp4", CancellationToken.None));
        }
        finally { Environment.SetEnvironmentVariable("FFPROBE_TEST_SECRET", null); }
    }

    [Fact]
    public async Task TimesOutAndReleasesCapacity()
    {
        using var inspector = new FfprobeAudioInspector(Options.Create(new AudioInspectionOptions { ExecutablePath = StallingProbe, TimeoutSeconds = 1 }));
        Assert.Equal(AudioInspectionResult.Unavailable, await inspector.InspectAsync([1], "audio/mp4", CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(5)));
        Assert.Equal(AudioInspectionResult.Unavailable, await inspector.InspectAsync([1], "audio/mp4", CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(5)));
        // The helper returns valid metadata for 255. Leaking both slots would reject this probe.
        Assert.Equal(AudioInspectionResult.Valid, await inspector.InspectAsync([255], "audio/mp4", CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(5)));
    }

    [Fact]
    public async Task CancelsRunningProcessesAndRejectsExcessConcurrency()
    {
        using var inspector = Create(StallingProbe);
        using var cancellation = new CancellationTokenSource();
        var first = inspector.InspectAsync([1], "audio/mp4", cancellation.Token);
        var second = inspector.InspectAsync([1], "audio/mp4", cancellation.Token);
        Assert.Equal(AudioInspectionResult.Unavailable, await inspector.InspectAsync([1], "audio/mp4", CancellationToken.None));
        Assert.False(first.IsCompleted);
        Assert.False(second.IsCompleted);
        cancellation.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => first.WaitAsync(TimeSpan.FromSeconds(5)));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => second.WaitAsync(TimeSpan.FromSeconds(5)));
    }

    [Fact]
    public async Task RejectsQuickTimeBrandDespiteSharedMovDemuxer()
    {
        var bytes = Fixture("aac.m4a");
        "qt  "u8.CopyTo(bytes.AsSpan(8, 4));
        using var inspector = Create();
        Assert.Equal(AudioInspectionResult.Invalid, await inspector.InspectAsync(bytes, "audio/mp4", CancellationToken.None));
    }

    [Fact]
    public async Task ExternalNetworkAndFileReferencesAreNotFollowed()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        using var inspector = Create();
        foreach (var reference in new[] { $"http://127.0.0.1:{port}/audio", "file:///nonexistent/probe-canary" })
            Assert.Equal(AudioInspectionResult.Invalid, await inspector.InspectAsync(ExternalReferenceFixture(reference), "audio/mp4", CancellationToken.None));
        Assert.False(listener.Pending());
    }

    private static byte[] ExternalReferenceFixture(string reference)
    {
        // Replace the generated MP4's self-contained URL entry with an external data reference.
        var original = Fixture("aac.m4a");
        var urlTag = original.AsSpan().IndexOf("url "u8);
        Assert.True(urlTag > 0);
        var extra = Encoding.UTF8.GetBytes(reference + "\0");
        var result = new byte[original.Length + extra.Length];
        original.AsSpan(0, urlTag + 8).CopyTo(result);
        extra.CopyTo(result, urlTag + 8);
        original.AsSpan(urlTag + 8).CopyTo(result.AsSpan(urlTag + 8 + extra.Length));
        result[urlTag + 7] = 0; // clear the self-contained flag
        foreach (var tag in new[] { "moov", "trak", "mdia", "minf", "dinf", "dref", "url " })
        {
            var index = original.AsSpan().IndexOf(Encoding.ASCII.GetBytes(tag));
            Assert.True(index >= 4);
            var size = BinaryPrimitives.ReadUInt32BigEndian(result.AsSpan(index - 4, 4));
            BinaryPrimitives.WriteUInt32BigEndian(result.AsSpan(index - 4, 4), size + (uint)extra.Length);
        }
        return result;
    }
}
