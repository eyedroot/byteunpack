use crate::{error, RunOptions, ToolError};
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::Utc;
use image::{DynamicImage, ImageFormat, ImageReader, Luma};
use rand::{rngs::OsRng, Rng};
use regex::RegexBuilder;
use serde::Deserialize;
use serde_json::json;
use std::{io::Cursor, str::FromStr};
use unicode_segmentation::UnicodeSegmentation;
use x509_parser::prelude::{parse_x509_certificate, parse_x509_pem};

const MAX_INPUT_BYTES: usize = 8 * 1024 * 1024;

pub(crate) fn run(tool: &str, input: &str, options: &RunOptions) -> Result<String, ToolError> {
    let mode = options.mode.as_deref().unwrap_or("");
    match tool {
        "regex" => regex_tool(input, mode, options.secondary.as_deref().unwrap_or("")),
        "string-inspect" => string_inspect(input, options.secondary.as_deref()),
        "cron" => cron_tool(input, options.secondary.as_deref()),
        "color" => color_tool(input),
        "base64-image" => image_tool(input, mode),
        "qr" => qr_tool(input, mode, options.secondary.as_deref()),
        "lorem" => lorem_tool(input, mode),
        "random" => random_tool(input, mode),
        "x509" => x509_tool(input),
        _ => Err(error(format!("Unknown tool: {tool}"))),
    }
}

#[derive(Deserialize)]
struct RegexOptions {
    pattern: String,
    #[serde(default)]
    flags: String,
    #[serde(default)]
    replacement: String,
}

fn regex_tool(input: &str, mode: &str, secondary: &str) -> Result<String, ToolError> {
    if input.len() > MAX_INPUT_BYTES || secondary.len() > 16 * 1024 {
        return Err(error("Input or pattern is too large"));
    }
    let args: RegexOptions = if secondary.trim_start().starts_with('{') {
        serde_json::from_str(secondary).map_err(|e| error(format!("Invalid regex options: {e}")))?
    } else {
        RegexOptions {
            pattern: secondary.to_owned(),
            flags: String::new(),
            replacement: String::new(),
        }
    };
    if args
        .flags
        .chars()
        .any(|c| !matches!(c, 'i' | 'm' | 's' | 'g'))
    {
        return Err(error("Supported flags: i, m, s, g"));
    }
    let regex = RegexBuilder::new(&args.pattern)
        .case_insensitive(args.flags.contains('i'))
        .multi_line(args.flags.contains('m'))
        .dot_matches_new_line(args.flags.contains('s'))
        .size_limit(1_000_000)
        .build()
        .map_err(|e| error(format!("Invalid regular expression: {e}")))?;
    match mode {
        "" | "find" => {
            let matches: Vec<_> = regex.captures_iter(input).take(10_000).map(|captures| {
                let whole = captures.get(0).expect("a regex capture includes its match");
                let groups: Vec<_> = captures.iter().map(|m| m.map(|m| m.as_str())).collect();
                json!({"text": whole.as_str(), "start": whole.start(), "end": whole.end(), "groups": groups})
            }).collect();
            serde_json::to_string_pretty(&matches).map_err(|e| error(e.to_string()))
        }
        "replace" => {
            let replaced = if args.flags.contains('g') {
                regex.replace_all(input, args.replacement.as_str())
            } else {
                regex.replace(input, args.replacement.as_str())
            };
            Ok(replaced.into_owned())
        }
        _ => Err(error("Unknown regular expression mode")),
    }
}

#[derive(Default, Deserialize)]
struct StringInspectOptions {
    #[serde(default)]
    filter: String,
    #[serde(default)]
    case_sensitive: bool,
}

fn string_inspect(input: &str, secondary: Option<&str>) -> Result<String, ToolError> {
    let settings = match secondary.filter(|value| !value.trim().is_empty()) {
        Some(value) => serde_json::from_str::<StringInspectOptions>(value)
            .map_err(|e| error(format!("Invalid string inspection options: {e}")))?,
        None => StringInspectOptions::default(),
    };
    let graphemes = UnicodeSegmentation::graphemes(input, true).count();
    let words = UnicodeSegmentation::unicode_words(input).count();
    let filter_matches = if settings.filter.is_empty() {
        None
    } else {
        let pattern = regex::escape(&settings.filter);
        let matcher = RegexBuilder::new(&pattern)
            .case_insensitive(!settings.case_sensitive)
            .build()
            .map_err(|e| error(e.to_string()))?;
        Some(matcher.find_iter(input).count())
    };
    serde_json::to_string_pretty(&json!({
        "bytes": input.len(),
        "unicode_scalars": input.chars().count(),
        "graphemes": graphemes,
        "words": words,
        "lines": if input.is_empty() { 0 } else { input.lines().count() },
        "filter_matches": filter_matches
    }))
    .map_err(|e| error(e.to_string()))
}

