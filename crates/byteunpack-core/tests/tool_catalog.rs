use byteunpack_core::{run_tool, RunOptions};
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Deserialize)]
struct Case {
    tool: String,
    mode: String,
    input: String,
    secondary: Option<String>,
    expect: Expectation,
}

#[derive(Deserialize)]
struct Expectation {
    kind: String,
    value: Value,
}

#[test]
fn catalog_tool_modes_return_expected_results() {
    let cases: Vec<Case> =
        serde_json::from_str(include_str!("../../../verification/all-tool-cases.json"))
            .expect("tool cases must be valid JSON");
    let mut failures = Vec::new();
    let mut tools = BTreeSet::new();
    for case in &cases {
        tools.insert(case.tool.as_str());
        let result = run_tool(
            &case.tool,
            &case.input,
            &RunOptions {
                mode: Some(case.mode.clone()),
                secondary: case.secondary.clone(),
            },
        );
        let detail = match (&*case.expect.kind, result) {
            ("error", Err(error)) => {
                let expected = case.expect.value.as_str().unwrap();
                if error.to_string().contains(expected) {
                    None
                } else {
                    Some(format!(
                        "expected error containing {expected:?}, got {error}"
                    ))
                }
            }
            ("error", Ok(output)) => Some(format!("expected error, got {output:?}")),
            (_, Err(error)) => Some(format!("unexpected error: {error}")),
            ("equals", Ok(output)) => {
                let expected = case.expect.value.as_str().unwrap();
                if output == expected {
                    None
                } else {
                    Some(format!("expected {expected:?}, got {output:?}"))
                }
            }
            ("contains", Ok(output)) => {
                let expected = case.expect.value.as_str().unwrap();
                if output.contains(expected) {
                    None
                } else {
                    Some(format!(
                        "expected output containing {expected:?}, got {output:?}"
                    ))
                }
            }
            ("json", Ok(output)) => match serde_json::from_str::<Value>(&output) {
                Ok(actual) if actual == case.expect.value => None,
                _ => Some(format!(
                    "expected JSON {}, got {output:?}",
                    case.expect.value
                )),
            },
            ("regex", Ok(output)) => {
                let pattern = case.expect.value.as_str().unwrap();
                if regex::Regex::new(pattern).unwrap().is_match(&output) {
                    None
                } else {
                    Some(format!("expected match {pattern:?}, got {output:?}"))
                }
            }
            (kind, Ok(_)) => Some(format!("unknown expectation kind {kind}")),
        };
        if let Some(detail) = detail {
            failures.push(format!("{} [{}]: {detail}", case.tool, case.mode));
        }
    }
    assert_eq!(
        tools.len(),
        47,
        "the fixture must cover the full current catalog"
    );
    assert!(
        failures.is_empty(),
        "{} failure(s):\n{}",
        failures.len(),
        failures.join("\n")
    );
}

#[test]
fn stylesheet_minify_does_not_expand_valid_compact_input() {
    for (tool, input) in [
        ("css-format", "a:hover{color:red}"),
        ("css-format", "a{content:\"two words\";--space: 1  2}"),
        ("less-format", "@x:red;a:hover{color:@x}"),
        ("scss-format", "$x:red;a:hover{color:$x}"),
    ] {
        let result = run_tool(
            tool,
            input,
            &RunOptions {
                mode: Some("minify".into()),
                secondary: None,
            },
        )
        .unwrap();
        assert!(
            result.len() <= input.len(),
            "{tool} expanded {input:?} to {result:?}"
        );
        assert_eq!(result, input, "{tool} altered a compact input");
    }
}
