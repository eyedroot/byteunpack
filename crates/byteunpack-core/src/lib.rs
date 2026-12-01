use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use chrono::{DateTime, Utc};
use percent_encoding::{utf8_percent_encode, AsciiSet, CONTROLS};
use serde::{Deserialize, Serialize};
use sha2::Digest;
use std::{fmt, str::FromStr};

mod data_tools;
mod format_tools;
mod inspect_tools;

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
        "json" => json_tool(input, mode, options.secondary.as_deref()),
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
        "hex-ascii" => hex_to_ascii(input.to_owned())
            .ok_or_else(|| error("Invalid hex or decoded data is not ASCII")),
        "url" => url_tool(input, mode),
        "url-codec" => url_tool(input, if mode.is_empty() { "encode" } else { mode }),
        "time" => time_tool(input, mode),
        "jwt" => jwt_tool(input, mode, options.secondary.as_deref()),
        "ids" => ids_tool(input, mode, options.secondary.as_deref()),
        "hash" => hash_tool(input, mode),
        "diff" => Ok(similar::TextDiff::from_lines(
            input,
            options.secondary.as_deref().unwrap_or(""),
        )
        .unified_diff()
        .header("Input", "Compare")
        .to_string()),
        "html-preview" | "markdown-preview" => Ok(preview(tool, input)),
        "yaml-json" | "json-yaml" | "json-csv" | "csv-json" | "number-base" | "case" | "lines"
        | "html-entity" | "escape" | "php-json" | "json-php" | "php-serialize"
        | "php-unserialize" => data_tools::run(tool, input, options),
        "regex" | "string-inspect" | "cron" | "color" | "base64-image" | "qr" | "lorem"
        | "random" | "x509" => inspect_tools::run(tool, input, options),
        "html-format" | "css-format" | "js-format" | "erb-format" | "less-format"
        | "scss-format" | "xml-format" | "sql-format" | "html-jsx" | "svg-css" | "curl-code"
        | "json-code" => format_tools::run(tool, input, options),
        _ => Err(error(format!("Unknown tool: {tool}"))),
    }
}

fn json_tool(input: &str, mode: &str, secondary: Option<&str>) -> Result<String, ToolError> {
    use serde_json::Value;

    if mode == "jsonl" {
        let records: Result<Vec<Value>, _> = input
            .lines()
            .enumerate()
            .filter(|(_, line)| !line.trim().is_empty())
            .map(|(index, line)| {
                serde_json::from_str(line).map_err(|e| error(format!("Line {}: {e}", index + 1)))
            })
            .collect();
        return format_json(&records?);
    }
    let mut value: Value = serde_json::from_str(input).map_err(|e| error(e.to_string()))?;
    match mode {
        "" | "format" => format_json(&value),
        "sort" => {
            value.sort_all_objects();
            format_json(&value)
        }
        "path" => {
            let path = serde_json_path::JsonPath::parse(
                secondary
                    .filter(|path| !path.is_empty())
                    .ok_or_else(|| error("Enter a JSONPath expression"))?,
            )
            .map_err(|e| error(e.to_string()))?;
            format_json(&path.query(&value).all())
        }
        "minify" => serde_json::to_string(&value).map_err(|e| error(e.to_string())),
        "validate" => Ok("Valid JSON".into()),
        _ => Err(error("Unknown JSON mode")),
    }
}

fn format_json(value: &impl Serialize) -> Result<String, ToolError> {
    serde_json::to_string_pretty(value).map_err(|e| error(e.to_string()))
}