fn cron_tool(input: &str, secondary: Option<&str>) -> Result<String, ToolError> {
    if input.len() > 1024 {
        return Err(error("Cron expression is too long"));
    }
    let fields = input.split_whitespace().count();
    let expression = match fields {
        5 => format!("0 {input}"),
        6 | 7 => input.to_owned(),
        _ => return Err(error("Expected 5, 6, or 7 cron fields")),
    };
    let schedule = cron::Schedule::from_str(&expression)
        .map_err(|e| error(format!("Invalid cron expression: {e}")))?;
    let zone_name = secondary
        .filter(|value| !value.trim().is_empty())
        .unwrap_or("UTC");
    let zone = chrono_tz::Tz::from_str(zone_name).map_err(|_| error("Invalid IANA timezone"))?;
    let upcoming: Vec<_> = schedule
        .after(&Utc::now().with_timezone(&zone))
        .take(10)
        .map(|time| time.to_rfc3339())
        .collect();
    if upcoming.is_empty() {
        return Err(error("The expression has no upcoming occurrences"));
    }
    serde_json::to_string_pretty(&json!({"timezone": zone_name, "upcoming": upcoming}))
        .map_err(|e| error(e.to_string()))
}

fn color_tool(input: &str) -> Result<String, ToolError> {
    let color = csscolorparser::Color::from_str(input.trim())
        .map_err(|e| error(format!("Invalid CSS color: {e}")))?;
    let channel = |value: f32| (value.clamp(0.0, 1.0) * 255.0).round() as u8;
    let (r, g, b, a) = (
        channel(color.r),
        channel(color.g),
        channel(color.b),
        channel(color.a),
    );
    let hex = if a == 255 {
        format!("#{r:02X}{g:02X}{b:02X}")
    } else {
        format!("#{r:02X}{g:02X}{b:02X}{a:02X}")
    };
    serde_json::to_string_pretty(&json!({
        "hex": hex,
        "rgb": format!("rgb({r} {g} {b} / {:.3})", color.a.clamp(0.0, 1.0)),
        "hsl": color.to_css_hsl().to_string(),
        "rgba": [r, g, b, a]
    }))
    .map_err(|e| error(e.to_string()))
}

fn decode_image(input: &str) -> Result<(Vec<u8>, ImageFormat), ToolError> {
    if input.len() > MAX_INPUT_BYTES * 2 {
        return Err(error("Encoded image is too large"));
    }
    let encoded = if input.starts_with("data:") {
        let (header, value) = input
            .split_once(',')
            .ok_or_else(|| error("Invalid data URL"))?;
        if !header.starts_with("data:image/") || !header.ends_with(";base64") {
            return Err(error("Expected a base64 image data URL"));
        }
        value
    } else {
        input.trim()
    };
    let bytes = STANDARD
        .decode(encoded)
        .map_err(|_| error("Invalid Base64 image"))?;
    if bytes.len() > MAX_INPUT_BYTES {
        return Err(error("Image is too large"));
    }
    let format = image::guess_format(&bytes).map_err(|_| error("Unsupported image format"))?;
    if !matches!(
        format,
        ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::Gif | ImageFormat::WebP
    ) {
        return Err(error("Supported image formats: PNG, JPEG, GIF, WebP"));
    }
    let mut reader = ImageReader::with_format(Cursor::new(&bytes), format);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    reader
        .decode()
        .map_err(|e| error(format!("Invalid image: {e}")))?;
    Ok((bytes, format))
}

fn data_url(bytes: &[u8], format: ImageFormat) -> String {
    let mime = match format {
        ImageFormat::Png => "image/png",
        ImageFormat::Jpeg => "image/jpeg",
        ImageFormat::Gif => "image/gif",
        ImageFormat::WebP => "image/webp",
        _ => unreachable!(),
    };
    format!("data:{mime};base64,{}", STANDARD.encode(bytes))
}

fn image_tool(input: &str, mode: &str) -> Result<String, ToolError> {
    let (bytes, format) = decode_image(input)?;
    match mode {
        "" | "encode" => Ok(STANDARD.encode(bytes)),
        "decode" => Ok(data_url(&bytes, format)),
        _ => Err(error("Unknown image mode")),
    }
}

