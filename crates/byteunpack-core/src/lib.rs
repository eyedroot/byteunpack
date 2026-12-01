use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use chrono::{DateTime, Utc};
use percent_encoding::{utf8_percent_encode, AsciiSet, CONTROLS};
use serde::{Deserialize, Serialize};
use sha2::Digest;
use std::{fmt, str::FromStr};

const URI_COMPONENT: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'!')
    .add(b'"')
    .add(b'#')
    .add(b'$')
    .add(b'%')
    .add(b'&')
    .add(b'\'')
    .add(b'(')
    .add(b')')
    .add(b'*')
    .add(b'+')
    .add(b',')
    .add(b'/')
    .add(b':')
    .add(b';')
    .add(b'=')
    .add(b'?')
    .add(b'@')
    .add(b'[')
    .add(b']')
    .add(b'{')
    .add(b'}')
    .add(b'\\')
    .add(b'^')
    .add(b'`')
    .add(b'|')
    .add(b'<')
    .add(b'>');

#[derive(Debug, Default, Clone, Deserialize, Serialize)]
pub struct RunOptions {
    pub mode: Option<String>,
    pub secondary: Option<String>,
}

#[derive(Debug)]
pub struct ToolError(pub String);

impl fmt::Display for ToolError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for ToolError {}

fn error(message: impl Into<String>) -> ToolError {
    ToolError(message.into())
}

pub fn base64_encode(input: String) -> String {
    STANDARD.encode(input.as_bytes())
}
pub fn base64_decode(input: String) -> Option<String> {
    String::from_utf8(STANDARD.decode(input).ok()?).ok()
}
pub fn ascii_to_hex(input: String) -> Option<String> {
    input.is_ascii().then(|| hex::encode(input.as_bytes()))
}
pub fn hex_to_ascii(input: String) -> Option<String> {
    let bytes = hex::decode(input).ok()?;
    if !bytes.is_ascii() {
        return None;
    }
    String::from_utf8(bytes).ok()
}

pub fn run_tool(tool: &str, input: &str, options: &RunOptions) -> Result<String, ToolError> {
    let mode = options.mode.as_deref().unwrap_or("");
    match tool {
        "json" => json_tool(input, mode),
        "base64" => match mode {
            "" | "encode" => Ok(base64_encode(input.to_owned())),
            "decode" => base64_decode(input.to_owned())
                .ok_or_else(|| error("Invalid Base64 or decoded data is not UTF-8")),
            _ => Err(error("Unknown Base64 mode")),
        },
        "hex" => match mode {
            "" | "encode" => ascii_to_hex(input.to_owned())
                .ok_or_else(|| error("Input must contain ASCII characters only")),
            "decode" => hex_to_ascii(input.to_owned())
                .ok_or_else(|| error("Invalid hex or decoded data is not ASCII")),
            _ => Err(error("Unknown hex mode")),
        },
        "url" => url_tool(input, mode),
        "time" => time_tool(input),
        "jwt" => jwt_tool(input),
        "ids" => ids_tool(input, mode),
        "hash" => hash_tool(input, mode),
        "diff" => Ok(similar::TextDiff::from_lines(
            input,
            options.secondary.as_deref().unwrap_or(""),
        )
        .unified_diff()
        .header("Input", "Compare")
        .to_string()),
        _ => Err(error(format!("Unknown tool: {tool}"))),
    }
}

fn json_tool(input: &str, mode: &str) -> Result<String, ToolError> {
    let value: serde_json::Value = serde_json::from_str(input).map_err(|e| error(e.to_string()))?;
    match mode {
        "" | "format" => serde_json::to_string_pretty(&value).map_err(|e| error(e.to_string())),
        "minify" => serde_json::to_string(&value).map_err(|e| error(e.to_string())),
        "validate" => Ok("Valid JSON".into()),
        _ => Err(error("Unknown JSON mode")),
    }
}

