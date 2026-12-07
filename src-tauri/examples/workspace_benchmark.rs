#[path = "../src/workspace_store.rs"]
mod workspace_store;

use std::{
    fs,
    path::PathBuf,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use workspace_store::{
    Group, PersistedTab, TabMeta, WorkspaceLayout, WorkspaceSave, WorkspaceStore,
};

fn measure(mut action: impl FnMut()) -> Vec<Duration> {
    (0..10)
        .map(|_| {
            let start = Instant::now();
            action();
            start.elapsed()
        })
        .collect()
}

fn report(label: &str, mut samples: Vec<Duration>) {
    samples.sort();
    let millis = |sample: Duration| sample.as_secs_f64() * 1000.0;
    println!(
        "{label:<28} p50 {:>9.2} ms  p95 {:>9.2} ms",
        millis(samples[4]),
        millis(samples[9])
    );
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let temp_path = std::env::temp_dir().join(format!(
        "byteunpack-workspace-benchmark-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos()
    ));
    fs::create_dir(&temp_path)?;
    let result = run(&temp_path);
    fs::remove_dir_all(&temp_path)?;
    result.map_err(Into::into)
}

fn run(directory: &PathBuf) -> Result<(), String> {
    println!("10 sequential samples, same process, warm OS filesystem cache. SQLite uses WAL.");
    println!("Each scenario has four tabs with equal-size input and output.");
    for size_mib in [1, 5, 30] {
        let text = "x".repeat(size_mib * 1024 * 1024);
        let tabs: Vec<PersistedTab> = (1..=4)
            .map(|index| PersistedTab {
                id: format!("tab-{index}"),
                name: format!("Tab {index}"),
                tool_id: "json".into(),
                mode: "format".into(),
                input: text.clone(),
                secondary: String::new(),
                parameters: serde_json::json!({}),
                output: Some(text.clone()),
                output_mode: Some("format".into()),
                modified: Some(false),
                manual_run_required: Some(true),
                drafts: None,
            })
            .collect();
        let ids: Vec<_> = tabs.iter().map(|tab| tab.id.clone()).collect();
        let layout = WorkspaceLayout {
            groups: vec![Group {
                id: "group-1".into(),
                tab_ids: ids,
                active_id: "tab-1".into(),
            }],
            active_group_id: "group-1".into(),
            split_direction: None,
            tabs: tabs
                .iter()
                .map(|tab| TabMeta {
                    id: tab.id.clone(),
                    name: tab.name.clone(),
                    tool_id: tab.tool_id.clone(),
                    mode: tab.mode.clone(),
                })
                .collect(),
            active_id: "tab-1".into(),
            next_number: 5,
        };
        let path = directory.join(format!("{size_mib}.sqlite"));
        let mut db = WorkspaceStore::open(&path)?;
        db.save(WorkspaceSave {
            layout: Some(layout.clone()),
            tabs: tabs.clone(),
        })?;
        let json_path = directory.join(format!("{size_mib}.json"));
        let json = serde_json::to_vec(&tabs).unwrap();
        fs::write(&json_path, &json).unwrap();
        println!(
            "\n{size_mib} MiB input + {size_mib} MiB output per tab; total {} MiB",
            size_mib * 8
        );
        report(
            "Reopen + load metadata",
            measure(|| {
                let reopened = WorkspaceStore::open(&path).unwrap();
                assert_eq!(reopened.load_layout().unwrap().unwrap().tabs.len(), 4);
            }),
        );
        report(
            "Load active tab body",
            measure(|| {
                let tab = db.load_tab("tab-1").unwrap().unwrap();
                assert_eq!(tab.input.len(), size_mib * 1024 * 1024);
            }),
        );
        let mut index = 0;
        report(
            "Load selected tab body",
            measure(|| {
                index = index % 4 + 1;
                assert!(db.load_tab(&format!("tab-{index}")).unwrap().is_some());
            }),
        );
        let mut modified = tabs[0].clone();
        report(
            "Save changed tab body",
            measure(|| {
                modified.input.replace_range(
                    0..1,
                    if modified.input.starts_with('x') {
                        "y"
                    } else {
                        "x"
                    },
                );
                db.save(WorkspaceSave {
                    layout: None,
                    tabs: vec![modified.clone()],
                })
                .unwrap();
            }),
        );
        report(
            "JSON read + parse all tabs",
            measure(|| {
                let bytes = fs::read(&json_path).unwrap();
                let parsed: Vec<PersistedTab> = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(parsed.len(), 4);
            }),
        );
        report(
            "JSON serialize + write all",
            measure(|| {
                let bytes = serde_json::to_vec(&tabs).unwrap();
                fs::write(&json_path, bytes).unwrap();
            }),
        );
    }
    Ok(())
}
