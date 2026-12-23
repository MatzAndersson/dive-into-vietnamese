using System.ComponentModel;
using System.Diagnostics;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace DiveIntoVietnamese.Api.Features.Media;

public sealed class AudioInspectionOptions
{
    public string ExecutablePath { get; set; } = "ffprobe";
    public int TimeoutSeconds { get; set; } = 10;
}

public sealed class FfprobeAudioInspector(IOptions<AudioInspectionOptions> options) : IAudioInspector, IDisposable
{
    private readonly AudioInspectionOptions _options = options.Value;
    private readonly SemaphoreSlim _capacity = new(2, 2);

    public async Task<AudioInspectionResult> InspectAsync(byte[] bytes, string contentType, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        if (contentType == "audio/webm" && !WebmHeader.IsWebm(bytes)) return AudioInspectionResult.Invalid;
        if (!await _capacity.WaitAsync(0, cancellationToken)) return AudioInspectionResult.Unavailable;
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(Math.Clamp(_options.TimeoutSeconds, 1, 300)));
            using var process = new Process { StartInfo = CreateStartInfo() };
            try
            {
                if (!process.Start()) return AudioInspectionResult.Unavailable;
            }
            catch (Exception ex) when (ex is Win32Exception or InvalidOperationException or IOException or UnauthorizedAccessException)
            {
                return AudioInspectionResult.Unavailable;
            }

            try
            {
                var output = ReadBoundedAsync(process.StandardOutput.BaseStream, 64 * 1024, timeout.Token);
                var errors = ReadBoundedAsync(process.StandardError.BaseStream, 16 * 1024, timeout.Token);
                var input = WriteInputAsync(process, bytes, timeout.Token);
                var exit = process.WaitForExitAsync(timeout.Token);
                foreach (var task in new Task[] { output, errors, input, exit })
                    _ = task.ContinueWith(_ => timeout.Cancel(), CancellationToken.None,
                        TaskContinuationOptions.OnlyOnFaulted | TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
                await Task.WhenAll(output, errors, input, exit).WaitAsync(timeout.Token);
                if (process.ExitCode != 0 || !string.IsNullOrWhiteSpace(await errors)) return AudioInspectionResult.Invalid;
                if (!IsValid(await output, contentType)) return AudioInspectionResult.Invalid;
                return AudioInspectionResult.Valid;
            }
            catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
            {
                return AudioInspectionResult.Unavailable;
            }
            catch (Exception ex) when (ex is IOException or InvalidOperationException or JsonException)
            {
                return AudioInspectionResult.Unavailable;
            }
            finally
            {
                try { if (!process.HasExited) process.Kill(entireProcessTree: true); }
                catch (InvalidOperationException) { }
                catch (Win32Exception) { }
                try { await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(1)); }
                catch (TimeoutException) { }
                catch (InvalidOperationException) { }
            }
        }
        finally { _capacity.Release(); }
    }

    private ProcessStartInfo CreateStartInfo()
    {
        var start = new ProcessStartInfo(_options.ExecutablePath)
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        start.Environment.Clear();
        // Windows process startup needs SystemRoot; no application configuration is inherited.
        if (OperatingSystem.IsWindows() && Environment.GetEnvironmentVariable("SystemRoot") is { } root)
            start.Environment["SystemRoot"] = root;
        foreach (var argument in new[] { "-v", "error", "-protocol_whitelist", "pipe", "-format_whitelist", "matroska,webm,mov", "-enable_drefs", "0", "-use_absolute_path", "0", "-max_streams", "32", "-count_packets", "-show_entries", "format=format_name:format_tags=major_brand:stream=codec_type,codec_name,nb_read_packets", "-of", "json", "-i", "pipe:0" })
            start.ArgumentList.Add(argument);
        return start;
    }

    private static async Task WriteInputAsync(Process process, byte[] bytes, CancellationToken token)
    {
        try { await process.StandardInput.BaseStream.WriteAsync(bytes, token); }
        catch (IOException) { /* The demuxer may reject input before consuming it. */ }
        finally { process.StandardInput.Close(); }
    }

    private static async Task<string> ReadBoundedAsync(Stream stream, int limit, CancellationToken token)
    {
        using var result = new MemoryStream();
        var buffer = new byte[2048];
        int count;
        while ((count = await stream.ReadAsync(buffer.AsMemory(), token)) != 0)
        {
            if (result.Length + count > limit) throw new InvalidOperationException("Inspector output exceeded its limit.");
            result.Write(buffer, 0, count);
        }
        return Encoding.UTF8.GetString(result.GetBuffer(), 0, (int)result.Length);
    }

    private static bool IsValid(string json, string contentType)
    {
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        if (!root.TryGetProperty("format", out var format) || !format.TryGetProperty("format_name", out var formatName) ||
            !root.TryGetProperty("streams", out var streams) || streams.ValueKind != JsonValueKind.Array || streams.GetArrayLength() == 0)
            return false;
        var names = formatName.GetString()?.Split(',') ?? [];
        var expectedFormat = contentType == "audio/webm" ? "matroska" : contentType == "audio/mp4" ? "mov" : "";
        var expectedCodec = contentType == "audio/webm" ? "opus" : "aac";
        if (!names.Contains(expectedFormat, StringComparer.Ordinal)) return false;
        if (contentType == "audio/mp4" &&
            (!format.TryGetProperty("tags", out var tags) || !tags.TryGetProperty("major_brand", out var brand) ||
             !new[] { "isom", "iso2", "mp41", "mp42", "M4A ", "M4B " }.Contains(brand.GetString(), StringComparer.Ordinal)))
            return false;
        foreach (var stream in streams.EnumerateArray())
        {
            if (!stream.TryGetProperty("codec_type", out var type) || type.GetString() != "audio" ||
                !stream.TryGetProperty("codec_name", out var codec) || codec.GetString() != expectedCodec ||
                !stream.TryGetProperty("nb_read_packets", out var packets) || !long.TryParse(packets.GetString(), out var count) || count <= 0)
                return false;
        }
        return true;
    }

    public void Dispose() => _capacity.Dispose();
}