fn qr_tool(input: &str, mode: &str, secondary: Option<&str>) -> Result<String, ToolError> {
    match mode {
        "" | "generate" => {
            let level = match secondary.unwrap_or("").trim().to_ascii_uppercase().as_str() {
                "" | "M" => qrcode::EcLevel::M,
                "L" => qrcode::EcLevel::L,
                "Q" => qrcode::EcLevel::Q,
                "H" => qrcode::EcLevel::H,
                _ => return Err(error("QR error correction must be L, M, Q, or H")),
            };
            let qr = qrcode::QrCode::with_error_correction_level(input.as_bytes(), level)
                .map_err(|e| error(e.to_string()))?;
            let border = 4_u32;
            let scale = 6_u32;
            let side = (qr.width() as u32 + border * 2) * scale;
            let mut image = image::GrayImage::from_pixel(side, side, Luma([255]));
            for y in 0..qr.width() {
                for x in 0..qr.width() {
                    if qr[(x, y)] == qrcode::Color::Dark {
                        for pixel_y in 0..scale {
                            for pixel_x in 0..scale {
                                image.put_pixel(
                                    (x as u32 + border) * scale + pixel_x,
                                    (y as u32 + border) * scale + pixel_y,
                                    Luma([0]),
                                );
                            }
                        }
                    }
                }
            }
            let mut png = Cursor::new(Vec::new());
            DynamicImage::ImageLuma8(image)
                .write_to(&mut png, ImageFormat::Png)
                .map_err(|e| error(e.to_string()))?;
            Ok(data_url(&png.into_inner(), ImageFormat::Png))
        }
        "decode" => {
            let (bytes, format) = decode_image(input)?;
            let image = image::load_from_memory_with_format(&bytes, format)
                .map_err(|e| error(e.to_string()))?
                .to_luma8();
            let mut prepared = rqrr::PreparedImage::prepare(image);
            let mut results = Vec::new();
            for grid in prepared.detect_grids() {
                if let Ok((_, text)) = grid.decode() {
                    results.push(text);
                }
            }
            if results.is_empty() {
                return Err(error("No readable QR code found"));
            }
            Ok(results.join("\n"))
        }
        _ => Err(error("Unknown QR mode")),
    }
}

fn count(input: &str, default: usize, max: usize) -> Result<usize, ToolError> {
    if input.trim().is_empty() {
        return Ok(default);
    }
    let count = input
        .trim()
        .parse::<usize>()
        .map_err(|_| error("Enter a positive number"))?;
    if count == 0 || count > max {
        return Err(error(format!("Enter a number between 1 and {max}")));
    }
    Ok(count)
}

fn lorem_tool(input: &str, mode: &str) -> Result<String, ToolError> {
    const WORDS: &[&str] = &[
        "lorem",
        "ipsum",
        "dolor",
        "sit",
        "amet",
        "consectetur",
        "adipiscing",
        "elit",
        "sed",
        "do",
        "eiusmod",
        "tempor",
        "incididunt",
        "ut",
        "labore",
        "et",
        "dolore",
        "magna",
        "aliqua",
    ];
    let amount = count(input, 1, 1000)?;
    let words = |start: usize, n: usize| {
        (start..start + n)
            .map(|i| WORDS[i % WORDS.len()])
            .collect::<Vec<_>>()
            .join(" ")
    };
    match mode {
        "words" => Ok(words(0, amount)),
        "" | "sentences" | "paragraphs" => {
            let sentences = if mode == "paragraphs" { 4 } else { 1 };
            let mut output = Vec::new();
            for i in 0..amount {
                let mut group = Vec::new();
                for n in 0..sentences {
                    let sentence = words((i * sentences + n) * 12, 12);
                    let mut chars = sentence.chars();
                    let first = chars.next().unwrap().to_uppercase().to_string();
                    group.push(format!("{first}{}.", chars.as_str()));
                }
                output.push(group.join(" "));
            }
            Ok(output.join(if mode == "paragraphs" { "\n\n" } else { " " }))
        }
        _ => Err(error("Unknown lorem ipsum mode")),
    }
}

fn random_tool(input: &str, mode: &str) -> Result<String, ToolError> {
    let alphabet = match mode {
        "" | "alphanumeric" => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
        "hex" => "0123456789abcdef",
        "numeric" => "0123456789",
        "password" => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*-_+=",
        "license" => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789",
        _ => return Err(error("Unknown random string mode")),
    }
    .as_bytes();
    let length = count(input, if mode == "license" { 20 } else { 24 }, 4096)?;
    let mut rng = OsRng;
    let mut result = String::with_capacity(length + length / 5);
    for index in 0..length {
        if mode == "license" && index > 0 && index % 5 == 0 {
            result.push('-');
        }
        result.push(alphabet[rng.gen_range(0..alphabet.len())] as char);
    }
    Ok(result)
}