fn url_tool(input: &str, mode: &str) -> Result<String, ToolError> {
    match mode {
        "encode" => Ok(utf8_percent_encode(input, URI_COMPONENT).to_string()),
        "decode" => {
            let bytes = input.as_bytes();
            let mut i = 0;
            while i < bytes.len() {
                if bytes[i] == b'%' {
                    if i + 2 >= bytes.len()
                        || !bytes[i + 1].is_ascii_hexdigit()
                        || !bytes[i + 2].is_ascii_hexdigit()
                    {
                        return Err(error("Invalid percent escape"));
                    }
                    i += 3;
                } else {
                    i += 1;
                }
            }
            percent_encoding::percent_decode_str(input)
                .decode_utf8()
                .map(|s| s.into_owned())
                .map_err(|_| error("Decoded URL is not UTF-8"))
        }
        "" | "parse" => {
            let url = url::Url::parse(input).map_err(|e| error(e.to_string()))?;
            let query: Vec<_> = url
                .query_pairs()
                .map(|(key, value)| serde_json::json!({"key": key, "value": value}))
                .collect();
            serde_json::to_string_pretty(&serde_json::json!({
                "scheme": url.scheme(), "username": url.username(), "password": url.password(),
                "host": url.host_str(), "port": url.port(), "path": url.path(),
                "query": query, "fragment": url.fragment()
            }))
            .map_err(|e| error(e.to_string()))
        }
        _ => Err(error("Unknown URL mode")),
    }
}

fn time_tool(input: &str) -> Result<String, ToolError> {
    let input = input.trim();
    let digits = input.trim_start_matches(['-', '+']);
    let groups: Vec<_> = digits.split(',').collect();
    let valid_grouping = groups.len() > 1
        && (1..=3).contains(&groups[0].len())
        && groups
            .iter()
            .all(|group| group.bytes().all(|byte| byte.is_ascii_digit()))
        && groups[1..].iter().all(|group| group.len() == 3);
    let normalized = if valid_grouping {
        input.replace(',', "")
    } else {
        input.to_owned()
    };
    let datetime = if let Ok(value) = normalized.parse::<i64>() {
        let (seconds, nanos) = if normalized.trim_start_matches(['-', '+']).len() > 10 {
            (
                value.div_euclid(1000),
                value.rem_euclid(1000) as u32 * 1_000_000,
            )
        } else {
            (value, 0)
        };
        DateTime::<Utc>::from_timestamp(seconds, nanos)
            .ok_or_else(|| error("Timestamp is outside the supported range"))?
    } else {
        DateTime::parse_from_rfc3339(input)
            .map_err(|e| error(e.to_string()))?
            .with_timezone(&Utc)
    };
    Ok(format!(
        "UTC: {}\nUnix seconds: {}\nUnix milliseconds: {}",
        datetime.to_rfc3339(),
        datetime.timestamp(),
        datetime.timestamp_millis()
    ))
}

fn jwt_tool(input: &str) -> Result<String, ToolError> {
    let parts: Vec<_> = input.trim().split('.').collect();
    if parts.len() != 3 {
        return Err(error("JWT must contain three dot-separated parts"));
    }
    let parse_part = |part: &str| -> Result<serde_json::Value, ToolError> {
        let bytes = URL_SAFE_NO_PAD
            .decode(part)
            .map_err(|_| error("Invalid JWT Base64URL encoding"))?;
        serde_json::from_slice(&bytes).map_err(|e| error(format!("Invalid JWT JSON: {e}")))
    };
    let header = parse_part(parts[0])?;
    let payload = parse_part(parts[1])?;
    if !header.is_object() || !payload.is_object() {
        return Err(error("JWT header and payload must be JSON objects"));
    }
    serde_json::to_string_pretty(
        &serde_json::json!({"signature": "Unverified", "header": header, "payload": payload}),
    )
    .map_err(|e| error(e.to_string()))
}

fn ids_tool(input: &str, mode: &str) -> Result<String, ToolError> {
    match mode {
        "" | "uuid" => Ok(uuid::Uuid::new_v4().to_string()),
        "ulid" => Ok(ulid::Ulid::new().to_string()),
        "decode" => {
            let value = input.trim();
            if let Ok(id) = uuid::Uuid::parse_str(value) {
                Ok(format!(
                    "Type: UUID\nValue: {id}\nVersion: {}\nVariant: {:?}",
                    id.get_version_num(),
                    id.get_variant()
                ))
            } else {
                let id = ulid::Ulid::from_str(value).map_err(|_| error("Invalid UUID or ULID"))?;
                let timestamp = DateTime::<Utc>::from_timestamp_millis(id.timestamp_ms() as i64)
                    .ok_or_else(|| error("ULID timestamp is outside the supported range"))?;
                Ok(format!(
                    "Type: ULID\nValue: {id}\nTimestamp UTC: {}",
                    timestamp.to_rfc3339()
                ))
            }
        }
        _ => Err(error("Unknown ID mode")),
    }
}

