use std::path::Path;

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;

use crate::{error, RunOptions, ToolError};

pub(crate) fn run(tool: &str, input: &str, options: &RunOptions) -> Result<String, ToolError> {
    let mode = options.mode.as_deref().unwrap_or("");
    match tool {
        "html-format" | "xml-format" => markup_format(tool, input, mode),
        "css-format" | "less-format" | "scss-format" => css_format(tool, input, mode),
        "js-format" => javascript(input, mode),
        "erb-format" => erb_format(input, mode),
        "sql-format" => sql(input, mode),
        "html-jsx" => html_to_jsx(input),
        "svg-css" => svg_to_css(input, mode),
        "curl-code" => curl_to_code(input, mode),
        "json-code" => json_to_code(input, mode),
        _ => Err(error(format!("Unknown formatter: {tool}"))),
    }
}

fn markup_format(tool: &str, input: &str, mode: &str) -> Result<String, ToolError> {
    if mode == "minify" {
        return compact_markup(input);
    }
    if !matches!(mode, "" | "format") {
        return Err(error("Unknown markup mode"));
    }
    let language = if tool == "xml-format" {
        markup_fmt::Language::Xml
    } else {
        markup_fmt::Language::Html
    };
    markup_fmt::format_text(input, language, &Default::default(), |code, _| {
        Ok(code.into())
    })
    .map_err(|e| error(e.to_string()))
}

fn erb_format(input: &str, mode: &str) -> Result<String, ToolError> {
    if !matches!(mode, "" | "format" | "minify") {
        return Err(error("Unknown ERB mode"));
    }
    // ERB trim markers and embedded Ruby determine output whitespace.
    compact_markup(input)
}

fn compact_markup(input: &str) -> Result<String, ToolError> {
    let mut output = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('<') {
        output.push_str(&rest[..start]);
        rest = &rest[start..];
        let special_end = if rest.starts_with("<!--") {
            Some("-->")
        } else if rest.starts_with("<![CDATA[") {
            Some("]]>")
        } else if rest.starts_with("<%") {
            Some("%>")
        } else if rest.starts_with("<?") {
            Some("?>")
        } else {
            None
        };
        if let Some(delimiter) = special_end {
            let end = rest
                .find(delimiter)
                .ok_or_else(|| error("Unclosed markup block"))?
                + delimiter.len();
            output.push_str(&rest[..end]);
            rest = &rest[end..];
            continue;
        }
        let mut quote = None;
        let mut end = None;
        for (index, character) in rest.char_indices().skip(1) {
            match (quote, character) {
                (Some(q), c) if q == c => quote = None,
                (None, '\'' | '"') => quote = Some(character),
                (None, '>') => {
                    end = Some(index);
                    break;
                }
                _ => {}
            }
        }
        let end = end.ok_or_else(|| error("Unclosed markup tag"))?;
        let tag = &rest[..=end];
        if tag.contains("<%") {
            return Err(error("ERB embedded in an HTML tag is not supported"));
        }
        let mut quote = None;
        let mut space = false;
        for character in tag.chars() {
            if quote.is_none() && character.is_ascii_whitespace() {
                space = true;
                continue;
            }
            if space {
                if character != '>' && !output.ends_with('<') {
                    output.push(' ');
                }
                space = false;
            }
            if matches!(character, '\'' | '"') {
                if quote == Some(character) {
                    quote = None;
                } else if quote.is_none() {
                    quote = Some(character);
                }
            }
            output.push(character);
        }
        rest = &rest[end + 1..];
        let lowercase_tag = tag.to_ascii_lowercase();
        for name in ["script", "style", "textarea", "title"] {
            let prefix = format!("<{name}");
            if lowercase_tag.starts_with(&prefix)
                && lowercase_tag
                    .as_bytes()
                    .get(prefix.len())
                    .is_some_and(|byte| byte.is_ascii_whitespace() || *byte == b'>')
            {
                let closing = format!("</{name}");
                let end = rest
                    .to_ascii_lowercase()
                    .find(&closing)
                    .ok_or_else(|| error(format!("Unclosed {name} tag")))?;
                output.push_str(&rest[..end]);
                rest = &rest[end..];
                break;
            }
        }
    }
    output.push_str(rest);
    Ok(output)
}

