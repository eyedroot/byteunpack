use crate::{error, RunOptions, ToolError};
use convert_case::{Case, Casing};
use serde_json::{Map, Number, Value};
use std::collections::HashSet;

pub(crate) fn run(tool: &str, input: &str, options: &RunOptions) -> Result<String, ToolError> {
    let mode = options.mode.as_deref().unwrap_or("");
    match tool {
        "yaml-json" => {
            let value: Value = serde_yaml::from_str(input).map_err(|e| error(e.to_string()))?;
            json_output(&value, mode)
        }
        "json-yaml" => {
            let value: Value = serde_json::from_str(input).map_err(|e| error(e.to_string()))?;
            serde_yaml::to_string(&value).map_err(|e| error(e.to_string()))
        }
        "json-csv" => json_csv(input, options.secondary.as_deref()),
        "csv-json" => csv_json(input, mode, options.secondary.as_deref()),
        "number-base" => number_base(input, mode, options.secondary.as_deref()),
        "case" => change_case(input, mode),
        "lines" => lines(input, mode),
        "html-entity" => match mode {
            "" | "encode" => Ok(html_escape::encode_safe(input).into_owned()),
            "decode" => Ok(html_escape::decode_html_entities(input).into_owned()),
            _ => Err(error("Unknown HTML entity mode")),
        },
        "escape" => match mode {
            "" | "encode" => serde_json::to_string(input)
                .map(|quoted| quoted[1..quoted.len() - 1].to_owned())
                .map_err(|e| error(e.to_string())),
            "decode" => serde_json::from_str::<String>(&format!("\"{input}\""))
                .map_err(|e| error(format!("Invalid escaped string: {e}"))),
            _ => Err(error("Unknown escape mode")),
        },
        "php-json" => {
            let mut parser = PhpExpression::new(input);
            let value = parser.parse()?;
            json(&value)
        }
        "json-php" => {
            let value: Value = serde_json::from_str(input).map_err(|e| error(e.to_string()))?;
            Ok(php_expression(&value))
        }
        "php-serialize" => {
            let mut parser = PhpExpression::new(input);
            let value = parser.parse()?;
            php_serialize(&value)
        }
        "php-unserialize" => {
            let mut parser = Serialized::new(input);
            let value = parser.value(0)?;
            if parser.pos != parser.bytes.len() {
                return Err(error("Unexpected data after serialized value"));
            }
            Ok(php_expression(&value))
        }
        _ => Err(error(format!("Unknown tool: {tool}"))),
    }
}

fn json(value: &Value) -> Result<String, ToolError> {
    serde_json::to_string_pretty(value).map_err(|e| error(e.to_string()))
}

fn json_output(value: &Value, mode: &str) -> Result<String, ToolError> {
    match mode {
        "" | "pretty" | "format" => json(value),
        "minify" => serde_json::to_string(value).map_err(|e| error(e.to_string())),
        _ => Err(error("Unknown JSON output mode")),
    }
}

#[derive(serde::Deserialize)]
#[serde(default, deny_unknown_fields)]
struct CsvOptions {
    delimiter: String,
    header: bool,
    flatten: bool,
    transpose: bool,
}

impl Default for CsvOptions {
    fn default() -> Self {
        Self {
            delimiter: ",".into(),
            header: true,
            flatten: false,
            transpose: false,
        }
    }
}

impl CsvOptions {
    fn parse(input: Option<&str>) -> Result<(Self, u8), ToolError> {
        let options: Self = match input.filter(|value| !value.trim().is_empty()) {
            Some(value) => serde_json::from_str(value)
                .map_err(|e| error(format!("Invalid CSV options: {e}")))?,
            None => Self::default(),
        };
        let bytes = options.delimiter.as_bytes();
        if bytes.len() != 1 || matches!(bytes[0], b'\n' | b'\r' | b'"' | 0) || !bytes[0].is_ascii()
        {
            return Err(error(
                "CSV delimiter must be one ASCII character other than quote, newline, or NUL",
            ));
        }
        let delimiter = bytes[0];
        Ok((options, delimiter))
    }
}

fn flatten_object(
    value: &Map<String, Value>,
    prefix: &str,
    output: &mut Map<String, Value>,
) -> Result<(), ToolError> {
    for (key, value) in value {
        let field = if prefix.is_empty() {
            key.clone()
        } else {
            format!("{prefix}.{key}")
        };
        if let Some(nested) = value.as_object() {
            flatten_object(nested, &field, output)?;
        } else if output.insert(field.clone(), value.clone()).is_some() {
            return Err(error(format!("Duplicate flattened CSV field: {field}")));
        }
    }
    Ok(())
}

