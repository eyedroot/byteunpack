use base64::{engine::general_purpose::STANDARD, Engine};

#[cfg(target_os = "macos")]
#[tauri::command]
pub(super) fn installed_font_families() -> Result<Vec<String>, String> {
    use core_foundation::{array::CFArray, base::TCFType, string::CFString};

    #[link(name = "CoreText", kind = "framework")]
    extern "C" {
        fn CTFontManagerCopyAvailableFontFamilyNames() -> core_foundation::array::CFArrayRef;
    }

    let families = unsafe { CTFontManagerCopyAvailableFontFamilyNames() };
    if families.is_null() {
        return Err("Could not load installed font families".into());
    }
    let families: CFArray<CFString> = unsafe { CFArray::wrap_under_create_rule(families) };
    let mut names: Vec<String> = families.iter().map(|family| family.to_string()).collect();
    names.sort_unstable_by_key(|name| name.to_lowercase());
    names.dedup();
    Ok(names)
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub(super) async fn installed_font_data(family: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use core_foundation::{
            base::{CFType, CFTypeRef, TCFType},
            string::{CFString, CFStringRef},
            url::{CFURLRef, CFURL},
        };
        use std::ffi::c_void;

        #[link(name = "CoreText", kind = "framework")]
        extern "C" {
            static kCTFontURLAttribute: CFStringRef;
            fn CTFontCreateWithName(
                name: CFStringRef,
                size: f64,
                matrix: *const c_void,
            ) -> CFTypeRef;
            fn CTFontCopyFamilyName(font: CFTypeRef) -> CFStringRef;
            fn CTFontCopyAttribute(font: CFTypeRef, attribute: CFStringRef) -> CFTypeRef;
        }

        let name = CFString::new(&family);
        let font = unsafe {
            let reference =
                CTFontCreateWithName(name.as_concrete_TypeRef(), 13.0, std::ptr::null());
            if reference.is_null() {
                return Ok(None);
            }
            CFType::wrap_under_create_rule(reference)
        };
        let matched_name = unsafe {
            let reference = CTFontCopyFamilyName(font.as_CFTypeRef());
            if reference.is_null() {
                return Ok(None);
            }
            CFString::wrap_under_create_rule(reference).to_string()
        };
        if !matched_name.eq_ignore_ascii_case(&family) {
            return Ok(None);
        }
        let path = unsafe {
            let reference = CTFontCopyAttribute(font.as_CFTypeRef(), kCTFontURLAttribute);
            if reference.is_null() {
                return Ok(None);
            }
            CFURL::wrap_under_create_rule(reference as CFURLRef).to_path()
        };
        let Some(path) = path else { return Ok(None) };
        use std::io::Read;
        const MAX_FONT_BYTES: u64 = 16 * 1024 * 1024;
        let file =
            std::fs::File::open(path).map_err(|error| format!("Could not open font: {error}"))?;
        if file
            .metadata()
            .map_err(|error| format!("Could not inspect font: {error}"))?
            .len()
            > MAX_FONT_BYTES
        {
            return Ok(None);
        }
        let mut bytes = Vec::new();
        file.take(MAX_FONT_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|error| format!("Could not read font: {error}"))?;
        if bytes.len() as u64 > MAX_FONT_BYTES {
            return Ok(None);
        }
        Ok(Some(STANDARD.encode(bytes)))
    })
    .await
    .map_err(|error| format!("Could not load font: {error}"))?
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub(super) async fn installed_font_data(family: String) -> Result<Option<String>, String> {
    let _ = family;
    Ok(None)
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub(super) fn installed_font_families() -> Result<Vec<String>, String> {
    Ok(Vec::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn font_families_include_installed_monospace_fonts() {
        let names = installed_font_families().unwrap();
        assert!(names.iter().any(|name| name == "Menlo"));
        assert!(names.len() > 4);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn installed_font_data_resolves_known_families_and_rejects_paths() {
        let font = tauri::async_runtime::block_on(installed_font_data("Menlo".into()))
            .unwrap()
            .unwrap();
        assert!(STANDARD.decode(font).unwrap().len() > 1000);
        if std::fs::metadata("/System/Library/Fonts/Apple Color Emoji.ttc")
            .is_ok_and(|metadata| metadata.len() > 16 * 1024 * 1024)
        {
            assert!(tauri::async_runtime::block_on(installed_font_data(
                "Apple Color Emoji".into()
            ))
            .unwrap()
            .is_none());
        }
        assert!(
            tauri::async_runtime::block_on(installed_font_data("/etc/passwd".into()))
                .unwrap()
                .is_none()
        );
        if installed_font_families()
            .unwrap()
            .iter()
            .any(|name| name == "Geist Mono")
        {
            let custom_font =
                tauri::async_runtime::block_on(installed_font_data("Geist Mono".into()))
                    .unwrap()
                    .unwrap();
            assert!(STANDARD.decode(custom_font).unwrap().len() > 1000);
        }
    }
}