fn css_format(tool: &str, input: &str, mode: &str) -> Result<String, ToolError> {
    if !matches!(mode, "" | "format" | "minify") {
        return Err(error("Unknown stylesheet mode"));
    }
    let syntax = match tool {
        "scss-format" => malva::Syntax::Scss,
        "less-format" => malva::Syntax::Less,
        _ => malva::Syntax::Css,
    };
    let formatted =
        malva::format_text(input, syntax, &Default::default()).map_err(|e| error(e.to_string()))?;
    if mode == "minify" {
        let reduced = if formatted.contains(['\'', '"', '\\'])
            || formatted.contains("/*")
            || formatted.contains("//")
            || formatted.contains("--")
        {
            formatted
        } else {
            formatted
                .lines()
                .map(str::trim)
                .collect::<Vec<_>>()
                .join("\n")
        };
        if reduced.len() < input.len() {
            Ok(reduced)
        } else {
            Ok(input.to_owned())
        }
    } else {
        Ok(formatted)
    }
}

fn javascript(input: &str, mode: &str) -> Result<String, ToolError> {
    match mode {
        "" | "format" => {
            let config =
                dprint_plugin_typescript::configuration::ConfigurationBuilder::new().build();
            dprint_plugin_typescript::format_text(dprint_plugin_typescript::FormatTextOptions {
                path: Path::new("input.js"),
                extension: None,
                text: input.into(),
                config: &config,
                external_formatter: None,
                arena_pool: None,
            })
            .map(|result| result.unwrap_or_else(|| input.to_owned()))
            .map_err(|e| error(e.to_string()))
        }
        "minify" => {
            let session = minify_js::Session::new();
            let mut output = Vec::new();
            minify_js::minify(
                &session,
                minify_js::TopLevelMode::Global,
                input.as_bytes(),
                &mut output,
            )
            .map_err(|e| error(format!("Invalid JavaScript: {e:?}")))?;
            String::from_utf8(output).map_err(|e| error(e.to_string()))
        }
        _ => Err(error("Unknown JavaScript mode")),
    }
}

fn sql(input: &str, mode: &str) -> Result<String, ToolError> {
    if !matches!(
        mode,
        "" | "generic" | "mysql" | "mariadb" | "postgres" | "plsql"
    ) {
        return Err(error("Unknown SQL dialect"));
    }
    Ok(sqlformat::format(
        input,
        &sqlformat::QueryParams::None,
        &sqlformat::FormatOptions::default(),
    ))
}

fn html_to_jsx(input: &str) -> Result<String, ToolError> {
    let formatted = markup_format("html-format", input, "format")?;
    let mut result = String::with_capacity(formatted.len());
    let mut rest = formatted.as_str();
    while let Some(start) = rest.find('<') {
        result.push_str(&rest[..start]);
        rest = &rest[start..];
        let end = rest.find('>').ok_or_else(|| error("Unclosed HTML tag"))?;
        let tag = &rest[..=end];
        if tag.starts_with("<!--")
            || tag.starts_with("<!")
            || tag.contains('{')
            || tag.contains('}')
        {
            return Err(error(
                "HTML comments, declarations, and brace expressions need manual JSX conversion",
            ));
        }
        let mut converted = tag
            .replace(" class=", " className=")
            .replace(" for=", " htmlFor=");
        if converted.contains(" style=") {
            return Err(error(
                "Convert HTML style attributes to JSX objects manually",
            ));
        }
        for name in [
            "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param",
            "source", "track", "wbr",
        ] {
            if converted.starts_with(&format!("<{name}")) && !converted.ends_with("/>") {
                let after = converted.as_bytes().get(name.len() + 1);
                if matches!(after, Some(b' ' | b'\t' | b'\n' | b'>')) {
                    converted.insert(converted.len() - 1, '/');
                }
            }
        }
        result.push_str(&converted);
        rest = &rest[end + 1..];
    }
    result.push_str(rest);
    Ok(result)
}

fn svg_to_css(input: &str, mode: &str) -> Result<String, ToolError> {
    let trimmed = input.trim();
    if !trimmed.starts_with("<svg") || !trimmed.contains("</svg>") && !trimmed.ends_with("/>") {
        return Err(error("Expected SVG markup"));
    }
    markup_fmt::format_text(
        trimmed,
        markup_fmt::Language::Xml,
        &Default::default(),
        |code, _| Ok(code.into()),
    )
    .map_err(|e| error(e.to_string()))?;
    let data_url = match mode {
        "" | "url" => {
            let encoded: String =
                url::form_urlencoded::byte_serialize(trimmed.as_bytes()).collect();
            format!("data:image/svg+xml,{encoded}")
        }
        "base64" => format!(
            "data:image/svg+xml;base64,{}",
            STANDARD.encode(trimmed.as_bytes())
        ),
        _ => return Err(error("Unknown SVG encoding mode")),
    };
    Ok(format!("background-image: url(\"{data_url}\");"))
}

