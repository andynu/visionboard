use std::fs;
use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;
use uuid::Uuid;
use log::{info, warn, error};

#[derive(Debug, Serialize, Deserialize, Clone)]
struct ViewBox {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct Canvas {
    version: String,
    id: String,
    name: String,
    #[serde(rename = "parentId")]
    parent_id: Option<String>,
    created: String,
    modified: String,
    #[serde(rename = "viewBox")]
    view_box: ViewBox,
    elements: serde_json::Value,
}

#[derive(Debug, Serialize, Deserialize)]
struct TreeNode {
    name: String,
    children: Vec<String>,
    parent: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct TreeStructure {
    #[serde(rename = "rootCanvases")]
    root_canvases: Vec<String>,
    canvases: std::collections::HashMap<String, TreeNode>,
}

#[derive(Debug, Serialize, Deserialize)]
struct UploadedFile {
    filename: String,
    #[serde(rename = "originalName")]
    original_name: String,
    size: u64,
    path: String,
}

// Helper function to get storage paths
fn get_storage_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data dir: {}", e))
        .map(|mut path| {
            path.push("storage");
            path
        })
}

fn get_canvases_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let mut path = get_storage_dir(app)?;
    path.push("canvases");
    Ok(path)
}

fn get_images_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let mut path = get_storage_dir(app)?;
    path.push("images");
    Ok(path)
}

fn get_tree_file(app: &AppHandle) -> Result<PathBuf, String> {
    let mut path = get_storage_dir(app)?;
    path.push("tree.json");
    Ok(path)
}

fn ensure_storage_directories(app: &AppHandle) -> Result<(), String> {
    let canvases_dir = get_canvases_dir(app)?;
    let images_dir = get_images_dir(app)?;

    fs::create_dir_all(&canvases_dir)
        .map_err(|e| format!("Failed to create canvases directory: {}", e))?;
    fs::create_dir_all(&images_dir)
        .map_err(|e| format!("Failed to create images directory: {}", e))?;

    Ok(())
}

// Allowed image file extensions (mirrors the Express upload filter).
const ALLOWED_IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "png", "gif", "svg", "webp"];

// Validate a canvas id before using it to build a filesystem path.
// Mirrors the Express SAFE_ID_PATTERN (alphanumeric, hyphen, underscore).
// Rejects path traversal ("..", "/", "\\") and any other separators.
fn validate_canvas_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 64 {
        return Err("Invalid canvas ID".to_string());
    }
    if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("Invalid canvas ID".to_string());
    }
    Ok(())
}

// Validate a bare image filename before joining it to the images dir.
// Rejects path traversal and disallowed characters.
fn validate_image_filename(filename: &str) -> Result<(), String> {
    if filename.is_empty() || filename.len() > 255 {
        return Err("Invalid filename".to_string());
    }
    if filename.contains("..") || filename.contains('/') || filename.contains('\\') {
        return Err("Invalid filename".to_string());
    }
    if !filename
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err("Invalid filename".to_string());
    }
    Ok(())
}

// Resolve and validate the file extension for a saved image. Returns a
// lowercased extension known to be in the allowlist.
fn validate_image_extension(filename: &str) -> Result<String, String> {
    let ext = std::path::Path::new(filename)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase();
    if ALLOWED_IMAGE_EXTS.contains(&ext.as_str()) {
        Ok(ext)
    } else {
        Err(format!("Unsupported image extension: {}", ext))
    }
}

#[tauri::command]
fn get_canvas(app: AppHandle, id: String) -> Result<Canvas, String> {
    validate_canvas_id(&id)?;
    let mut canvas_path = get_canvases_dir(&app)?;
    canvas_path.push(format!("{}.json", id));

    let content = fs::read_to_string(&canvas_path)
        .map_err(|_| "Canvas not found".to_string())?;

    let mut canvas: Canvas = serde_json::from_str(&content)
        .map_err(|e| format!("Failed to parse canvas: {}", e))?;

    // Migration: Add version if missing
    if canvas.version.is_empty() {
        canvas.version = "1.0.0".to_string();
        canvas.modified = chrono::Utc::now().to_rfc3339();

        // Save the migrated canvas
        let content = serde_json::to_string_pretty(&canvas)
            .map_err(|e| format!("Failed to serialize canvas: {}", e))?;
        fs::write(&canvas_path, content)
            .map_err(|e| format!("Failed to save canvas: {}", e))?;
    }

    Ok(canvas)
}

#[tauri::command]
fn create_canvas(app: AppHandle, name: Option<String>, parent_id: Option<String>) -> Result<Canvas, String> {
    ensure_storage_directories(&app)?;

    let canvas = Canvas {
        version: "1.0.0".to_string(),
        id: Uuid::new_v4().to_string(),
        name: name.unwrap_or_else(|| "New Canvas".to_string()),
        parent_id,
        created: chrono::Utc::now().to_rfc3339(),
        modified: chrono::Utc::now().to_rfc3339(),
        view_box: ViewBox {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1080.0,
        },
        elements: serde_json::json!([]),
    };

    let mut canvas_path = get_canvases_dir(&app)?;
    canvas_path.push(format!("{}.json", canvas.id));

    let content = serde_json::to_string_pretty(&canvas)
        .map_err(|e| format!("Failed to serialize canvas: {}", e))?;
    fs::write(&canvas_path, content)
        .map_err(|e| format!("Failed to save canvas: {}", e))?;

    Ok(canvas)
}

