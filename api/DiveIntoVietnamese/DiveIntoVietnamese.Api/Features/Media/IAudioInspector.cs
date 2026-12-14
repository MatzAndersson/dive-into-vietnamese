namespace DiveIntoVietnamese.Api.Features.Media;

public enum AudioInspectionResult { Valid, Invalid, Unavailable }

public interface IAudioInspector
{
    Task<AudioInspectionResult> InspectAsync(byte[] bytes, string contentType, CancellationToken cancellationToken);
}

// Until a real inspector is configured, audio uploads must not bypass inspection.
public sealed class UnavailableAudioInspector : IAudioInspector
{
    public Task<AudioInspectionResult> InspectAsync(byte[] bytes, string contentType, CancellationToken cancellationToken) =>
        Task.FromResult(AudioInspectionResult.Unavailable);
}
