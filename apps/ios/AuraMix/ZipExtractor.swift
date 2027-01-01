import Compression
import Foundation

enum ZipExtractionError: LocalizedError {
    case invalidArchive
    case unsupportedCompression(UInt16)
    case unsafeEntry(String)
    case decompressionFailed(String)

    var errorDescription: String? {
        switch self {
        case .invalidArchive:
            return "The update bundle is not a valid ZIP archive"
        case .unsupportedCompression(let method):
            return "Unsupported ZIP compression method \(method)"
        case .unsafeEntry(let name):
            return "Unsafe archive entry: \(name)"
        case .decompressionFailed(let name):
            return "Failed to unpack \(name)"
        }
    }
}

/// Minimal ZIP reader used for in-app web bundle updates. Handles stored entries and
/// raw-deflate entries, which covers archives produced by Info-ZIP `zip` on CI.
enum ZipExtractor {
    static func extract(_ archiveURL: URL, to destination: URL) throws {
        let data = try Data(contentsOf: archiveURL)
        let fm = FileManager.default
        try fm.createDirectory(at: destination, withIntermediateDirectories: true)

        guard let eocd = findEndOfCentralDirectory(in: data) else {
            throw ZipExtractionError.invalidArchive
        }
        let entryCount = Int(readUInt16(data, eocd + 10))
        let directorySize = Int(readUInt32(data, eocd + 12))
        let directoryOffset = Int(readUInt32(data, eocd + 16))
        guard directoryOffset >= 0, directorySize >= 0, directoryOffset + directorySize <= data.count else {
            throw ZipExtractionError.invalidArchive
        }

        let destinationPath = destination.standardizedFileURL.path
        var cursor = directoryOffset
        for _ in 0..<entryCount {
            guard cursor + 46 <= data.count, readUInt32(data, cursor) == 0x02014b50 else {
                throw ZipExtractionError.invalidArchive
            }
            let method = readUInt16(data, cursor + 10)
            let compressedSize = Int(readUInt32(data, cursor + 20))
            let uncompressedSize = Int(readUInt32(data, cursor + 24))
            let nameLength = Int(readUInt16(data, cursor + 28))
            let extraLength = Int(readUInt16(data, cursor + 30))
            let commentLength = Int(readUInt16(data, cursor + 32))
            let localOffset = Int(readUInt32(data, cursor + 42))
            guard cursor + 46 + nameLength <= data.count else {
                throw ZipExtractionError.invalidArchive
            }
            let nameData = data.subdata(in: (cursor + 46)..<(cursor + 46 + nameLength))
            let rawName = String(data: nameData, encoding: .utf8) ?? ""
            cursor += 46 + nameLength + extraLength + commentLength

            var name = rawName.replacingOccurrences(of: "\\", with: "/")
            while name.hasPrefix("./") { name.removeFirst(2) }
            if name.isEmpty || name == "." || name.hasPrefix("__MACOSX/") { continue }
            if name.hasPrefix("/") || name.split(separator: "/").contains("..") {
                throw ZipExtractionError.unsafeEntry(rawName)
            }

            let target = destination.appendingPathComponent(name)
            if name.hasSuffix("/") {
                try fm.createDirectory(at: target, withIntermediateDirectories: true)
                continue
            }

            guard localOffset + 30 <= data.count, readUInt32(data, localOffset) == 0x04034b50 else {
                throw ZipExtractionError.invalidArchive
            }
            let localNameLength = Int(readUInt16(data, localOffset + 26))
            let localExtraLength = Int(readUInt16(data, localOffset + 28))
            let dataStart = localOffset + 30 + localNameLength + localExtraLength
            guard compressedSize >= 0, dataStart + compressedSize <= data.count else {
                throw ZipExtractionError.invalidArchive
            }
            let payload = data.subdata(in: dataStart..<(dataStart + compressedSize))
            let output: Data
            switch method {
            case 0:
                output = payload
            case 8:
                output = try inflateRaw(payload, expectedSize: uncompressedSize, name: name)
            default:
                throw ZipExtractionError.unsupportedCompression(method)
            }
            guard target.standardizedFileURL.path.hasPrefix(destinationPath) else {
                throw ZipExtractionError.unsafeEntry(rawName)
            }
            try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            try output.write(to: target, options: .atomic)
        }
    }

    private static func inflateRaw(_ payload: Data, expectedSize: Int, name: String) throws -> Data {
        guard expectedSize > 0 else { return Data() }
        var output = Data(count: expectedSize)
        var written = 0
        payload.withUnsafeBytes { (sourceRaw: UnsafeRawBufferPointer) in
            output.withUnsafeMutableBytes { (destRaw: UnsafeMutableRawBufferPointer) in
                guard let source = sourceRaw.bindMemory(to: UInt8.self).baseAddress,
                      let dest = destRaw.bindMemory(to: UInt8.self).baseAddress else { return }
                written = compression_decode_buffer(
                    dest,
                    expectedSize,
                    source,
                    payload.count,
                    nil,
                    COMPRESSION_ZLIB
                )
            }
        }
        guard written == expectedSize else {
            throw ZipExtractionError.decompressionFailed(name)
        }
        return output
    }

    private static func findEndOfCentralDirectory(in data: Data) -> Int? {
        guard data.count >= 22 else { return nil }
        let signature: UInt32 = 0x06054b50
        let lowestOffset = max(0, data.count - 22 - 65535)
        var offset = data.count - 22
        while offset >= lowestOffset {
            if readUInt32(data, offset) == signature { return offset }
            offset -= 1
        }
        return nil
    }

    private static func readUInt16(_ data: Data, _ offset: Int) -> UInt16 {
        UInt16(data[offset]) | (UInt16(data[offset + 1]) << 8)
    }

    private static func readUInt32(_ data: Data, _ offset: Int) -> UInt32 {
        UInt32(data[offset])
            | (UInt32(data[offset + 1]) << 8)
            | (UInt32(data[offset + 2]) << 16)
            | (UInt32(data[offset + 3]) << 24)
    }
}
