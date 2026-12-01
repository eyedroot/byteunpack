import Foundation

public func base64Encode(input: String) -> String {
    Data(input.utf8).base64EncodedString()
}

public func base64Decode(input: String) -> String? {
    guard let data = Data(base64Encoded: input),
          data.base64EncodedString() == input else {
        return nil
    }
    return String(data: data, encoding: .utf8)
}

public func asciiToHex(input: String) -> String? {
    let bytes = input.utf8
    guard bytes.allSatisfy({ $0 < 128 }) else { return nil }
    return bytes.map { String(format: "%02x", Int($0)) }.joined()
}

public func hexToAscii(input: String) -> String? {
    let bytes = Array(input.utf8)
    guard bytes.count.isMultiple(of: 2),
          bytes.allSatisfy({ (48...57).contains($0) || (65...70).contains($0) || (97...102).contains($0) })
    else { return nil }

    var output = [UInt8]()
    for index in stride(from: 0, to: bytes.count, by: 2) {
        let digits = String(decoding: bytes[index..<index + 2], as: UTF8.self)
        guard let decoded = UInt8(digits, radix: 16), decoded < 128 else { return nil }
        output.append(decoded)
    }
    return String(decoding: output, as: UTF8.self)
}
