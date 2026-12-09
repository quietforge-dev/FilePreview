use std::{
    fs,
    io::Write,
    net::{IpAddr, SocketAddr},
    path::Path,
    time::Duration,
};

use reqwest::{redirect::Policy, Client, StatusCode, Url};
use sha2::{Digest, Sha256};
use tempfile::NamedTempFile;

use crate::error::AppError;

const MAX_IMAGE_BYTES: usize = 15 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(20);

pub async fn download_to_assets(
    workspace_root: &Path,
    markdown_path: &Path,
    source_url: &str,
) -> Result<String, AppError> {
    let bytes = tokio::time::timeout(DOWNLOAD_TIMEOUT, download(source_url))
        .await
        .map_err(|_| AppError::ImageDownload("下载图片超时".into()))??;
    let extension = detect_image_extension(&bytes)
        .ok_or_else(|| AppError::ImageDownload("服务器返回的内容不是支持的图片格式".into()))?;
    let root = workspace_root.to_path_buf();
    let document = markdown_path.to_path_buf();
    tokio::task::spawn_blocking(move || persist_image(&root, &document, &bytes, extension))
        .await
        .map_err(|_| AppError::FileWriteTaskFailed)?
}

async fn download(source_url: &str) -> Result<Vec<u8>, AppError> {
    let mut current = validate_url(source_url)?;
    // Use the same crypto provider as the desktop updater.
    let _ = rustls::crypto::ring::default_provider().install_default();
    let mut redirects = 0;
    let mut response = loop {
        let host = current
            .host_str()
            .ok_or_else(|| AppError::ImageDownload("图片地址缺少主机名".into()))?;
        let addresses = validate_host(&current).await?;
        let mut builder = Client::builder()
            .redirect(Policy::none())
            .connect_timeout(Duration::from_secs(8))
            .timeout(DOWNLOAD_TIMEOUT)
            .no_proxy();
        if host.trim_matches(['[', ']']).parse::<IpAddr>().is_err() {
            builder = builder.resolve_to_addrs(host, &addresses);
        }
        let client = builder.build().map_err(network_error)?;
        let response = client
            .get(current.clone())
            .header(reqwest::header::ACCEPT, "image/*")
            .send()
            .await
            .map_err(network_error)?;
        if response.status().is_redirection() {
            if redirects >= MAX_REDIRECTS {
                return Err(AppError::ImageDownload("图片重定向次数过多".into()));
            }
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or_else(|| AppError::ImageDownload("图片重定向地址无效".into()))?;
            let next = current.join(location).map_err(network_error)?;
            current = validate_url(next.as_str())?;
            redirects += 1;
            continue;
        }
        break response;
    };

    if response.status() != StatusCode::OK {
        return Err(AppError::ImageDownload(format!(
            "图片服务器返回 HTTP {}",
            response.status()
        )));
    }
    if response
        .content_length()
        .is_some_and(|length| length > MAX_IMAGE_BYTES as u64)
    {
        return Err(AppError::ImageDownload("图片超过 15 MB 限制".into()));
    }

    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        if bytes.len().saturating_add(chunk.len()) > MAX_IMAGE_BYTES {
            return Err(AppError::ImageDownload("图片超过 15 MB 限制".into()));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn network_error(error: impl std::fmt::Display) -> AppError {
    AppError::ImageDownload(error.to_string())
}

fn persist_image(
    workspace_root: &Path,
    markdown_path: &Path,
    bytes: &[u8],
    extension: &str,
) -> Result<String, AppError> {
    let digest = Sha256::digest(bytes);
    let file_name = format!("image-{:x}.{}", digest, extension);
    let document = markdown_path.canonicalize()?;
    if document != markdown_path || !document.starts_with(workspace_root) || !document.is_file() {
        return Err(AppError::OutsideWorkspace);
    }
    let directory = document.parent().ok_or(AppError::OutsideWorkspace)?;
    let assets = directory.join("assets");
    match fs::create_dir(&assets) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(error.into()),
    }
    if assets.canonicalize()? != assets || fs::symlink_metadata(&assets)?.file_type().is_symlink() {
        return Err(AppError::SymbolicLinkNotSupported);
    }
    if !assets.is_dir() {
        return Err(AppError::NotDirectory);
    }

    let destination = assets.join(&file_name);
    let mut temporary = NamedTempFile::new_in(&assets)?;
    temporary.write_all(bytes)?;
    if let Err(error) = temporary.persist_noclobber(&destination) {
        if error.error.kind() != std::io::ErrorKind::AlreadyExists {
            return Err(error.error.into());
        }
        let metadata = fs::symlink_metadata(&destination)?;
        if !metadata.is_file()
            || metadata.len() != bytes.len() as u64
            || fs::read(&destination)? != bytes
        {
            return Err(AppError::ImageDownload(
                "assets 中存在冲突的同名文件".into(),
            ));
        }
    }
    Ok(format!("./assets/{file_name}"))
}

fn validate_url(source: &str) -> Result<Url, AppError> {
    let url = Url::parse(source).map_err(network_error)?;
    if !matches!(url.scheme(), "http" | "https") || url.username() != "" || url.password().is_some()
    {
        return Err(AppError::ImageDownload(
            "只支持无凭据的 HTTP/HTTPS 图片地址".into(),
        ));
    }
    Ok(url)
}

async fn validate_host(url: &Url) -> Result<Vec<SocketAddr>, AppError> {
    let host = url
        .host_str()
        .ok_or_else(|| AppError::ImageDownload("图片地址缺少主机名".into()))?;
    let host_lower = host.to_ascii_lowercase();
    if host_lower == "localhost"
        || host_lower.ends_with(".localhost")
        || host_lower.ends_with(".local")
    {
        return Err(AppError::ImageDownload("不允许访问本机或局域网地址".into()));
    }
    if let Ok(ip) = host.trim_matches(['[', ']']).parse::<IpAddr>() {
        if !is_public_ip(ip) {
            return Err(AppError::ImageDownload("不允许访问本机或局域网地址".into()));
        }
        return Ok(vec![SocketAddr::new(
            ip,
            url.port_or_known_default().unwrap_or(443),
        )]);
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let addresses = tokio::net::lookup_host((host, port))
        .await
        .map_err(network_error)?;
    let addresses: Vec<_> = addresses.collect();
    if addresses.is_empty() {
        return Err(AppError::ImageDownload("无法解析图片服务器地址".into()));
    }
    if addresses.iter().any(|address| !is_public_ip(address.ip())) {
        return Err(AppError::ImageDownload("不允许访问本机或局域网地址".into()));
    }
    Ok(addresses)
}

fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            let [a, b, _, _] = ip.octets();
            !ip.is_private()
                && !ip.is_loopback()
                && !ip.is_link_local()
                && !ip.is_multicast()
                && !ip.is_unspecified()
                && a != 0
                && a < 224
                && !(a == 100 && (64..=127).contains(&b))
                && !(a == 192 && b == 0)
                && !(a == 192 && b == 88)
                && !(a == 198 && (18..=19).contains(&b))
                && !(a == 198 && b == 51)
                && !(a == 203 && b == 0)
        }
        IpAddr::V6(ip) => {
            let [first, second, ..] = ip.segments();
            // Native global unicast only. Reject mapped and translation/tunneling addresses.
            (first & 0xe000) == 0x2000
                && first != 0x2002
                && !(first == 0x2001 && (second < 0x0200 || second == 0x0db8))
        }
    }
}