fn url_tool(input: &str, mode: &str) -> Result<String, ToolError> {
    match mode {
        "encode" => Ok(utf8_percent_encode(input, URI_COMPONENT).to_string()),
        "decode" | "decode-form" => {
            let form;
            let input = if mode == "decode-form" {
                form = input.replace('+', " ");
                &form
            } else {
                input
            };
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
            let url = url::Url::parse(input.trim()).map_err(|e| error(e.to_string()))?;
            let filename = url
                .path()
                .rsplit('/')
                .next()
                .filter(|part| !part.is_empty());
            let query: Vec<_> = url
                .query_pairs()
                .map(|(key, value)| serde_json::json!({"key": key, "value": value}))
                .collect();
            serde_json::to_string_pretty(&serde_json::json!({
                "scheme": url.scheme(), "username": url.username(), "password": url.password(),
                "host": url.host_str(), "port": url.port(), "path": url.path(),
                "query": query, "fragment": url.fragment(), "filename": filename,
                "extension": filename.and_then(|name| name.rsplit_once('.').map(|(_, ext)| ext))
            }))
            .map_err(|e| error(e.to_string()))
        }
        "query" => {
            use serde_json::{Map, Value};
            let input = input.trim();
            let full_url = url::Url::parse(input).ok();
            let query = if let Some(url) = &full_url {
                url.query().unwrap_or("")
            } else {
                input
                    .trim_start_matches('?')
                    .split('#')
                    .next()
                    .unwrap_or("")
            };
            let mut values = Map::new();
            for (key, value) in url::form_urlencoded::parse(query.as_bytes()) {
                let value = Value::String(value.into_owned());
                match values.entry(key.into_owned()) {
                    serde_json::map::Entry::Vacant(entry) => {
                        entry.insert(value);
                    }
                    serde_json::map::Entry::Occupied(mut entry) => {
                        let current = entry.get_mut();
                        if let Value::Array(items) = current {
                            items.push(value);
                        } else {
                            *current = Value::Array(vec![current.take(), value]);
                        }
                    }
                }
            }
            format_json(&values)
        }
        _ => Err(error("Unknown URL mode")),
    }
}

fn time_tool(input: &str, mode: &str) -> Result<String, ToolError> {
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
        let precision = match mode {
            "seconds" => 1,
            "milliseconds" => 1_000,
            "microseconds" => 1_000_000,
            "nanoseconds" => 1_000_000_000,
            "" | "auto" => match normalized.trim_start_matches(['-', '+']).len() {
                0..=10 => 1,
                11..=13 => 1_000,
                14..=16 => 1_000_000,
                _ => 1_000_000_000,
            },
            _ => return Err(error("Unknown timestamp unit")),
        };
        let seconds = value.div_euclid(precision);
        let nanos = (value.rem_euclid(precision) * (1_000_000_000 / precision)) as u32;
        DateTime::<Utc>::from_timestamp(seconds, nanos)
            .ok_or_else(|| error("Timestamp is outside the supported range"))?
    } else {
        DateTime::parse_from_rfc3339(input)
            .or_else(|_| DateTime::parse_from_rfc2822(input))
            .map(|date| date.with_timezone(&Utc))
            .or_else(|_| {
                chrono::NaiveDateTime::parse_from_str(input, "%Y-%m-%d %H:%M:%S")
                    .map(|date| date.and_utc())
            })
            .or_else(|_| {
                chrono::NaiveDate::parse_from_str(input, "%Y-%m-%d")
                    .map(|date| date.and_time(chrono::NaiveTime::MIN).and_utc())
            })
            .map_err(|_| {
                error("Enter a Unix timestamp, ISO 8601, RFC 2822, or UTC calendar date")
            })?
    };
    Ok(format!(
        "UTC: {}\nLocal: {}\nUnix seconds: {}\nUnix milliseconds: {}\nUnix microseconds: {}\nUnix nanoseconds: {}",
        datetime.to_rfc3339(),
        datetime.with_timezone(&chrono::Local).to_rfc3339(),
        datetime.timestamp(),
        datetime.timestamp_millis(),
        datetime.timestamp_micros(),
        datetime.timestamp_nanos_opt().map_or_else(|| "Out of range".to_owned(), |value| value.to_string())
    ))
}

