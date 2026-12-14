using DiveIntoVietnamese.Api.Features.Media;

namespace DiveIntoVietnamese.Tests.Features.Media;

public class WebmHeaderTests
{
    private static byte[] Header(params byte[] children) => [0x1a, 0x45, 0xdf, 0xa3, (byte)(0x80 | children.Length), .. children];
    private static readonly byte[] DocType = [0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d];

    [Fact]
    public void ReadsOnlyWellFormedHeaderWithOneExactDocType()
    {
        Assert.True(WebmHeader.IsWebm(Header(DocType)));
        Assert.True(WebmHeader.IsWebm([0x1a, 0x45, 0xdf, 0xa3, 0x40, 0x07, .. DocType]));
        Assert.False(WebmHeader.IsWebm(Header()));
        Assert.False(WebmHeader.IsWebm(Header([.. DocType, .. DocType])));
        Assert.False(WebmHeader.IsWebm(Header([0x42, 0x82, 0x84, 0x57, 0x65, 0x62, 0x6d])));
        Assert.False(WebmHeader.IsWebm(Header([0x42, 0x82, 0xff])));
        Assert.False(WebmHeader.IsWebm(Header([0x42, 0x82, 0x00])));
        Assert.False(WebmHeader.IsWebm(Header([0x42, 0x82, 0x85, 0x77])));
        Assert.False(WebmHeader.IsWebm([0x1a, 0x45, 0xdf, 0xa3, 0xff]));
        Assert.False(WebmHeader.IsWebm([0x1a, 0x45, 0xdf, 0xa3, 0x40]));
        Assert.False(WebmHeader.IsWebm(Header(DocType)[..^1]));
    }

    [Fact]
    public void EnforcesFourKibibyteHeaderLimit()
    {
        // Header bytes: 4-byte ID, 2-byte size, 7-byte DocType, 3-byte Void header, padding.
        byte[] AtLimit(int total)
        {
            var data = new byte[total];
            new byte[] { 0x1a, 0x45, 0xdf, 0xa3, 0x40, 0x00 }.CopyTo(data, 0);
            var contentSize = total - 6;
            data[4] = (byte)(0x40 | (contentSize >> 8)); data[5] = (byte)contentSize;
            DocType.CopyTo(data, 6);
            var padding = total - 16;
            data[13] = 0xec; data[14] = (byte)(0x40 | (padding >> 8)); data[15] = (byte)padding;
            return data;
        }
        Assert.True(WebmHeader.IsWebm(AtLimit(4096)));
        Assert.False(WebmHeader.IsWebm(AtLimit(4097)));
    }
}
