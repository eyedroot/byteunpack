use crate::updater;
use serde::{Deserialize, Serialize};
use std::time::Duration;

const RELEASES_URL: &str = "https://github.com/eyedroot/byteunpack/releases";
const REPOSITORY_URL: &str = "https://github.com/eyedroot/byteunpack";
const RELEASE_API: &str = "https://api.github.com/repos/eyedroot/byteunpack/releases/latest";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct UpdateStatus {
    pub(super) current: String,
    pub(super) latest: Option<String>,
    pub(super) update_available: bool,
    pub(super) release_url: Option<String>,
    pub(super) notes: Option<String>,
    pub(super) can_install: bool,
}

pub(super) fn installable_update_status(current: &str, update: &tauri_plugin_updater::Update) -> UpdateStatus {
    UpdateStatus {
        current: current.to_owned(),
        latest: Some(format!("v{}", update.version)),
        update_available: true,
        release_url: Some(RELEASES_URL.to_owned()),
        notes: update.body.clone(),
        can_install: true,
    }
}

#[derive(Deserialize)]
pub(super) struct LatestRelease {
    pub(super) tag_name: String,
    pub(super) prerelease: bool,
}

pub(super) fn update_status(
    current: &str,
    latest: Option<LatestRelease>,
) -> Result<UpdateStatus, String> {
    let current_version = semver::Version::parse(current).map_err(|error| error.to_string())?;
    let Some(release) = latest else {
        return Ok(UpdateStatus {
            current: current.to_owned(),
            latest: None,
            update_available: false,
            release_url: None,
            notes: None,
            can_install: false,
        });
    };
    let version = semver::Version::parse(release.tag_name.trim_start_matches('v'))
        .map_err(|error| format!("Invalid release version: {error}"))?;
    let update_available =
        !release.prerelease && version.pre.is_empty() && version > current_version;
    Ok(UpdateStatus {
        current: current.to_owned(),
        latest: Some(release.tag_name),
        update_available,
        release_url: Some(RELEASES_URL.to_owned()),
        notes: None,
        can_install: false,
    })
}

#[tauri::command]
pub(super) async fn check_for_updates(app: tauri::AppHandle) -> Result<UpdateStatus, String> {
    let current = app.package_info().version.to_string();
    if updater::SUPPORTED {
        match updater::check(&app, Duration::from_secs(10)).await {
            Ok(Some(update)) => {
                return Ok(installable_update_status(&current, &update));
            }
            Ok(None) => {
                return update_status(
                    &current,
                    Some(LatestRelease {
                        tag_name: current.clone(),
                        prerelease: false,
                    }),
                );
            }
            Err(tauri_plugin_updater::Error::ReleaseNotFound) => {}
            Err(error) => return Err(format!("Could not check releases: {error}")),
        }
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(format!("ByteUnpack/{current}"))
        .build()
        .map_err(|error| format!("Could not create update request: {error}"))?;
    let response = client
        .get(RELEASE_API)
        .send()
        .await
        .map_err(|error| format!("Could not check releases: {error}"))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return update_status(&current, None);
    }
    let response = response
        .error_for_status()
        .map_err(|error| format!("Could not check releases: {error}"))?;
    if response
        .content_length()
        .is_some_and(|length| length > 1_000_000)
    {
        return Err("Release response is too large".into());
    }
    let body = response
        .bytes()
        .await
        .map_err(|error| format!("Could not read release: {error}"))?;
    if body.len() > 1_000_000 {
        return Err("Release response is too large".into());
    }
    let release: LatestRelease = serde_json::from_slice(&body)
        .map_err(|error| format!("Could not parse release: {error}"))?;
    update_status(&current, Some(release))
}

#[tauri::command]
pub(super) fn open_releases() -> Result<(), String> {
    tauri_plugin_opener::open_url(RELEASES_URL, None::<&str>)
        .map_err(|error| format!("Could not open releases: {error}"))
}

#[tauri::command]
pub(super) fn open_github_repository() -> Result<(), String> {
    tauri_plugin_opener::open_url(REPOSITORY_URL, None::<&str>)
        .map_err(|error| format!("Could not open GitHub: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn update_status_compares_semantic_versions() {
        let empty = update_status("0.1.0", None).unwrap();
        assert!(!empty.update_available);
        assert!(empty.latest.is_none());
        let release = |tag: &str, prerelease| LatestRelease {
            tag_name: tag.into(),
            prerelease,
        };
        assert!(
            update_status("0.1.0", Some(release("v0.2.0", false)))
                .unwrap()
                .update_available
        );
        assert!(
            !update_status("0.2.0", Some(release("v0.1.9", false)))
                .unwrap()
                .update_available
        );
        assert!(
            !update_status("0.1.0", Some(release("v0.2.0-beta.1", true)))
                .unwrap()
                .update_available
        );
        assert!(update_status("0.1.0", Some(release("latest", false))).is_err());
    }
}
