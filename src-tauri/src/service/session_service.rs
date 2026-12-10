use sqlx::SqlitePool;

use crate::{dao::session_dao, error::AppError, model::SessionTab};

const MAX_SESSION_TABS: usize = 20;
const MAX_WORKSPACE_SESSION_TABS: usize = 6;

pub async fn list_tabs(pool: &SqlitePool) -> Result<Vec<SessionTab>, AppError> {
    Ok(session_dao::list_tabs(pool).await?)
}

pub async fn save_tabs(pool: &SqlitePool, mut tabs: Vec<SessionTab>) -> Result<(), AppError> {
    tabs.truncate(MAX_SESSION_TABS);
    for (position, tab) in tabs.iter_mut().enumerate() {
        tab.position = position as i64;
    }
    session_dao::replace_tabs(pool, &tabs).await?;
    Ok(())
}

pub async fn get_workspace_session(
    pool: &SqlitePool,
    workspace_path: &str,
) -> Result<Option<Vec<SessionTab>>, AppError> {
    let Some((_, tabs_json)) = session_dao::get_workspace_session(pool, workspace_path).await?
    else {
        return Ok(None);
    };
    let mut tabs: Vec<SessionTab> = serde_json::from_str(&tabs_json)
        .map_err(|error| AppError::InvalidWorkspaceSession(error.to_string()))?;
    tabs.retain(|tab| tab.workspace_path == workspace_path);
    trim_workspace_tabs(&mut tabs);
    Ok(Some(tabs))
}

pub async fn save_workspace_session(
    pool: &SqlitePool,
    workspace_path: &str,
    workspace_name: &str,
    mut tabs: Vec<SessionTab>,
) -> Result<(), AppError> {
    tabs.retain(|tab| tab.workspace_path == workspace_path);
    trim_workspace_tabs(&mut tabs);
    let active_id = tabs
        .iter()
        .rev()
        .find(|tab| tab.active)
        .or_else(|| tabs.last())
        .map(|tab| tab.id.clone());
    for (position, tab) in tabs.iter_mut().enumerate() {
        tab.position = position as i64;
        tab.active = active_id.as_deref() == Some(tab.id.as_str());
    }
    let tabs_json = serde_json::to_string(&tabs)
        .map_err(|error| AppError::InvalidWorkspaceSession(error.to_string()))?;
    session_dao::save_workspace_session(pool, workspace_path, workspace_name, &tabs_json).await?;
    Ok(())
}

fn trim_workspace_tabs(tabs: &mut Vec<SessionTab>) {
    if tabs.len() > MAX_WORKSPACE_SESSION_TABS {
        tabs.drain(0..tabs.len() - MAX_WORKSPACE_SESSION_TABS);
    }
}

#[cfg(test)]
mod tests {
    use std::{
        process,
        time::{SystemTime, UNIX_EPOCH},
    };

    use crate::{database, model::SessionTab};

    use super::{get_workspace_session, save_workspace_session};

    fn tab(id: &str, workspace_path: &str, position: i64, active: bool) -> SessionTab {
        SessionTab {
            id: id.to_string(),
            kind: "file".to_string(),
            workspace_path: workspace_path.to_string(),
            workspace_name: workspace_path.to_string(),
            file_path: Some(format!("{workspace_path}/{id}.md")),
            file_name: Some(format!("{id}.md")),
            file_extension: Some("md".to_string()),
            current_directory: Some(workspace_path.to_string()),
            position,
            active,
        }
    }

    #[tokio::test]
    async fn saves_and_loads_separate_workspace_sessions_with_six_tab_limit() {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("系统时间不能早于 Unix 纪元")
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "filepreview-{}/workspace-session-{suffix}.db",
            process::id()
        ));
        let pool = database::connect(&path).await.expect("数据库迁移应成功");

        let project_a = (0..7)
            .map(|position| {
                tab(
                    &format!("a-{position}"),
                    "/project-a",
                    position,
                    position == 6,
                )
            })
            .collect();
        let project_b = vec![tab("b-1", "/project-b", 0, true)];
        save_workspace_session(&pool, "/project-a", "project-a", project_a)
            .await
            .expect("项目 A 会话应保存");
        save_workspace_session(&pool, "/project-b", "project-b", project_b)
            .await
            .expect("项目 B 会话应保存");

        let restored_a = get_workspace_session(&pool, "/project-a")
            .await
            .expect("项目 A 会话应读取")
            .expect("项目 A 会话应存在");
        let restored_b = get_workspace_session(&pool, "/project-b")
            .await
            .expect("项目 B 会话应读取")
            .expect("项目 B 会话应存在");

        assert_eq!(restored_a.len(), 6);
        assert_eq!(restored_a[5].id, "a-6");
        assert!(restored_a[5].active);
        assert_eq!(restored_b.len(), 1);
        assert_eq!(restored_b[0].id, "b-1");
        assert!(get_workspace_session(&pool, "/project-c")
            .await
            .expect("不存在的项目会话查询应成功")
            .is_none());

        pool.close().await;
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("db-shm"));
        let _ = std::fs::remove_file(path.with_extension("db-wal"));
    }
}
