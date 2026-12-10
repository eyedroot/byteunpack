use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io::Read, path::Path};

const MAX_STATE_SIZE: u64 = 32 * 1024;
const MAX_DISPLAYS: usize = 32;

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub(super) struct Offset {
    pub x: f64,
    pub top: f64,
}

#[derive(Deserialize, Serialize)]
#[serde(default)]
pub(super) struct PanelState {
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub positions: BTreeMap<String, Offset>,
    pub transparent: bool,
}

impl Default for PanelState {
    fn default() -> Self {
        Self {
            width: Some(680.0),
            height: Some(480.0),
            positions: BTreeMap::new(),
            transparent: false,
        }
    }
}

impl PanelState {
    pub fn read(path: &Path) -> Self {
        let mut bytes = Vec::new();
        let Ok(file) = fs::File::open(path) else {
            return Self::default();
        };
        if file
            .take(MAX_STATE_SIZE + 1)
            .read_to_end(&mut bytes)
            .is_err()
            || bytes.len() as u64 > MAX_STATE_SIZE
        {
            return Self::default();
        }
        serde_json::from_slice(&bytes).unwrap_or_default()
    }

    pub fn write(&self, path: &Path) -> Result<(), String> {
        let directory = path
            .parent()
            .ok_or("Quick Panel settings path is unavailable")?;
        fs::create_dir_all(directory).map_err(|error| error.to_string())?;
        let mut file =
            tempfile::NamedTempFile::new_in(directory).map_err(|error| error.to_string())?;
        serde_json::to_writer(file.as_file_mut(), self).map_err(|error| error.to_string())?;
        file.as_file()
            .sync_all()
            .map_err(|error| error.to_string())?;
        file.persist(path)
            .map_err(|error| error.error.to_string())?;
        Ok(())
    }

    pub fn record_position(&mut self, id: String, offset: Offset) {
        if !offset.x.is_finite() || !offset.top.is_finite() {
            return;
        }
        if self.positions.len() >= MAX_DISPLAYS && !self.positions.contains_key(&id) {
            self.positions.pop_first();
        }
        self.positions.insert(id, offset);
    }

    pub fn record_size(&mut self, width: f64, height: f64, resized: bool) {
        if resized {
            self.width = Some(width);
            self.height = Some(height);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn geometry_and_opacity_round_trip_without_user_content() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("panel.json");
        let mut state = PanelState {
            width: Some(720.0),
            height: Some(500.0),
            transparent: true,
            ..Default::default()
        };
        state.record_position("display".into(), Offset { x: 20.0, top: 25.0 });
        state.write(&path).unwrap();
        let loaded = PanelState::read(&path);
        assert_eq!(loaded.width, Some(720.0));
        assert_eq!(loaded.height, Some(500.0));
        assert!(loaded.transparent);
        assert_eq!(loaded.positions["display"].top, 25.0);
    }

    #[test]
    fn ignores_corrupt_or_oversized_state() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("panel.json");
        fs::write(&path, b"{").unwrap();
        assert!(!PanelState::read(&path).transparent);
        fs::write(&path, vec![b' '; MAX_STATE_SIZE as usize + 1]).unwrap();
        assert!(PanelState::read(&path).positions.is_empty());
    }

    #[test]
    fn moving_a_clamped_panel_preserves_requested_size_until_resized() {
        let mut state = PanelState {
            width: Some(1200.0),
            height: Some(900.0),
            ..Default::default()
        };
        state.record_size(800.0, 600.0, false);
        assert_eq!((state.width, state.height), (Some(1200.0), Some(900.0)));
        state.record_size(750.0, 550.0, true);
        assert_eq!((state.width, state.height), (Some(750.0), Some(550.0)));
    }
}