fn json_csv(input: &str, raw_options: Option<&str>) -> Result<String, ToolError> {
    let (options, delimiter) = CsvOptions::parse(raw_options)?;
    if options.transpose {
        return Err(error("Transpose is available for CSV to JSON"));
    }
    let value: Value = serde_json::from_str(input).map_err(|e| error(e.to_string()))?;
    let input_rows = value
        .as_array()
        .ok_or_else(|| error("Expected a JSON array of objects"))?;
    let rows = input_rows
        .iter()
        .map(|row| {
            let object = row
                .as_object()
                .ok_or_else(|| error("Expected a JSON array of objects"))?;
            if options.flatten {
                let mut result = Map::new();
                flatten_object(object, "", &mut result)?;
                Ok(result)
            } else {
                Ok(object.clone())
            }
        })
        .collect::<Result<Vec<_>, ToolError>>()?;
    let mut headers = Vec::new();
    for row in &rows {
        for key in row.keys() {
            if !headers.contains(key) {
                headers.push(key.clone());
            }
        }
    }
    let mut writer = csv::WriterBuilder::new()
        .delimiter(delimiter)
        .from_writer(Vec::new());
    if options.header && !headers.is_empty() {
        writer
            .write_record(&headers)
            .map_err(|e| error(e.to_string()))?;
    }
    for row in &rows {
        let fields = headers
            .iter()
            .map(|key| match row.get(key) {
                None | Some(Value::Null) => Ok(String::new()),
                Some(Value::String(text)) => Ok(text.clone()),
                Some(Value::Bool(value)) => Ok(value.to_string()),
                Some(Value::Number(value)) => Ok(value.to_string()),
                Some(_) => Err(error(
                    "Nested JSON values cannot be represented as CSV fields",
                )),
            })
            .collect::<Result<Vec<_>, _>>()?;
        writer
            .write_record(fields)
            .map_err(|e| error(e.to_string()))?;
    }
    let bytes = writer.into_inner().map_err(|e| error(e.to_string()))?;
    String::from_utf8(bytes).map_err(|e| error(e.to_string()))
}

fn csv_json(input: &str, mode: &str, raw_options: Option<&str>) -> Result<String, ToolError> {
    let (options, delimiter) = CsvOptions::parse(raw_options)?;
    if options.flatten {
        return Err(error("Flatten is available for JSON to CSV"));
    }
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(delimiter)
        .has_headers(false)
        .from_reader(input.as_bytes());
    let mut rows = reader
        .records()
        .map(|row| {
            row.map(|record| record.iter().map(str::to_owned).collect::<Vec<_>>())
                .map_err(|e| error(e.to_string()))
        })
        .collect::<Result<Vec<_>, _>>()?;
    if options.transpose && !rows.is_empty() {
        let column_count = rows[0].len();
        rows = (0..column_count)
            .map(|column| rows.iter().map(|row| row[column].clone()).collect())
            .collect();
    }
    if !options.header {
        return json_output(
            &serde_json::to_value(rows).map_err(|e| error(e.to_string()))?,
            mode,
        );
    }
    if rows.is_empty() {
        return json_output(&Value::Array(Vec::new()), mode);
    }
    let headers = rows.remove(0);
    let mut seen = HashSet::new();
    if headers.iter().any(|header| !seen.insert(header)) {
        return Err(error("Duplicate CSV column names are not supported"));
    }
    let values = rows
        .into_iter()
        .map(|row| {
            Value::Object(
                headers
                    .iter()
                    .cloned()
                    .zip(row.into_iter().map(Value::String))
                    .collect(),
            )
        })
        .collect();
    json_output(&Value::Array(values), mode)
}