fn hash_tool(input: &str, mode: &str) -> Result<String, ToolError> {
    let bytes = input.as_bytes();
    Ok(match mode {
        "" | "sha256" => hex::encode(sha2::Sha256::digest(bytes)),
        "sha512" => hex::encode(sha2::Sha512::digest(bytes)),
        "sha1" => hex::encode(sha1::Sha1::digest(bytes)),
        "md5" => hex::encode(md5::Md5::digest(bytes)),
        "keccak256" => hex::encode(sha3::Keccak256::digest(bytes)),
        _ => return Err(error("Unknown hash algorithm")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn run(tool: &str, input: &str, mode: &str) -> Result<String, ToolError> {
        run_tool(
            tool,
            input,
            &RunOptions {
                mode: Some(mode.into()),
                secondary: None,
            },
        )
    }
    #[test]
    fn base64_contract() {
        assert_eq!(base64_encode("안녕".into()), "7JWI64WV");
        assert_eq!(base64_decode("7JWI64WV".into()).as_deref(), Some("안녕"));
        assert_eq!(base64_decode("YQ".into()), None);
        assert_eq!(base64_decode("/w==".into()), None);
    }
    #[test]
    fn ascii_hex_contract() {
        assert_eq!(
            ascii_to_hex("Hello!".into()).as_deref(),
            Some("48656c6c6f21")
        );
        assert_eq!(
            hex_to_ascii("48656C6c6f21".into()).as_deref(),
            Some("Hello!")
        );
        for invalid in ["f", "gg", "ff", "41 42"] {
            assert_eq!(hex_to_ascii(invalid.into()), None);
        }
        assert_eq!(ascii_to_hex("한".into()), None);
    }
    #[test]
    fn json_modes_and_error() {
        assert_eq!(
            run("json", "{\"b\":2,\"a\":1}", "minify").unwrap(),
            "{\"b\":2,\"a\":1}"
        );
        assert_eq!(run("json", "null", "validate").unwrap(), "Valid JSON");
        assert!(run("json", "{", "format").is_err());
        assert_eq!(
            run(
                "json",
                "{\"z\":123456789012345678901234567890,\"a\":1}",
                "minify"
            )
            .unwrap(),
            "{\"z\":123456789012345678901234567890,\"a\":1}"
        );
    }
    #[test]
    fn url_utf8_and_invalid_escapes() {
        let encoded = run("url", "안녕 +", "encode").unwrap();
        assert_eq!(run("url", &encoded, "decode").unwrap(), "안녕 +");
        assert!(run("url", "%XX", "decode").is_err());
        assert!(run("url", "%ff", "decode").is_err());
    }
    #[test]
    fn timestamp_seconds_milliseconds_and_rfc3339_agree() {
        assert_eq!(
            run("time", "0", "").unwrap(),
            run("time", "1970-01-01T00:00:00Z", "").unwrap()
        );
        assert!(run("time", "1700000000123", "")
            .unwrap()
            .contains("Unix milliseconds: 1700000000123"));
        assert!(run("time", "bad", "").is_err());
        assert_eq!(
            run("time", "1,700,000,000", "").unwrap(),
            run("time", "1700000000", "").unwrap()
        );
        assert_eq!(
            run("time", "-1,700,000,000,123", "").unwrap(),
            run("time", "-1700000000123", "").unwrap()
        );
        assert!(run("time", "17,00,000", "").is_err());
    }
    #[test]
    fn jwt_is_explicitly_unverified() {
        let token = "eyJhbGciOiJub25lIn0.eyJzdWIiOiIxMjMifQ.";
        let result = run("jwt", token, "").unwrap();
        assert!(result.contains("Unverified"));
        assert!(result.contains("123"));
        assert!(run("jwt", "bad.token", "").is_err());
    }
    #[test]
    fn hash_known_vectors() {
        assert_eq!(
            run("hash", "abc", "sha256").unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            run("hash", "abc", "md5").unwrap(),
            "900150983cd24fb0d6963f7d28e17f72"
        );
        assert_eq!(
            run("hash", "", "keccak256").unwrap(),
            "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"
        );
    }
    #[test]
    fn id_round_trip() {
        for mode in ["uuid", "ulid"] {
            let id = run("ids", "", mode).unwrap();
            assert!(run("ids", &id, "decode").unwrap().contains(&id));
        }
    }
    #[test]
    fn unified_diff_reports_changes() {
        let result = run_tool(
            "diff",
            "one\ntwo\n",
            &RunOptions {
                secondary: Some("one\nthree\n".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(result.contains("-two"));
        assert!(result.contains("+three"));
    }
}
