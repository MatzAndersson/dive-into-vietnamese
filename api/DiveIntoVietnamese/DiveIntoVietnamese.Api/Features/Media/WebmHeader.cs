namespace DiveIntoVietnamese.Api.Features.Media;

// Reads only the EBML header and its direct children; stream validation belongs to FFprobe.
internal static class WebmHeader
{
    private const int MaximumHeaderBytes = 4096;
    private const ulong EbmlId = 0x1A45DFA3;
    private const ulong DocTypeId = 0x4282;

    public static bool IsWebm(ReadOnlySpan<byte> bytes)
    {
        var offset = 0;
        if (!TryReadVint(bytes, ref offset, true, out var id, out _) || id != EbmlId ||
            !TryReadVint(bytes, ref offset, false, out var size, out var unknown) || unknown ||
            size > (ulong)(MaximumHeaderBytes - offset) || size > (ulong)(bytes.Length - offset))
            return false;

        var end = offset + (int)size;
        var header = bytes[..end];
        var found = false;
        while (offset < end)
        {
            if (!TryReadVint(header, ref offset, true, out id, out _) ||
                !TryReadVint(header, ref offset, false, out size, out unknown) || unknown ||
                size > (ulong)(end - offset))
                return false;
            if (id == DocTypeId)
            {
                if (found || size != 4 || !header.Slice(offset, 4).SequenceEqual("webm"u8)) return false;
                found = true;
            }
            offset += (int)size;
        }
        return found;
    }

    private static bool TryReadVint(ReadOnlySpan<byte> data, ref int offset, bool isId, out ulong value, out bool unknown)
    {
        value = 0;
        unknown = false;
        if (offset >= data.Length || data[offset] == 0) return false;
        var first = data[offset];
        var mask = 0x80;
        var length = 1;
        while ((first & mask) == 0) { mask >>= 1; length++; }
        if (length > (isId ? 4 : 8) || length > data.Length - offset) return false;
        value = (ulong)(isId ? first : first & (mask - 1));
        for (var i = 1; i < length; i++) value = (value << 8) | data[offset + i];
        offset += length;
        if (!isId) unknown = value == ((1UL << (7 * length)) - 1);
        return true;
    }
}