fn x509_tool(input: &str) -> Result<String, ToolError> {
    if input.len() > MAX_INPUT_BYTES {
        return Err(error("Certificate is too large"));
    }
    let der = if input.trim_start().starts_with("-----BEGIN") {
        let (_, pem) =
            parse_x509_pem(input.as_bytes()).map_err(|e| error(format!("Invalid PEM: {e}")))?;
        if pem.label != "CERTIFICATE" {
            return Err(error("Expected a CERTIFICATE PEM block"));
        }
        pem.contents
    } else {
        let encoded: String = input
            .chars()
            .filter(|ch| !ch.is_ascii_whitespace())
            .collect();
        STANDARD
            .decode(encoded)
            .map_err(|_| error("Expected PEM or Base64 DER certificate"))?
    };
    let (remaining, certificate) =
        parse_x509_certificate(&der).map_err(|e| error(format!("Invalid certificate: {e}")))?;
    if !remaining.is_empty() {
        return Err(error("Unexpected data after certificate"));
    }
    serde_json::to_string_pretty(&json!({
        "subject": certificate.subject().to_string(),
        "issuer": certificate.issuer().to_string(),
        "serial": certificate.raw_serial_as_string(),
        "not_before": certificate.validity().not_before.to_string(),
        "not_after": certificate.validity().not_after.to_string(),
        "signature_algorithm_oid": certificate.signature_algorithm.algorithm.to_id_string(),
        "public_key_algorithm_oid": certificate.public_key().algorithm.algorithm.to_id_string(),
        "signature_verified": false
    }))
    .map_err(|e| error(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn options(mode: &str, secondary: Option<&str>) -> RunOptions {
        RunOptions {
            mode: Some(mode.to_owned()),
            secondary: secondary.map(str::to_owned),
        }
    }

    #[test]
    fn regular_expression_finds_groups_and_replaces() {
        let found = run("regex", "a1 a22", &options("find", Some(r"\d+"))).unwrap();
        assert!(!found.contains("a22") && found.contains("22"));
        let replaced = run(
            "regex",
            "a1 a22",
            &options(
                "replace",
                Some(r#"{"pattern":"\\d+","flags":"g","replacement":"X"}"#),
            ),
        )
        .unwrap();
        assert_eq!(replaced, "aX aX");
        assert!(run("regex", "a", &options("find", Some("["))).is_err());
    }

    #[test]
    fn unicode_string_counts_and_css_color() {
        let result = run("string-inspect", "한👍🏽", &options("", None)).unwrap();
        assert!(result.contains("\"graphemes\": 2"));
        let filtered = run(
            "string-inspect",
            "Cat cat catalog",
            &options("", Some(r#"{"filter":"cat","case_sensitive":false}"#)),
        )
        .unwrap();
        assert!(filtered.contains("\"filter_matches\": 3"));
        let result = run("color", "#ff000080", &options("", None)).unwrap();
        assert!(result.contains("#FF000080"));
        assert!(run("color", "not-a-color", &options("", None)).is_err());
    }

    #[test]
    fn cron_handles_standard_five_field_expressions() {
        let result = run("cron", "*/5 * * * *", &options("", None)).unwrap();
        assert!(result.contains("UTC"));
        let seoul = run("cron", "*/5 * * * *", &options("", Some("Asia/Seoul"))).unwrap();
        assert!(seoul.contains("+09:00"));
        assert!(run("cron", "* * * * *", &options("", Some("invalid"))).is_err());
        assert!(run("cron", "not cron", &options("", None)).is_err());
    }

    #[test]
    fn qr_png_can_be_read_back() {
        let image = run("qr", "hello ByteUnpack", &options("generate", Some("H"))).unwrap();
        assert!(image.starts_with("data:image/png;base64,"));
        assert_eq!(
            run("qr", &image, &options("decode", None)).unwrap(),
            "hello ByteUnpack"
        );
        let encoded = run("base64-image", &image, &options("encode", None)).unwrap();
        assert_eq!(
            run("base64-image", &encoded, &options("decode", None)).unwrap(),
            image
        );
        assert!(run("base64-image", "abcd", &options("decode", None)).is_err());
    }

    #[test]
    fn bounded_generators_produce_requested_lengths() {
        assert_eq!(
            run("random", "16", &options("hex", None)).unwrap().len(),
            16
        );
        assert_eq!(
            run("random", "20", &options("license", None))
                .unwrap()
                .len(),
            23
        );
        assert!(run("random", "999999", &options("", None)).is_err());
        assert_eq!(
            run("lorem", "3", &options("words", None))
                .unwrap()
                .split_whitespace()
                .count(),
            3
        );
        assert_eq!(
            run("lorem", "2", &options("paragraphs", None))
                .unwrap()
                .split("\n\n")
                .count(),
            2
        );
    }

    #[test]
    fn invalid_certificates_are_rejected() {
        let certificate = include_str!("inspect_tools/test-certificate.pem");
        let parsed = run("x509", certificate, &options("", None)).unwrap();
        assert!(parsed.contains("ByteUnpack Test"));
        assert!(parsed.contains("\"signature_verified\": false"));
        assert!(run("x509", "not a certificate", &options("", None)).is_err());
    }
}