#[derive(Default)]
struct CurlRequest {
    url: String,
    method: String,
    headers: Vec<(String, String)>,
    body: Option<String>,
    follow_redirects: bool,
    explicit_method: bool,
}

fn parse_curl(input: &str) -> Result<CurlRequest, ToolError> {
    let tokens = shell_words::split(input).map_err(|e| error(e.to_string()))?;
    if tokens.first().map(String::as_str) != Some("curl") {
        return Err(error("Input must start with curl"));
    }
    let mut request = CurlRequest::default();
    let mut iter = tokens.iter().skip(1);
    while let Some(token) = iter.next() {
        match token.as_str() {
            "-X" | "--request" => {
                request.explicit_method = true;
                request.method = iter
                    .next()
                    .ok_or_else(|| error("Missing request method"))?
                    .to_owned()
            }
            "-H" | "--header" => {
                let header = iter.next().ok_or_else(|| error("Missing header"))?;
                let (name, value) = header
                    .split_once(':')
                    .ok_or_else(|| error("Header must contain ':'"))?;
                if name.trim().is_empty() {
                    return Err(error("Header name cannot be empty"));
                }
                request
                    .headers
                    .push((name.trim().into(), value.trim().into()));
            }
            "-d" | "--data" | "--data-raw" | "--data-binary" => {
                let value = iter.next().ok_or_else(|| error("Missing request body"))?;
                if value.starts_with('@') && token != "--data-raw" {
                    return Err(error("Reading request bodies from files is not supported"));
                }
                if request.body.is_some() {
                    return Err(error("Multiple data arguments are not supported"));
                }
                request.body = Some(value.clone());
            }
            "--url" => {
                if !request.url.is_empty() {
                    return Err(error("Multiple URLs are not supported"));
                }
                request.url = iter.next().ok_or_else(|| error("Missing URL"))?.to_owned();
            }
            "-L" | "--location" => request.follow_redirects = true,
            "-s" | "--silent" | "-S" | "--show-error" => {}
            _ if token.starts_with('-') => {
                return Err(error(format!("Unsupported curl option: {token}")))
            }
            _ if request.url.is_empty() => request.url = token.clone(),
            _ => return Err(error("Multiple URLs or shell operators are not supported")),
        }
    }
    let url = url::Url::parse(&request.url).map_err(|e| error(format!("Invalid URL: {e}")))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(error("Only HTTP and HTTPS URLs are supported"));
    }
    if request.method.is_empty() {
        request.method = if request.body.is_some() {
            "POST"
        } else {
            "GET"
        }
        .into();
    }
    if request.explicit_method && request.follow_redirects && request.method != "GET" {
        return Err(error(
            "Combining an explicit non-GET method with redirect following is not supported",
        ));
    }
    if request.body.is_some()
        && !request
            .headers
            .iter()
            .any(|(name, _)| name.eq_ignore_ascii_case("content-type"))
    {
        request.headers.push((
            "Content-Type".into(),
            "application/x-www-form-urlencoded".into(),
        ));
    }
    if !request
        .method
        .bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err(error("Invalid request method"));
    }
    Ok(request)
}

fn quoted(input: &str) -> String {
    serde_json::to_string(input).expect("a string is always JSON serializable")
}

fn java_string(input: &str) -> String {
    let mut result = String::from("\"");
    for character in input.chars() {
        match character {
            '"' => result.push_str("\\\""),
            '\\' => result.push_str("\\\\"),
            '\n' => result.push_str("\\n"),
            '\r' => result.push_str("\\r"),
            '\t' => result.push_str("\\t"),
            '\u{0008}' => result.push_str("\\b"),
            '\u{000c}' => result.push_str("\\f"),
            c if c <= '\u{001f}' || c == '\u{007f}' => {
                result.push_str(&format!("\\{:03o}", c as u32));
            }
            c => result.push(c),
        }
    }
    result.push('"');
    result
}