fn jwt_tool(input: &str, mode: &str, key: Option<&str>) -> Result<String, ToolError> {
    use jsonwebtoken::{Algorithm, DecodingKey};

    let token: String = input.chars().filter(|ch| !ch.is_whitespace()).collect();
    let parts: Vec<_> = token.split('.').collect();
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
    let signature = if matches!(mode, "" | "inspect") {
        "Unverified"
    } else {
        let algorithm = match mode {
            "hs256" => Algorithm::HS256,
            "hs384" => Algorithm::HS384,
            "hs512" => Algorithm::HS512,
            "rs256" => Algorithm::RS256,
            "rs384" => Algorithm::RS384,
            "rs512" => Algorithm::RS512,
            "ps256" => Algorithm::PS256,
            "ps384" => Algorithm::PS384,
            "ps512" => Algorithm::PS512,
            "es256" => Algorithm::ES256,
            "es384" => Algorithm::ES384,
            "eddsa" => Algorithm::EdDSA,
            _ => return Err(error("Unknown JWT algorithm")),
        };
        let declared =
            jsonwebtoken::decode_header(&token).map_err(|_| error("Invalid JWT header"))?;
        if declared.alg != algorithm {
            return Err(error("JWT header does not match the selected algorithm"));
        }
        let key = key
            .filter(|key| !key.is_empty())
            .ok_or_else(|| error("Enter a verification key"))?;
        let verification_key = match algorithm {
            Algorithm::HS256 | Algorithm::HS384 | Algorithm::HS512 => {
                if key.trim_start().starts_with("-----BEGIN ") {
                    return Err(error("An HMAC secret must not be a PEM key"));
                }
                Ok(DecodingKey::from_secret(key.as_bytes()))
            }
            Algorithm::ES256 | Algorithm::ES384 => DecodingKey::from_ec_pem(key.as_bytes()),
            Algorithm::EdDSA => DecodingKey::from_ed_pem(key.as_bytes()),
            _ => DecodingKey::from_rsa_pem(key.as_bytes()),
        }
        .map_err(|_| error("Invalid verification key"))?;
        let message = token.rsplit_once('.').expect("checked JWT segments").0;
        let verified = jsonwebtoken::crypto::verify(
            parts[2],
            message.as_bytes(),
            &verification_key,
            algorithm,
        )
        .map_err(|_| error("Invalid JWT signature encoding or verification key"))?;
        if verified {
            "Verified"
        } else {
            "Invalid"
        }
    };
    format_json(&serde_json::json!({"signature": signature, "header": header, "payload": payload}))
}