#[tauri::command]
fn update_canvas(app: AppHandle, id: String, canvas_data: serde_json::Value) -> Result<Canvas, String> {
    validate_canvas_id(&id)?;
    let mut canvas_path = get_canvases_dir(&app)?;
    canvas_path.push(format!("{}.json", id));

    let mut canvas: Canvas = serde_json::from_value(canvas_data)
        .map_err(|e| format!("Failed to parse canvas data: {}", e))?;

    canvas.modified = chrono::Utc::now().to_rfc3339();
    if canvas.version.is_empty() {
        canvas.version = "1.0.0".to_string();
    }

    let content = serde_json::to_string_pretty(&canvas)
        .map_err(|e| format!("Failed to serialize canvas: {}", e))?;
    fs::write(&canvas_path, content)
        .map_err(|e| format!("Failed to save canvas: {}", e))?;

    Ok(canvas)
}

#[tauri::command]
fn delete_canvas(app: AppHandle, id: String) -> Result<bool, String> {
    validate_canvas_id(&id)?;
    let mut canvas_path = get_canvases_dir(&app)?;
    canvas_path.push(format!("{}.json", id));

    fs::remove_file(&canvas_path)
        .map_err(|_| "Canvas not found".to_string())?;

    Ok(true)
}

#[tauri::command]
fn get_tree(app: AppHandle) -> Result<TreeStructure, String> {
    let tree_file = get_tree_file(&app)?;

    if !tree_file.exists() {
        // Initialize default tree structure
        ensure_storage_directories(&app)?;
        let default_tree = TreeStructure {
            root_canvases: vec!["main".to_string()],
            canvases: {
                let mut map = std::collections::HashMap::new();
                map.insert("main".to_string(), TreeNode {
                    name: "Main Canvas".to_string(),
                    children: vec![],
                    parent: None,
                });
                map
            },
        };

        let content = serde_json::to_string_pretty(&default_tree)
            .map_err(|e| format!("Failed to serialize tree: {}", e))?;
        fs::write(&tree_file, content)
            .map_err(|e| format!("Failed to save tree: {}", e))?;

        return Ok(default_tree);
    }

    let content = fs::read_to_string(&tree_file)
        .map_err(|e| format!("Failed to read tree file: {}", e))?;

    serde_json::from_str(&content)
        .map_err(|e| format!("Failed to parse tree: {}", e))
}

#[tauri::command]
fn update_tree(app: AppHandle, tree_data: TreeStructure) -> Result<TreeStructure, String> {
    let tree_file = get_tree_file(&app)?;

    let content = serde_json::to_string_pretty(&tree_data)
        .map_err(|e| format!("Failed to serialize tree: {}", e))?;
    fs::write(&tree_file, content)
        .map_err(|e| format!("Failed to save tree: {}", e))?;

    Ok(tree_data)
}

#[tauri::command]
fn save_image(app: AppHandle, filename: String, data: Vec<u8>) -> Result<UploadedFile, String> {
    // Generate UUID filename with a validated, allowlisted extension
    let ext = validate_image_extension(&filename)?;
    store_image(&app, filename, &ext, &data)
}

fn store_image(app: &AppHandle, original_name: String, ext: &str, data: &[u8]) -> Result<UploadedFile, String> {
    ensure_storage_directories(app)?;

    let new_filename = format!("{}.{}", Uuid::new_v4(), ext);
    let image_path = get_images_dir(app)?.join(&new_filename);

    fs::write(&image_path, data)
        .map_err(|e| format!("Failed to save image: {}", e))?;

    Ok(UploadedFile {
        filename: new_filename.clone(),
        original_name,
        size: data.len() as u64,
        path: format!("/api/images/{}", new_filename),
    })
}

// WebKitGTK passes no image data to the page's paste event, so the desktop app reads
// the clipboard image here. Async because the plugin's reads must stay off the main thread.
#[tauri::command]
async fn paste_clipboard_image(app: AppHandle) -> Result<Option<UploadedFile>, String> {
    let image = match app.clipboard().read_image() {
        Ok(image) => image,
        Err(e) => {
            info!("No image to paste from the clipboard: {}", e);
            return Ok(None);
        }
    };
    let png = encode_png(image.rgba(), image.width(), image.height())?;
    store_image(&app, "pasted-image.png".to_string(), "png", &png).map(Some)
}

fn encode_png(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header()
            .map_err(|e| format!("Failed to encode pasted image: {}", e))?;
        writer.write_image_data(rgba)
            .map_err(|e| format!("Failed to encode pasted image: {}", e))?;
    }
    Ok(out)
}