fn number_base(input: &str, mode: &str, source: Option<&str>) -> Result<String, ToolError> {
    let text = input.trim();
    let (negative, text) = match text.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, text.strip_prefix('+').unwrap_or(text)),
    };
    let source = match source.unwrap_or("10") {
        "2" | "bin" => 2,
        "8" | "oct" => 8,
        "10" | "dec" | "" => 10,
        "16" | "hex" => 16,
        _ => return Err(error("Source base must be 2, 8, 10, or 16")),
    };
    let digits = match source {
        2 => text
            .strip_prefix("0b")
            .or_else(|| text.strip_prefix("0B"))
            .unwrap_or(text),
        8 => text
            .strip_prefix("0o")
            .or_else(|| text.strip_prefix("0O"))
            .unwrap_or(text),
        16 => text
            .strip_prefix("0x")
            .or_else(|| text.strip_prefix("0X"))
            .unwrap_or(text),
        _ => text,
    };
    let number = u128::from_str_radix(digits, source)
        .map_err(|_| error("Invalid number or number exceeds 128 bits"))?;
    let result = match mode {
        "" | "dec" => number.to_string(),
        "bin" => format!("{number:b}"),
        "oct" => format!("{number:o}"),
        "hex" => format!("{number:x}"),
        _ => return Err(error("Target base must be bin, oct, dec, or hex")),
    };
    Ok(if negative && number != 0 {
        format!("-{result}")
    } else {
        result
    })
}

fn change_case(input: &str, mode: &str) -> Result<String, ToolError> {
    let case = match mode {
        "" | "camel" => Case::Camel,
        "pascal" => Case::Pascal,
        "snake" => Case::Snake,
        "kebab" => Case::Kebab,
        "constant" => Case::UpperSnake,
        "title" => Case::Title,
        "lower" => return Ok(input.to_lowercase()),
        "upper" => return Ok(input.to_uppercase()),
        _ => return Err(error("Unknown string case")),
    };
    Ok(input.to_case(case))
}

fn lines(input: &str, mode: &str) -> Result<String, ToolError> {
    let mut values: Vec<&str> = input.lines().collect();
    match mode {
        "" | "sort" => values.sort(),
        "reverse" => values.reverse(),
        "dedupe" => {
            let mut seen = HashSet::new();
            values.retain(|line| seen.insert(*line));
        }
        "sort-dedupe" => {
            values.sort();
            values.dedup();
        }
        _ => return Err(error("Unknown line operation")),
    }
    let mut output = values.join("\n");
    if input.ends_with('\n') && !values.is_empty() {
        output.push('\n');
    }
    Ok(output)
}

fn php_expression(value: &Value) -> String {
    match value {
        Value::Null => "null".into(),
        Value::Bool(value) => value.to_string(),
        Value::Number(value) => value.to_string(),
        Value::String(value) => format!("'{}'", value.replace('\\', "\\\\").replace('\'', "\\'")),
        Value::Array(values) => format!(
            "[{}]",
            values
                .iter()
                .map(php_expression)
                .collect::<Vec<_>>()
                .join(", ")
        ),
        Value::Object(values) => format!(
            "[{}]",
            values
                .iter()
                .map(|(key, value)| {
                    format!(
                        "{} => {}",
                        php_expression(&Value::String(key.clone())),
                        php_expression(value)
                    )
                })
                .collect::<Vec<_>>()
                .join(", ")
        ),
    }
}

fn php_serialize(value: &Value) -> Result<String, ToolError> {
    match value {
        Value::Null => Ok("N;".into()),
        Value::Bool(value) => Ok(format!("b:{};", u8::from(*value))),
        Value::Number(value) => {
            if value.is_i64() || value.is_u64() {
                Ok(format!("i:{value};"))
            } else {
                Ok(format!("d:{value};"))
            }
        }
        Value::String(value) => Ok(format!("s:{}:\"{}\";", value.len(), value)),
        Value::Array(values) => {
            let mut output = format!("a:{}:{{", values.len());
            for (index, value) in values.iter().enumerate() {
                output.push_str(&format!("i:{index};"));
                output.push_str(&php_serialize(value)?);
            }
            output.push('}');
            Ok(output)
        }
        Value::Object(values) => {
            let mut output = format!("a:{}:{{", values.len());
            for (key, value) in values {
                output.push_str(&php_serialize(&Value::String(key.clone()))?);
                output.push_str(&php_serialize(value)?);
            }
            output.push('}');
            Ok(output)
        }
    }
}

struct PhpExpression<'a> {
    input: &'a str,
    pos: usize,
}

