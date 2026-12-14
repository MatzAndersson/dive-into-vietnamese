// Test-only executable: inspect the launch configuration or simulate a stalled probe.
if (Console.OpenStandardInput().ReadByte() == 255)
{
    string[] required = ["-protocol_whitelist", "pipe", "-format_whitelist", "matroska,webm,mov", "-enable_drefs", "-use_absolute_path", "-max_streams", "-count_packets", "pipe:0"];
    if (required.All(args.Contains) && Environment.GetEnvironmentVariable("FFPROBE_TEST_SECRET") is null &&
        args[Array.IndexOf(args, "-enable_drefs") + 1] == "0" && args[Array.IndexOf(args, "-use_absolute_path") + 1] == "0")
        Console.Write("{\"format\":{\"format_name\":\"mov\",\"tags\":{\"major_brand\":\"isom\"}},\"streams\":[{\"codec_type\":\"audio\",\"codec_name\":\"aac\",\"nb_read_packets\":\"1\"}]}");
    return;
}
await Task.Delay(TimeSpan.FromMinutes(2));
