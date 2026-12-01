#![forbid(unsafe_code)]

pub fn base64_encode(input: String) -> Result<String, String> {
    Ok(byteunpack_core::base64_encode(input))
}

pub fn base64_decode(input: String) -> Result<Option<String>, String> {
    Ok(byteunpack_core::base64_decode(input))
}

pub fn ascii_to_hex(input: String) -> Result<Option<String>, String> {
    Ok(byteunpack_core::ascii_to_hex(input))
}

pub fn hex_to_ascii(input: String) -> Result<Option<String>, String> {
    Ok(byteunpack_core::hex_to_ascii(input))
}