#[tauri::command]
fn get_image_path(app: AppHandle, filename: String) -> Result<String, String> {
    validate_image_filename(&filename)?;
    let mut image_path = get_images_dir(&app)?;
    image_path.push(filename);

    if !image_path.exists() {
        return Err("Image not found".to_string());
    }

    image_path.to_str()
        .ok_or_else(|| "Invalid path".to_string())
        .map(|s| s.to_string())
}

fn init_default_canvas(app: &AppHandle) -> Result<(), String> {
    let mut canvas_path = get_canvases_dir(app)?;
    canvas_path.push("main.json");

    if !canvas_path.exists() {
        let default_canvas = Canvas {
            version: "1.0.0".to_string(),
            id: "main".to_string(),
            name: "Main Canvas".to_string(),
            parent_id: None,
            created: chrono::Utc::now().to_rfc3339(),
            modified: chrono::Utc::now().to_rfc3339(),
            view_box: ViewBox {
                x: 0.0,
                y: 0.0,
                width: 1920.0,
                height: 1080.0,
            },
            elements: serde_json::json!([]),
        };

        let content = serde_json::to_string_pretty(&default_canvas)
            .map_err(|e| format!("Failed to serialize canvas: {}", e))?;
        fs::write(&canvas_path, content)
            .map_err(|e| format!("Failed to save canvas: {}", e))?;
    }

    Ok(())
}

// Console logging commands to capture frontend logs
#[tauri::command]
fn log_info(message: String) {
    info!("[JS] {}", message);
}

#[tauri::command]
fn log_warn(message: String) {
    warn!("[JS] {}", message);
}

#[tauri::command]
fn log_error(message: String) {
    error!("[JS] {}", message);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            // Initialize logging plugin (works in both debug and release builds)
            app.handle().plugin(
                tauri_plugin_log::Builder::default()
                    .level(log::LevelFilter::Info)
                    .target(tauri_plugin_log::Target::new(
                        tauri_plugin_log::TargetKind::LogDir { file_name: Some("tauri".to_string()) }
                    ))
                    .build(),
            )?;

            // Print log file path to stdout
            if let Ok(log_dir) = app.path().app_log_dir() {
                let log_file = log_dir.join("tauri.log");
                println!("Tauri logs writing to: {}", log_file.display());
            }

            // Initialize storage directories and default canvas
            ensure_storage_directories(&app.handle())?;
            init_default_canvas(&app.handle())?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_canvas,
            create_canvas,
            update_canvas,
            delete_canvas,
            get_tree,
            update_tree,
            save_image,
            paste_clipboard_image,
            get_image_path,
            log_info,
            log_warn,
            log_error
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canvas_id_accepts_valid() {
        assert!(validate_canvas_id("main").is_ok());
        assert!(validate_canvas_id("550e8400-e29b-41d4-a716-446655440000").is_ok());
        assert!(validate_canvas_id("my_canvas-123").is_ok());
    }

    #[test]
    fn canvas_id_rejects_traversal_and_separators() {
        assert!(validate_canvas_id("../tree").is_err());
        assert!(validate_canvas_id("..").is_err());
        assert!(validate_canvas_id("foo/bar").is_err());
        assert!(validate_canvas_id("foo\\bar").is_err());
        assert!(validate_canvas_id("canvas.json").is_err());
        assert!(validate_canvas_id("").is_err());
        assert!(validate_canvas_id(&"a".repeat(65)).is_err());
    }

    #[test]
    fn image_filename_rejects_traversal() {
        assert!(validate_image_filename("abc.png").is_ok());
        assert!(validate_image_filename("../../etc/passwd").is_err());
        assert!(validate_image_filename("foo/bar.png").is_err());
        assert!(validate_image_filename("a..b").is_err());
        assert!(validate_image_filename("").is_err());
    }

    #[test]
    fn image_extension_allowlist() {
        assert_eq!(validate_image_extension("photo.PNG").unwrap(), "png");
        assert_eq!(validate_image_extension("a.jpeg").unwrap(), "jpeg");
        assert!(validate_image_extension("evil.html").is_err());
        assert!(validate_image_extension("script.js").is_err());
    }

    #[test]
    fn encode_png_round_trips_rgba_pixels() {
        let (width, height) = (3u32, 2u32);
        let rgba: Vec<u8> = (0..width * height * 4).map(|i| (i * 7 % 256) as u8).collect();

        let encoded = encode_png(&rgba, width, height).unwrap();

        let mut reader = png::Decoder::new(encoded.as_slice()).read_info().unwrap();
        let mut decoded = vec![0; reader.output_buffer_size()];
        let info = reader.next_frame(&mut decoded).unwrap();
        assert_eq!((info.width, info.height), (width, height));
        assert_eq!(info.color_type, png::ColorType::Rgba);
        assert_eq!(&decoded[..info.buffer_size()], rgba.as_slice());
    }

    #[test]
    fn encode_png_rejects_a_buffer_that_does_not_match_the_size() {
        assert!(encode_png(&[0u8; 10], 3, 2).is_err());
    }
}