impl<'a> PhpExpression<'a> {
    fn new(input: &'a str) -> Self {
        Self { input, pos: 0 }
    }
    fn rest(&self) -> &'a str {
        &self.input[self.pos..]
    }
    fn whitespace(&mut self) {
        self.pos += self.rest().len() - self.rest().trim_start().len();
    }
    fn take(&mut self, prefix: &str) -> bool {
        self.whitespace();
        if self.rest().starts_with(prefix) {
            self.pos += prefix.len();
            true
        } else {
            false
        }
    }
    fn parse(&mut self) -> Result<Value, ToolError> {
        self.take("<?php");
        self.take("return");
        let result = self.value(0)?;
        self.take(";");
        self.take("?>");
        self.whitespace();
        if !self.rest().is_empty() {
            return Err(error("Unexpected PHP expression after value"));
        }
        Ok(result)
    }
    fn value(&mut self, depth: usize) -> Result<Value, ToolError> {
        if depth > 128 {
            return Err(error("PHP nesting exceeds 128 levels"));
        }
        self.whitespace();
        if self.take("[") {
            return self.array("]", depth + 1);
        }
        if self.take("array") {
            if !self.take("(") {
                return Err(error("Expected '(' after array"));
            }
            return self.array(")", depth + 1);
        }
        if self.rest().starts_with('\'') || self.rest().starts_with('"') {
            return self.string().map(Value::String);
        }
        for (word, value) in [
            ("true", Value::Bool(true)),
            ("false", Value::Bool(false)),
            ("null", Value::Null),
        ] {
            if self.rest().starts_with(word)
                && self.rest()[word.len()..]
                    .chars()
                    .next()
                    .is_none_or(|c| !c.is_ascii_alphanumeric() && c != '_')
            {
                self.pos += word.len();
                return Ok(value);
            }
        }
        let end = self
            .rest()
            .find(|c: char| !(c.is_ascii_digit() || matches!(c, '-' | '+' | '.' | 'e' | 'E')))
            .unwrap_or(self.rest().len());
        if end == 0 {
            return Err(error("Expected a PHP literal"));
        }
        let raw = &self.rest()[..end];
        let number = raw
            .parse::<Number>()
            .map_err(|_| error("Invalid PHP number"))?;
        self.pos += end;
        Ok(Value::Number(number))
    }
    fn string(&mut self) -> Result<String, ToolError> {
        let quote = self
            .rest()
            .chars()
            .next()
            .ok_or_else(|| error("Expected a quoted string"))?;
        self.pos += quote.len_utf8();
        let mut output = String::new();
        while let Some(ch) = self.rest().chars().next() {
            self.pos += ch.len_utf8();
            if ch == quote {
                return Ok(output);
            }
            if quote == '"' && ch == '$' {
                return Err(error("PHP string interpolation is not supported"));
            }
            if ch != '\\' {
                output.push(ch);
                continue;
            }
            let next = self
                .rest()
                .chars()
                .next()
                .ok_or_else(|| error("Unterminated escape"))?;
            self.pos += next.len_utf8();
            match (quote, next) {
                ('\'', '\\' | '\'') => output.push(next),
                ('\'', _) => {
                    output.push('\\');
                    output.push(next);
                }
                ('"', 'n') => output.push('\n'),
                ('"', 'r') => output.push('\r'),
                ('"', 't') => output.push('\t'),
                ('"', '\\' | '"' | '$') => output.push(next),
                ('"', _) => {
                    output.push('\\');
                    output.push(next);
                }
                _ => unreachable!(),
            }
        }
        Err(error("Unterminated PHP string"))
    }
    fn array(&mut self, end: &str, depth: usize) -> Result<Value, ToolError> {
        let mut pairs = Vec::new();
        let mut index = 0u64;
        loop {
            if self.take(end) {
                break;
            }
            let first = self.value(depth)?;
            let (key, value) = if self.take("=>") {
                let key = match first {
                    Value::String(key) => key,
                    Value::Number(number) if number.is_i64() || number.is_u64() => {
                        number.to_string()
                    }
                    _ => return Err(error("PHP array keys must be strings or integers")),
                };
                if let Ok(n) = key.parse::<u64>() {
                    index = index.max(n.saturating_add(1));
                }
                (key, self.value(depth)?)
            } else {
                let key = index.to_string();
                index = index
                    .checked_add(1)
                    .ok_or_else(|| error("PHP array index is too large"))?;
                (key, first)
            };
            pairs.push((key, value));
            if self.take(end) {
                break;
            }
            if !self.take(",") {
                return Err(error("Expected ',' or array terminator"));
            }
        }
        Ok(pairs_value(pairs))
    }
}