fn ids_tool(input: &str, mode: &str, secondary: Option<&str>) -> Result<String, ToolError> {
    use uuid::Uuid;
    match mode {
        "" | "uuid" => Ok(uuid::Uuid::new_v4().to_string()),
        "ulid" => Ok(ulid::Ulid::new().to_string()),
        "uuid-v1" => {
            use rand::RngCore;
            let mut node = [0; 6];
            rand::rngs::OsRng.fill_bytes(&mut node);
            node[0] |= 1;
            Ok(Uuid::now_v1(&node).to_string())
        }
        "uuid-v3" | "uuid-v5" => {
            let namespace = secondary
                .filter(|value| !value.trim().is_empty())
                .map(|value| {
                    Uuid::parse_str(value.trim()).map_err(|_| error("Invalid namespace UUID"))
                })
                .transpose()?
                .unwrap_or(Uuid::NAMESPACE_URL);
            if input.is_empty() {
                return Err(error("Enter a name"));
            }
            let result = if mode == "uuid-v3" {
                Uuid::new_v3(&namespace, input.as_bytes())
            } else {
                Uuid::new_v5(&namespace, input.as_bytes())
            };
            Ok(result.to_string())
        }
        "objectid" => Ok(bson::oid::ObjectId::new().to_hex()),
        "nanoid" => {
            use rand::RngCore;
            let length = if input.trim().is_empty() {
                21
            } else {
                input
                    .trim()
                    .parse::<usize>()
                    .ok()
                    .filter(|length| (1..=1024).contains(length))
                    .ok_or_else(|| error("Enter a Nano ID length from 1 to 1024"))?
            };
            let mut bytes = vec![0u8; length];
            rand::rngs::OsRng.fill_bytes(&mut bytes);
            let alphabet = b"_-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
            Ok(bytes
                .into_iter()
                .map(|byte| char::from(alphabet[usize::from(byte & 63)]))
                .collect())
        }

        "decode" => {
            let value = input.trim();
            if let Ok(id) = uuid::Uuid::parse_str(value) {
                Ok(format!(
                    "Type: UUID\nValue: {id}\nVersion: {}\nVariant: {:?}",
                    id.get_version_num(),
                    id.get_variant()
                ))
            } else if let Ok(id) = bson::oid::ObjectId::parse_str(value) {
                let timestamp =
                    DateTime::<Utc>::from_timestamp_millis(id.timestamp().timestamp_millis())
                        .ok_or_else(|| {
                            error("ObjectID timestamp is outside the supported range")
                        })?;
                Ok(format!(
                    "Type: ObjectID\nValue: {id}\nTimestamp UTC: {}",
                    timestamp.to_rfc3339()
                ))
            } else if let Ok(id) = ulid::Ulid::from_str(value) {
                let timestamp = DateTime::<Utc>::from_timestamp_millis(id.timestamp_ms() as i64)
                    .ok_or_else(|| error("ULID timestamp is outside the supported range"))?;
                Ok(format!(
                    "Type: ULID\nValue: {id}\nTimestamp UTC: {}",
                    timestamp.to_rfc3339()
                ))
            } else if value.len() == 21
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
            {
                Ok(format!("Type: Nano ID (default alphabet)\nValue: {value}"))
            } else {
                Err(error(
                    "Invalid UUID, ULID, ObjectID, or default-length Nano ID",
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
        "sha224" => hex::encode(sha2::Sha224::digest(bytes)),
        "sha384" => hex::encode(sha2::Sha384::digest(bytes)),
        "sha512" => hex::encode(sha2::Sha512::digest(bytes)),
        "sha3-224" => hex::encode(sha3::Sha3_224::digest(bytes)),
        "sha3-256" => hex::encode(sha3::Sha3_256::digest(bytes)),
        "sha3-384" => hex::encode(sha3::Sha3_384::digest(bytes)),
        "sha3-512" => hex::encode(sha3::Sha3_512::digest(bytes)),
        "sha1" => hex::encode(sha1::Sha1::digest(bytes)),
        "md5" => hex::encode(md5::Md5::digest(bytes)),
        "keccak256" => hex::encode(sha3::Keccak256::digest(bytes)),
        _ => return Err(error("Unknown hash algorithm")),
    })
}

fn preview(tool: &str, input: &str) -> String {
    let markdown;
    let html = if tool == "markdown-preview" {
        markdown = {
            use pulldown_cmark::{html, Options, Parser};
            let options = Options::ENABLE_TABLES
                | Options::ENABLE_TASKLISTS
                | Options::ENABLE_STRIKETHROUGH
                | Options::ENABLE_FOOTNOTES;
            let mut result = String::new();
            html::push_html(&mut result, Parser::new_ext(input, options));
            result
        };
        &markdown
    } else {
        input
    };
    ammonia::Builder::default()
        .rm_tag_attributes("a", &["href"])
        .add_generic_attributes(["style"])
        .clean(html)
        .to_string()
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

    #[test]
    fn jwt_signature_verification_uses_the_selected_algorithm_and_key() {
        use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
        let secret = b"byteunpack-test-only-key-32-bytes";
        let token = encode(
            &Header::new(Algorithm::HS256),
            &serde_json::json!({"sub": "test"}),
            &EncodingKey::from_secret(secret),
        )
        .unwrap();
        let options = |mode: &str, key: &str| RunOptions {
            mode: Some(mode.to_owned()),
            secondary: Some(key.to_owned()),
        };
        let correct = options("hs256", std::str::from_utf8(secret).unwrap());
        assert!(run_tool("jwt", &token, &correct)
            .unwrap()
            .contains("\"Verified\""));
        assert!(run_tool(
            "jwt",
            &token,
            &options("hs256", "a-different-test-key-32-bytes")
        )
        .unwrap()
        .contains("\"Invalid\""));
        assert!(run_tool("jwt", &token, &options("rs256", "unused")).is_err());
    }

    #[test]
    fn previews_keep_content_without_active_markup_or_navigation() {
        let input =
            "<a href=\"https://example.com\" onclick=\"test()\">Safe</a><script>evil()</script>";
        let output = run("html-preview", input, "").unwrap();
        assert!(output.contains("Safe"));
        assert!(
            !output.contains("href") && !output.contains("onclick") && !output.contains("evil")
        );
        assert!(run("markdown-preview", "| a |\n| --- |\n| b |", "")
            .unwrap()
            .contains("<table>"));
    }

    #[test]
    fn jsonpath_query_and_url_arrays_preserve_values() {
        let options = RunOptions {
            mode: Some("path".into()),
            secondary: Some("$.items[*].id".into()),
        };
        assert_eq!(
            run_tool("json", r#"{"items":[{"id":2},{"id":3}]}"#, &options).unwrap(),
            "[\n  2,\n  3\n]"
        );
        assert_eq!(run("url", "https://example.com/#x", "query").unwrap(), "{}");
        let result = run("url", "?value=a&value=b", "query").unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&result).unwrap(),
            serde_json::json!({"value": ["a", "b"]})
        );
    }
}
