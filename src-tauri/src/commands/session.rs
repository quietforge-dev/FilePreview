use tauri::State;

use crate::{app_state::AppState, model::SessionTab};

#[tauri::command]
pub async fn list_session_tabs(state: State<'_, AppState>) -> Result<Vec<SessionTab>, String> {
    crate::service::session_service::list_tabs(&state.pool)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn save_session_tabs(
    tabs: Vec<SessionTab>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    crate::service::session_service::save_tabs(&state.pool, tabs)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn get_workspace_session(
    workspace_path: String,
    state: State<'_, AppState>,
) -> Result<Option<Vec<SessionTab>>, String> {
    crate::service::session_service::get_workspace_session(&state.pool, &workspace_path)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn save_workspace_session(
    workspace_path: String,
    workspace_name: String,
    tabs: Vec<SessionTab>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    crate::service::session_service::save_workspace_session(
        &state.pool,
        &workspace_path,
        &workspace_name,
        tabs,
    )
    .await
    .map_err(Into::into)
}
