use std::{collections::HashSet, path::Path};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TabMeta {
    pub id: String,
    pub name: String,
    pub tool_id: String,
    pub mode: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub id: String,
    pub tab_ids: Vec<String>,
    pub active_id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceLayout {
    pub groups: Vec<Group>,
    pub active_group_id: String,
    pub split_direction: Option<String>,
    pub tabs: Vec<TabMeta>,
    pub active_id: String,
    pub next_number: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedTab {
    pub id: String,
    pub name: String,
    pub tool_id: String,
    pub mode: String,
    pub input: String,
    pub secondary: String,
    pub parameters: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manual_run_required: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drafts: Option<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSave {
    pub layout: Option<WorkspaceLayout>,
    pub tabs: Vec<PersistedTab>,
}

pub struct WorkspaceStore {
    connection: Connection,
}

impl WorkspaceStore {
    pub fn open(path: &Path) -> Result<Self, String> {
        let connection = Connection::open(path).map_err(|e| e.to_string())?;
        connection
            .execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;")
            .map_err(|error| error.to_string())?;
        connection
            .execute_batch(include_str!("workspace_schema.sql"))
            .map_err(|error| error.to_string())?;
        Ok(Self { connection })
    }

    pub fn load_layout(&self) -> Result<Option<WorkspaceLayout>, String> {
        let snapshot = self
            .connection
            .unchecked_transaction()
            .map_err(|error| error.to_string())?;
        let state = snapshot.query_row("SELECT active_group_id,split_direction,active_id,next_number FROM workspace_state WHERE id=1", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).optional().map_err(|e| e.to_string())?;
        let Some((active_group_id, split_direction, active_id, next_number)) = state else {
            return Ok(None);
        };
        let mut statement = snapshot
            .prepare("SELECT id,name,tool_id,mode FROM tabs ORDER BY position")
            .map_err(|e| e.to_string())?;
        let tabs = statement
            .query_map([], |r| {
                Ok(TabMeta {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    tool_id: r.get(2)?,
                    mode: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?;
        drop(statement);
        let mut statement = snapshot
            .prepare("SELECT id,active_id FROM tab_groups ORDER BY position")
            .map_err(|e| e.to_string())?;
        let groups = statement
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?
            .map(|row| {
                let (id, active_id) = row.map_err(|e| e.to_string())?;
                let mut members = snapshot
                    .prepare("SELECT tab_id FROM group_tabs WHERE group_id=?1 ORDER BY position")
                    .map_err(|e| e.to_string())?;
                let tab_ids = members
                    .query_map([&id], |r| r.get(0))
                    .map_err(|e| e.to_string())?
                    .collect::<rusqlite::Result<Vec<_>>>()
                    .map_err(|e| e.to_string())?;
                Ok(Group {
                    id,
                    active_id,
                    tab_ids,
                })
            })
            .collect::<Result<Vec<_>, String>>()?;
        drop(statement);
        snapshot.commit().map_err(|error| error.to_string())?;
        Ok(Some(WorkspaceLayout {
            groups,
            active_group_id,
            split_direction,
            tabs,
            active_id,
            next_number,
        }))
    }

    pub fn load_tab(&self, id: &str) -> Result<Option<PersistedTab>, String> {
        let value = self.connection.query_row("SELECT t.id,t.name,t.tool_id,t.mode,c.input,c.secondary,c.output,c.properties FROM tabs t JOIN tab_content c ON c.tab_id=t.id WHERE t.id=?1", [id], |r| {
            Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?,r.get::<_,String>(5)?,r.get::<_,Option<String>>(6)?,r.get::<_,String>(7)?))
        }).optional().map_err(|e| e.to_string())?;
        value
            .map(
                |(id, name, tool_id, mode, input, secondary, output, properties)| {
                    let p: Value = serde_json::from_str(&properties).map_err(|e| e.to_string())?;
                    Ok(PersistedTab {
                        id,
                        name,
                        tool_id,
                        mode,
                        input,
                        secondary,
                        output,
                        parameters: p.get("parameters").cloned().unwrap_or(json!({})),
                        output_mode: p
                            .get("outputMode")
                            .and_then(|x| x.as_str())
                            .map(str::to_owned),
                        modified: p.get("modified").and_then(Value::as_bool),
                        manual_run_required: p.get("manualRunRequired").and_then(Value::as_bool),
                        drafts: p.get("drafts").cloned().filter(|v| !v.is_null()),
                    })
                },
            )
            .transpose()
    }

    pub fn save(&mut self, request: WorkspaceSave) -> Result<(), String> {
        if let Some(layout) = &request.layout {
            validate(layout)?;
        }
        let tx = self.connection.transaction().map_err(|e| e.to_string())?;
        if let Some(layout) = &request.layout {
            tx.execute("DELETE FROM tab_groups", [])
                .map_err(|e| e.to_string())?;
            for (position, tab) in layout.tabs.iter().enumerate() {
                tx.execute("INSERT INTO tabs(id,name,tool_id,mode,position) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET name=excluded.name,tool_id=excluded.tool_id,mode=excluded.mode,position=excluded.position WHERE name IS NOT excluded.name OR tool_id IS NOT excluded.tool_id OR mode IS NOT excluded.mode OR position IS NOT excluded.position", params![tab.id,tab.name,tab.tool_id,tab.mode,position as i64]).map_err(|e| e.to_string())?;
            }
            for (position, group) in layout.groups.iter().enumerate() {
                tx.execute(
                    "INSERT INTO tab_groups VALUES(?1,?2,?3)",
                    params![group.id, position as i64, group.active_id],
                )
                .map_err(|e| e.to_string())?;
                for (index, id) in group.tab_ids.iter().enumerate() {
                    tx.execute(
                        "INSERT INTO group_tabs VALUES(?1,?2,?3)",
                        params![group.id, id, index as i64],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
            tx.execute(
                "DELETE FROM tabs WHERE id NOT IN (SELECT tab_id FROM group_tabs)",
                [],
            )
            .map_err(|e| e.to_string())?;
            tx.execute("INSERT INTO workspace_state VALUES(1,?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET active_group_id=excluded.active_group_id,split_direction=excluded.split_direction,active_id=excluded.active_id,next_number=excluded.next_number", params![layout.active_group_id,layout.split_direction,layout.active_id,layout.next_number]).map_err(|e| e.to_string())?;
        }
        for mut tab in request.tabs {
            redact(&tab.tool_id, &tab.mode, &mut tab.parameters);
            if let Some(Value::Object(drafts)) = &mut tab.drafts {
                for (tool, draft) in drafts {
                    if let Value::Object(fields) = draft {
                        fields.remove("error");
                        let mode = fields
                            .get("mode")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_owned();
                        if let Some(parameters) = fields.get_mut("parameters") {
                            redact(tool, &mode, parameters);
                        }
                    }
                }
            }
            let properties = json!({"parameters":tab.parameters,"outputMode":tab.output_mode,"modified":tab.modified,"manualRunRequired":tab.manual_run_required,"drafts":tab.drafts}).to_string();
            let exists: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM tabs WHERE id=?1)",
                    [&tab.id],
                    |r| r.get(0),
                )
                .map_err(|e| e.to_string())?;
            if !exists {
                return Err(format!("Unknown tab {}", tab.id));
            }
            tx.execute("INSERT INTO tab_content VALUES(?1,?2,?3,?4,?5) ON CONFLICT(tab_id) DO UPDATE SET input=excluded.input,secondary=excluded.secondary,output=excluded.output,properties=excluded.properties WHERE input IS NOT excluded.input OR secondary IS NOT excluded.secondary OR output IS NOT excluded.output OR properties IS NOT excluded.properties",params![tab.id,tab.input,tab.secondary,tab.output,properties]).map_err(|e| e.to_string())?;
        }
        if request.layout.is_some() {
            let missing: bool = tx
                .query_row(
                    "SELECT EXISTS(
                        SELECT 1 FROM tabs t
                        WHERE NOT EXISTS (SELECT 1 FROM tab_content c WHERE c.tab_id=t.id)
                    )",
                    [],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;
            if missing {
                return Err("The workspace contains a tab with no saved content.".into());
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }
}

fn redact(tool: &str, mode: &str, parameters: &mut Value) {
    if tool == "jwt" && mode.starts_with("hs") {
        if let Some(fields) = parameters.as_object_mut() {
            fields.remove("key");
        }
    }
}

fn validate(layout: &WorkspaceLayout) -> Result<(), String> {
    let ids: HashSet<_> = layout.tabs.iter().map(|t| &t.id).collect();
    if !(2..=9_007_199_254_740_991).contains(&layout.next_number)
        || ids.len() != layout.tabs.len()
        || ids.is_empty()
        || layout.groups.is_empty()
        || layout.groups.len() > 2
    {
        return Err("Invalid tabs or groups".into());
    }
    let mut groups = HashSet::new();
    let mut referenced = HashSet::new();
    for group in &layout.groups {
        if !groups.insert(&group.id)
            || group.tab_ids.is_empty()
            || !group.tab_ids.contains(&group.active_id)
        {
            return Err("Invalid group".into());
        }
        let mut members = HashSet::new();
        for id in &group.tab_ids {
            if !ids.contains(id) || !members.insert(id) {
                return Err("Invalid group member".into());
            }
            referenced.insert(id);
        }
    }
    if referenced != ids
        || !layout
            .groups
            .iter()
            .any(|g| g.id == layout.active_group_id && g.active_id == layout.active_id)
        || (layout.groups.len() == 1 && layout.split_direction.is_some())
        || (layout.groups.len() == 2
            && !matches!(
                layout.split_direction.as_deref(),
                Some("horizontal" | "vertical")
            ))
    {
        return Err("Invalid workspace layout".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_round_trips_redacts_secrets_and_rejects_invalid_layout() {
        let mut store = WorkspaceStore::open(Path::new(":memory:")).unwrap();
        let layout: WorkspaceLayout = serde_json::from_value(json!({
            "groups":[{"id":"g1","tabIds":["t1"],"activeId":"t1"},{"id":"g2","tabIds":["t1"],"activeId":"t1"}],
            "activeGroupId":"g1","splitDirection":"horizontal","tabs":[{"id":"t1","name":"Tab","toolId":"jwt","mode":"hs256"}],"activeId":"t1","nextNumber":2
        })).unwrap();
        let tab: PersistedTab = serde_json::from_value(json!({
            "id":"t1","name":"Tab","toolId":"jwt","mode":"hs256","input":"hello","secondary":"","parameters":{"key":"secret","other":"kept"},
            "drafts":{"jwt":{"mode":"hs512","parameters":{"key":"secret2"}}}
        })).unwrap();
        store
            .save(WorkspaceSave {
                layout: Some(layout.clone()),
                tabs: vec![tab],
            })
            .unwrap();
        assert_eq!(store.load_layout().unwrap().unwrap().groups.len(), 2);
        let saved = store.load_tab("t1").unwrap().unwrap();
        assert_eq!(saved.input, "hello");
        assert_eq!(saved.parameters, json!({"other":"kept"}));
        assert_eq!(saved.drafts.unwrap()["jwt"]["parameters"], json!({}));
        let mut invalid = layout;
        invalid.groups[0].active_id = "missing".into();
        assert!(store
            .save(WorkspaceSave {
                layout: Some(invalid),
                tabs: vec![]
            })
            .is_err());
        assert_eq!(store.load_tab("t1").unwrap().unwrap().input, "hello");
        assert!(store.load_tab("missing").unwrap().is_none());
    }

    #[test]
    fn layout_and_dirty_body_remain_consistent_across_reopens() {
        let directory = std::env::temp_dir().join(format!(
            "byteunpack-workspace-test-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        std::fs::create_dir(&directory).unwrap();
        let path = directory.join("workspace.sqlite");
        let mut store = WorkspaceStore::open(&path).unwrap();
        let mut layout: WorkspaceLayout = serde_json::from_value(json!({
            "groups": [{"id":"g","tabIds":["a","b"],"activeId":"a"}],
            "activeGroupId":"g","splitDirection":null,
            "tabs":[{"id":"a","name":"Original","toolId":"json","mode":"format"},
                    {"id":"b","name":"B","toolId":"json","mode":"format"}],
            "activeId":"a","nextNumber":3
        }))
        .unwrap();
        let tab = |id: &str, input: &str| -> PersistedTab {
            serde_json::from_value(json!({
                "id": id, "name": "Original", "toolId": "json", "mode": "format",
                "input": input, "secondary": "", "parameters": {}
            }))
            .unwrap()
        };

        store
            .save(WorkspaceSave {
                layout: Some(layout.clone()),
                tabs: vec![tab("a", "{\"edited\":false}"), tab("b", "second")],
            })
            .unwrap();
        layout.tabs[0].name = "Renamed".into();
        store
            .save(WorkspaceSave {
                layout: Some(layout.clone()),
                tabs: vec![tab("a", "{\"edited\":true}")],
            })
            .unwrap();
        assert_eq!(store.load_tab("a").unwrap().unwrap().name, "Renamed");
        assert_eq!(store.load_tab("b").unwrap().unwrap().input, "second");

        layout.tabs.pop();
        layout.groups[0].tab_ids.pop();
        assert!(store
            .save(WorkspaceSave {
                layout: Some(layout.clone()),
                tabs: vec![tab("missing", "fail")],
            })
            .is_err());
        assert!(store.load_tab("b").unwrap().is_some());
        store
            .save(WorkspaceSave {
                layout: Some(layout),
                tabs: vec![],
            })
            .unwrap();
        drop(store);

        let reopened = WorkspaceStore::open(&path).unwrap();
        assert_eq!(reopened.load_layout().unwrap().unwrap().tabs.len(), 1);
        assert_eq!(
            reopened.load_tab("a").unwrap().unwrap().input,
            "{\"edited\":true}"
        );
        assert!(reopened.load_tab("b").unwrap().is_none());
        drop(reopened);
        std::fs::remove_dir_all(directory).unwrap();
    }
}
