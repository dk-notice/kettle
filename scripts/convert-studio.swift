// Turns the studio photograph (a Radiance .hdr or an OpenEXR .exr) into the plain numbers the
// page loads:
//   swift scripts/convert-studio.swift <name_4k.exr> src/render/<name>.rgba16f
// Run once, by hand, on a Mac; the result is committed (ASSETS.md). macOS's own ImageIO reads
// the file, so the project holds no decoder of its own, and the page reads no outside format:
// the output is nothing but 16-bit floats, red, green, blue and alpha for each pixel, rows from
// the top, at half the photograph's width and height (each pixel the mean of four).

import CoreGraphics
import Foundation
import ImageIO

let arguments = CommandLine.arguments
guard arguments.count == 3 else {
    print("usage: swift scripts/convert-studio.swift <in.hdr or in.exr> <out.rgba16f>")
    exit(1)
}
guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: arguments[1]) as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
      // Extended linear sRGB keeps values above 1: a room's lamps are tens to hundreds of times
      // brighter than its walls (brightest 113 in Boiler Room, 52 in Monochrome Studio 02, 524
      // in Studio Small 09; 10 in the sky Qwantani Dusk 2, whose sun has set).
      let space = CGColorSpace(name: CGColorSpace.extendedLinearSRGB) else {
    print("could not read \(arguments[1])")
    exit(1)
}
let width = image.width, height = image.height
guard width % 2 == 0, height % 2 == 0 else {
    print("the image's size must be even, not \(width) x \(height)")
    exit(1)
}
var pixels = [Float](repeating: 0, count: width * height * 4)
let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
    // A bitmap context's first row is the image's top.
    guard let context = CGContext(
        data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 32,
        bytesPerRow: width * 16, space: space,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            | CGBitmapInfo.floatComponents.rawValue
            | CGBitmapInfo.byteOrder32Little.rawValue) else { return false }
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    return true
}
guard drawn else {
    print("could not decode \(arguments[1])")
    exit(1)
}

let halfWidth = width / 2, halfHeight = height / 2
var out = [Float16](repeating: 1, count: halfWidth * halfHeight * 4)
var brightest: Float = 0
for y in 0..<halfHeight {
    for x in 0..<halfWidth {
        for c in 0..<3 {
            var sum: Float = 0
            for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                sum += pixels[((2 * y + dy) * width + 2 * x + dx) * 4 + c]
            }
            // No light is negative, and a 16-bit float holds up to 65504.
            let mean = min(max(sum / 4, 0), 65504)
            brightest = max(brightest, mean)
            out[(y * halfWidth + x) * 4 + c] = Float16(mean)
        }
    }
}
let data = out.withUnsafeBufferPointer { Data(buffer: $0) }
try data.write(to: URL(fileURLWithPath: arguments[2]))
print("\(halfWidth) x \(halfHeight), \(data.count) bytes, brightest value \(brightest)")