fn curl_to_code(input: &str, mode: &str) -> Result<String, ToolError> {
    let request = parse_curl(input)?;
    let headers: serde_json::Map<String, Value> = request
        .headers
        .iter()
        .map(|(key, value)| (key.clone(), Value::String(value.clone())))
        .collect();
    if headers.len() != request.headers.len() {
        return Err(error("Duplicate headers are not supported"));
    }
    let headers_json = serde_json::to_string_pretty(&headers).map_err(|e| error(e.to_string()))?;
    match mode {
        "" | "javascript" | "fetch" | "node" => {
            if request.body.is_some()
                && (request.method.eq_ignore_ascii_case("GET")
                    || request.method.eq_ignore_ascii_case("HEAD"))
            {
                return Err(error("Fetch does not support a GET or HEAD request body"));
            }
            let mut fields = vec![format!("method: {}", quoted(&request.method))];
            if !headers.is_empty() {
                fields.push(format!("headers: {headers_json}"));
            }
            if !request.follow_redirects {
                fields.push("redirect: \"manual\"".into());
            }
            if let Some(body) = &request.body {
                fields.push(format!("body: {}", quoted(body)));
            }
            Ok(format!("const response = await fetch({}, {{\n  {}\n}});\nconst result = await response.text();", quoted(&request.url), fields.join(",\n  ")))
        }
        "python" => {
            let mut args = vec![quoted(&request.method), quoted(&request.url)];
            if !request.follow_redirects {
                args.push("allow_redirects=False".into());
            }
            if !headers.is_empty() {
                args.push(format!("headers={headers_json}"));
            }
            if let Some(body) = &request.body {
                args.push(format!("data={}", quoted(body)));
            }
            Ok(format!(
                "import requests\n\nresponse = requests.request({})\nprint(response.text)",
                args.join(", ")
            ))
        }
        "rust" => {
            let client = if request.follow_redirects {
                "reqwest::Client::new()"
            } else {
                "reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).build()?"
            };
            let mut code = format!("let client = {client};\nlet request = client.request(reqwest::Method::from_bytes({:?}.as_bytes())?, {:?})", request.method, request.url);
            for (name, value) in &request.headers {
                code.push_str(&format!("\n    .header({name:?}, {value:?})"));
            }
            if let Some(body) = &request.body {
                code.push_str(&format!("\n    .body({body:?})"));
            }
            code.push_str(
                ";\nlet response = request.send().await?;\nlet body = response.text().await?;",
            );
            Ok(code)
        }
        "go" => {
            let body = match &request.body {
                Some(body) => format!("strings.NewReader({})", quoted(body)),
                None => "http.NoBody".into(),
            };
            let mut code = format!(
                "package main\n\nimport (\n    \"io\"\n    \"log\"\n    \"net/http\"\n    \"os\"\n{} )\n\nfunc main() {{\n    req, err := http.NewRequest({}, {}, {})\n    if err != nil {{ log.Fatal(err) }}",
                if request.body.is_some() { "    \"strings\"\n" } else { "" },
                quoted(&request.method), quoted(&request.url), body
            );
            for (name, value) in &request.headers {
                code.push_str(&format!(
                    "\n    req.Header.Set({}, {})",
                    quoted(name),
                    quoted(value)
                ));
            }
            let client = if request.follow_redirects {
                "http.DefaultClient"
            } else {
                "&http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}"
            };
            code.push_str(&format!("\n    client := {client}\n    resp, err := client.Do(req)\n    if err != nil {{ log.Fatal(err) }}\n    defer resp.Body.Close()\n    if _, err := io.Copy(os.Stdout, resp.Body); err != nil {{ log.Fatal(err) }}\n}}"));
            Ok(code)
        }
        "java" => {
            let body = match &request.body {
                Some(body) => format!(
                    "HttpRequest.BodyPublishers.ofString({}, StandardCharsets.UTF_8)",
                    java_string(body)
                ),
                None => "HttpRequest.BodyPublishers.noBody()".into(),
            };
            let mut code = format!(
                "import java.net.URI;\nimport java.net.http.HttpClient;\nimport java.net.http.HttpRequest;\nimport java.net.http.HttpResponse;\nimport java.nio.charset.StandardCharsets;\n\nclass Main {{\n    public static void main(String[] args) throws Exception {{\n        HttpRequest request = HttpRequest.newBuilder()\n            .uri(URI.create({}))\n            .method({}, {})",
                java_string(&request.url), java_string(&request.method), body
            );
            for (name, value) in &request.headers {
                code.push_str(&format!(
                    "\n            .header({}, {})",
                    java_string(name),
                    java_string(value)
                ));
            }
            let client = if request.follow_redirects {
                "HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).build()"
            } else {
                "HttpClient.newHttpClient()"
            };
            code.push_str(&format!("\n            .build();\n        HttpResponse<String> response = {client}.send(request, HttpResponse.BodyHandlers.ofString());\n        System.out.print(response.body());\n    }}\n}}"));
            Ok(code)
        }
        _ => Err(error(
            "Supported cURL targets are JavaScript fetch, Node.js, Python, Rust, Go, and Java",
        )),
    }
}