fn pairs_value(pairs: Vec<(String, Value)>) -> Value {
    if pairs
        .iter()
        .enumerate()
        .all(|(i, (key, _))| *key == i.to_string())
    {
        Value::Array(pairs.into_iter().map(|(_, value)| value).collect())
    } else {
        Value::Object(pairs.into_iter().collect::<Map<_, _>>())
    }
}

struct Serialized<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> Serialized<'a> {
    fn new(input: &'a str) -> Self {
        Self {
            bytes: input.as_bytes(),
            pos: 0,
        }
    }
    fn expect(&mut self, text: &[u8]) -> Result<(), ToolError> {
        if self.bytes[self.pos..].starts_with(text) {
            self.pos += text.len();
            Ok(())
        } else {
            Err(error("Invalid PHP serialized value"))
        }
    }
    fn until(&mut self, delimiter: u8) -> Result<&'a str, ToolError> {
        let start = self.pos;
        let offset = self.bytes[start..]
            .iter()
            .position(|&b| b == delimiter)
            .ok_or_else(|| error("Unterminated PHP serialized value"))?;
        self.pos += offset + 1;
        std::str::from_utf8(&self.bytes[start..start + offset])
            .map_err(|_| error("Serialized value is not UTF-8"))
    }
    fn value(&mut self, depth: usize) -> Result<Value, ToolError> {
        if depth > 128 {
            return Err(error("Serialized nesting exceeds 128 levels"));
        }
        if self.bytes[self.pos..].starts_with(b"N;") {
            self.pos += 2;
            return Ok(Value::Null);
        }
        let kind = *self
            .bytes
            .get(self.pos)
            .ok_or_else(|| error("Missing serialized value"))?;
        self.pos += 1;
        self.expect(b":")?;
        match kind {
            b'b' => match self.until(b';')? {
                "0" => Ok(Value::Bool(false)),
                "1" => Ok(Value::Bool(true)),
                _ => Err(error("Invalid serialized boolean")),
            },
            b'i' | b'd' => {
                let raw = self.until(b';')?;
                let number = raw
                    .parse::<Number>()
                    .map_err(|_| error("Invalid serialized number"))?;
                if kind == b'i' && !number.is_i64() && !number.is_u64() {
                    return Err(error("Invalid serialized integer"));
                }
                Ok(Value::Number(number))
            }
            b's' => {
                let length = self
                    .until(b':')?
                    .parse::<usize>()
                    .map_err(|_| error("Invalid string byte length"))?;
                self.expect(b"\"")?;
                let end = self
                    .pos
                    .checked_add(length)
                    .filter(|end| *end <= self.bytes.len())
                    .ok_or_else(|| error("Serialized string exceeds input"))?;
                let value = std::str::from_utf8(&self.bytes[self.pos..end])
                    .map_err(|_| error("Serialized string is not UTF-8"))?
                    .to_owned();
                self.pos = end;
                self.expect(b"\";")?;
                Ok(Value::String(value))
            }
            b'a' => {
                let length = self
                    .until(b':')?
                    .parse::<usize>()
                    .map_err(|_| error("Invalid array length"))?;
                if length > self.bytes.len() / 4 {
                    return Err(error("Serialized array length exceeds input"));
                }
                self.expect(b"{")?;
                let mut pairs = Vec::with_capacity(length);
                for _ in 0..length {
                    let key = match self.value(depth + 1)? {
                        Value::String(key) => key,
                        Value::Number(key) if key.is_i64() || key.is_u64() => key.to_string(),
                        _ => return Err(error("Serialized array key must be a string or integer")),
                    };
                    pairs.push((key, self.value(depth + 1)?));
                }
                self.expect(b"}")?;
                Ok(pairs_value(pairs))
            }
            _ => Err(error(
                "Unsupported PHP serialized type; use scalars and arrays",
            )),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn invoke(
        tool: &str,
        input: &str,
        mode: &str,
        secondary: Option<&str>,
    ) -> Result<String, ToolError> {
        run(
            tool,
            input,
            &RunOptions {
                mode: Some(mode.into()),
                secondary: secondary.map(str::to_owned),
            },
        )
    }

    #[test]
    fn yaml_json_round_trip_and_invalid() {
        let json = invoke("yaml-json", "name: Alice\nactive: true\n", "", None).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&json).unwrap(),
            serde_json::json!({"name":"Alice","active":true})
        );
        assert!(invoke("json-yaml", &json, "", None)
            .unwrap()
            .contains("name: Alice"));
        assert!(invoke("yaml-json", "name: [", "", None).is_err());
    }

    #[test]
    fn csv_quotes_missing_fields_and_nested_json() {
        let csv = invoke(
            "json-csv",
            r#"[{"name":"A,B","n":2},{"name":"C","extra":true}]"#,
            "",
            None,
        )
        .unwrap();
        assert_eq!(csv, "name,n,extra\n\"A,B\",2,\nC,,true\n");
        let parsed = invoke("csv-json", &csv, "", None).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&parsed).unwrap()[0]["name"],
            "A,B"
        );
        assert!(invoke("csv-json", "a,a\n1,2\n", "", None).is_err());
        assert!(invoke("json-csv", r#"[{"x":[1]}]"#, "", None).is_err());
    }

    #[test]
    fn csv_options_flatten_header_delimiter_and_transpose() {
        let csv = invoke(
            "json-csv",
            r#"[{"name":"A;B","detail":{"age":3}},{"name":"C","detail":{"age":4}}]"#,
            "",
            Some(r#"{"delimiter":";","header":false,"flatten":true}"#),
        )
        .unwrap();
        assert_eq!(csv, "\"A;B\";3\nC;4\n");
        let rows = invoke(
            "csv-json",
            "name;Alice;Bob\nage;3;4\n",
            "minify",
            Some(r#"{"delimiter":";","transpose":true}"#),
        )
        .unwrap();
        assert_eq!(
            rows,
            r#"[{"name":"Alice","age":"3"},{"name":"Bob","age":"4"}]"#
        );
        let rows = invoke(
            "csv-json",
            "Alice;3\nBob;4\n",
            "minify",
            Some(r#"{"delimiter":";","header":false}"#),
        )
        .unwrap();
        assert_eq!(rows, r#"[["Alice","3"],["Bob","4"]]"#);
        assert!(invoke("csv-json", "x", "", Some(r#"{"delimiter":"||"}"#)).is_err());
        assert!(invoke(
            "json-csv",
            r#"[{"a.b":1,"a":{"b":2}}]"#,
            "",
            Some(r#"{"flatten":true}"#)
        )
        .is_err());
        assert_eq!(
            invoke("yaml-json", "a: 1", "minify", None).unwrap(),
            r#"{"a":1}"#
        );
    }

    #[test]
    fn base_cases_lines_and_entities() {
        assert_eq!(
            invoke("number-base", "-0xff", "bin", Some("16")).unwrap(),
            "-11111111"
        );
        assert!(invoke("number-base", "2", "dec", Some("2")).is_err());
        assert_eq!(
            invoke("case", "helloWorld", "snake", None).unwrap(),
            "hello_world"
        );
        assert_eq!(
            invoke("lines", "b\na\nb\n", "sort-dedupe", None).unwrap(),
            "a\nb\n"
        );
        assert_eq!(
            invoke("html-entity", "&lt;x&gt;&amp;", "decode", None).unwrap(),
            "<x>&"
        );
        assert_eq!(
            invoke("escape", "a\n\"", "encode", None).unwrap(),
            r#"a\n\""#
        );
        assert_eq!(
            invoke("escape", r#"a\n\""#, "decode", None).unwrap(),
            "a\n\""
        );
    }

    #[test]
    fn php_literal_and_serialized_values_round_trip() {
        let php = "['name' => '한글', 'items' => [1, true, null], 'quote' => 'a\\'b']";
        let result = invoke("php-json", php, "", None).unwrap();
        let value: Value = serde_json::from_str(&result).unwrap();
        assert_eq!(value["name"], "한글");
        assert_eq!(value["quote"], "a'b");
        let encoded = invoke("php-serialize", php, "", None).unwrap();
        assert!(encoded.contains("s:6:\"한글\";"));
        let decoded = invoke("php-unserialize", &encoded, "", None).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&invoke("php-json", &decoded, "", None).unwrap())
                .unwrap(),
            value
        );
        assert!(invoke("php-json", "system('id')", "", None).is_err());
        assert!(invoke("php-json", "\"Hello $name\"", "", None).is_err());
        assert!(invoke("php-unserialize", "O:4:\"Test\":0:{}", "", None).is_err());
        assert!(invoke("php-unserialize", "s:1:\"한\";", "", None).is_err());
    }
}