fn detect_image_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some("jpg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("gif")
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::{detect_image_extension, is_public_ip, persist_image, validate_url};
    use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

    #[test]
    fn only_accepts_http_urls_without_credentials() {
        assert!(validate_url("https://example.com/image.png").is_ok());
        assert!(validate_url("file:///tmp/image.png").is_err());
        assert!(validate_url("https://user:pass@example.com/image.png").is_err());
    }

    #[test]
    fn rejects_non_public_addresses() {
        for ip in [
            IpAddr::V4(Ipv4Addr::LOCALHOST),
            IpAddr::V4(Ipv4Addr::new(10, 0, 0, 1)),
            IpAddr::V4(Ipv4Addr::new(169, 254, 1, 1)),
            IpAddr::V6(Ipv6Addr::LOCALHOST),
            IpAddr::V6("fc00::1".parse().unwrap()),
        ] {
            assert!(!is_public_ip(ip), "unexpectedly accepted {ip}");
        }
        assert!(is_public_ip(IpAddr::V4(Ipv4Addr::new(1, 1, 1, 1))));
    }

    #[test]
    fn detects_supported_image_formats_from_content() {
        assert_eq!(
            detect_image_extension(b"\x89PNG\r\n\x1a\nrest"),
            Some("png")
        );
        assert_eq!(detect_image_extension(b"GIF89a"), Some("gif"));
        assert_eq!(detect_image_extension(b"<svg></svg>"), None);
        assert_eq!(detect_image_extension(b"<html>not an image</html>"), None);
    }

    #[test]
    fn stores_images_in_assets_and_deduplicates_by_content() {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().canonicalize().unwrap();
        let markdown = root.join("article.md");
        std::fs::write(&markdown, "").unwrap();
        let bytes = b"\x89PNG\r\n\x1a\nfixture";

        let first = persist_image(&root, &markdown, bytes, "png").unwrap();
        let second = persist_image(&root, &markdown, bytes, "png").unwrap();

        assert_eq!(first, second);
        assert_eq!(std::fs::read(root.join(&first)).unwrap(), bytes);
    }
}