fn json_to_code(input: &str, mode: &str) -> Result<String, ToolError> {
    let value: Value = serde_json::from_str(input).map_err(|e| error(e.to_string()))?;
    match mode {
        "" | "typescript" => {
            let mut definitions = Vec::new();
            let ty = typescript_type(&value, "Root", &mut definitions);
            if ty != "Root" {
                definitions.push(format!("export type Root = {ty};"));
            }
            Ok(definitions.join("\n\n"))
        }
        "rust" => Ok(format!(
            "let value: serde_json::Value = serde_json::from_str({:?})?;",
            input
        )),
        "python" => Ok(format!(
            "import json\n\nvalue = json.loads({})",
            quoted(input)
        )),
        _ => Err(error(
            "Supported JSON targets are TypeScript, Rust, and Python",
        )),
    }
}

fn typescript_type(value: &Value, name: &str, definitions: &mut Vec<String>) -> String {
    match value {
        Value::Null => "null".into(),
        Value::Bool(_) => "boolean".into(),
        Value::Number(_) => "number".into(),
        Value::String(_) => "string".into(),
        Value::Array(items) => {
            let mut types = Vec::new();
            for item in items {
                let ty = typescript_type(item, &format!("{name}Item"), definitions);
                if !types.contains(&ty) {
                    types.push(ty);
                }
            }
            if types.is_empty() {
                "unknown[]".into()
            } else {
                format!("({})[]", types.join(" | "))
            }
        }
        Value::Object(fields) => {
            let mut body = Vec::new();
            for (key, field) in fields {
                let field_type = typescript_type(field, &format!("{name}Value"), definitions);
                body.push(format!("  {}: {field_type};", quoted(key)));
            }
            let name = if definitions
                .iter()
                .any(|d| d.starts_with(&format!("export interface {name} ")))
            {
                format!("{name}{}", definitions.len())
            } else {
                name.into()
            };
            definitions.push(format!(
                "export interface {name} {{\n{}\n}}",
                body.join("\n")
            ));
            name
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn options(mode: &str) -> RunOptions {
        RunOptions {
            mode: Some(mode.into()),
            secondary: None,
        }
    }

    #[test]
    fn javascript_preserves_literals_and_rejects_bad_syntax() {
        let source = r#"const x = "a  b"; // note
console.log(x);"#;
        let formatted = run("js-format", source, &options("format")).unwrap();
        assert!(formatted.contains("a  b"));
        assert!(formatted.contains("// note"));
        assert!(run("js-format", "const =", &options("format")).is_err());
        assert!(run("js-format", "const =", &options("minify")).is_err());
    }

    #[test]
    fn sql_preserves_literal_whitespace() {
        let formatted = run("sql-format", "select 'a  b' from t", &options("postgres")).unwrap();
        assert!(formatted.contains("'a  b'"));
    }

    #[test]
    fn markup_and_css_format_validate_inputs() {
        assert!(run(
            "html-format",
            "<div><span>hi</span></div>",
            &options("format")
        )
        .unwrap()
        .contains("<span>"));
        assert!(run(
            "scss-format",
            "$color:red; .a { color:$color; }",
            &options("format")
        )
        .unwrap()
        .contains("$color"));
        assert!(run("css-format", "a { color: red", &options("format")).is_err());
    }

    #[test]
    fn compact_markup_preserves_text_cdata_comments_and_erb() {
        let input = "<div  class='x y' > Hello <b>world</b> <![CDATA[ a  b ]]> <!-- keep  space --> <%== text %></div>";
        let output = compact_markup(input).unwrap();
        assert_eq!(output, "<div class='x y'> Hello <b>world</b> <![CDATA[ a  b ]]> <!-- keep  space --> <%== text %></div>");
        assert!(compact_markup("<div title='broken>").is_err());
        assert!(compact_markup("<div title='<%= name %>'>").is_err());
        let raw = "<script>if (a < b) alert('x');</script><style>.a > .b { color: red }</style>";
        assert_eq!(compact_markup(raw).unwrap(), raw);
    }

    #[test]
    fn css_minify_preserves_literals_and_custom_properties() {
        let input = r#".a { --value:  a  b; content: "a  b"; }"#;
        let output = run("css-format", input, &options("minify")).unwrap();
        assert!(output.contains("\"a  b\""));
        assert!(output.contains("a  b"));
    }

    #[test]
    fn jsx_void_elements_and_attribute_names() {
        let output = html_to_jsx(r#"<label for="x" class="a"><input id="x"></label>"#).unwrap();
        assert!(output.contains("className="));
        assert!(output.contains("htmlFor="));
        assert!(output.contains("/>"));
    }

    #[test]
    fn curl_uses_literals_and_rejects_unsupported_arguments() {
        let code = curl_to_code(r#"curl -X POST -H 'Content-Type: application/json' --data-raw '{"x":1}' 'https://example.com'"#, "fetch").unwrap();
        assert!(
            code.contains("POST") && code.contains("Content-Type") && code.contains("\\\"x\\\"")
        );
        assert!(curl_to_code("curl https://example.com -o /tmp/result", "fetch").is_err());
        assert!(curl_to_code("curl https://example.com --data @secret", "fetch").is_err());
        assert!(curl_to_code("curl -L -X POST --data value https://example.com", "fetch").is_err());
        assert!(curl_to_code("curl -X GET --data value https://example.com", "fetch").is_err());
        let default_type = curl_to_code("curl --data value https://example.com", "fetch").unwrap();
        assert!(default_type.contains("application/x-www-form-urlencoded"));
        for mode in ["fetch", "node", "python", "rust"] {
            let without_redirects = curl_to_code("curl https://example.com", mode).unwrap();
            let with_redirects = curl_to_code("curl -L https://example.com", mode).unwrap();
            let marker = match mode {
                "python" => "allow_redirects=False",
                "rust" => "reqwest::redirect::Policy::none()",
                _ => "redirect: \"manual\"",
            };
            assert!(without_redirects.contains(marker));
            assert!(!with_redirects.contains(marker));
        }
        let rust_code =
            curl_to_code("curl --data-raw '\u{1}' https://example.com", "rust").unwrap();
        assert!(rust_code.contains(r"\u{1}"));
    }

    #[test]
    fn curl_go_and_java_preserve_request_literals() {
        let input =
            "curl -X POST -H 'X-Name: a\"b' --data-raw 'line 1\nline 2' https://example.com";
        let go = curl_to_code(input, "go").unwrap();
        assert!(go.contains("http.NewRequest(\"POST\", \"https://example.com\", strings.NewReader(\"line 1\\nline 2\"))"));
        assert!(go.contains("req.Header.Set(\"X-Name\", \"a\\\"b\")"));
        let java = curl_to_code(input, "java").unwrap();
        assert!(java.contains(".method(\"POST\", HttpRequest.BodyPublishers.ofString(\"line 1\\nline 2\", StandardCharsets.UTF_8))"));
        assert!(java.contains(".header(\"X-Name\", \"a\\\"b\")"));
        assert_eq!(java_string("a\0b\u{000b}c"), "\"a\\000b\\013c\"");
    }

    #[test]
    fn svg_css_supports_url_and_base64_encodings() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg"><path fill="#f00"/></svg>"##;
        let url = svg_to_css(svg, "url").unwrap();
        assert!(url.contains("data:image/svg+xml,"));
        assert!(url.contains("%23f00"));
        let encoded = svg_to_css(svg, "base64").unwrap();
        let payload = encoded
            .split("base64,")
            .nth(1)
            .unwrap()
            .split('"')
            .next()
            .unwrap();
        assert_eq!(STANDARD.decode(payload).unwrap(), svg.as_bytes());
        assert!(svg_to_css(svg, "invalid").is_err());
    }

    #[test]
    fn json_code_handles_arrays_and_hostile_keys() {
        let code = json_to_code(r#"{"foo-bar":true,"items":[1,"x"]}"#, "typescript").unwrap();
        assert!(code.contains("\"foo-bar\": boolean;"));
        assert!(code.contains("(number | string)[]"));
        let code = json_to_code(r#"[{"name":"a"},{"name":"b"}]"#, "typescript").unwrap();
        assert!(code.contains("export type Root = (RootItem | RootItem1)[];"));
    }
}
