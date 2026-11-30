use std::{net::SocketAddr, sync::Arc};

use brainarium_mcp::{
    SUPPORTED_EXTENSIONS, Vault, VaultError,
    http_gateway::{self, GatewayConfig, IDENTITY_HEADER, Refusal},
};
use rmcp::{
    ErrorData,
    handler::server::wrapper::Parameters,
    model::Extensions,
    schemars,
    service::ServiceExt,
    tool, tool_router,
    transport::streamable_http_server::{
        StreamableHttpServerConfig, StreamableHttpService, session::never::NeverSessionManager,
    },
};
use serde::{Deserialize, Serialize};

/// Serves one fixed vault over stdio, or, over HTTP, the vault the gateway
/// authorized for each request (ADR-008).
#[derive(Clone)]
struct BrainariumVaultServer {
    fixed: Option<Arc<Vault>>,
}

impl BrainariumVaultServer {
    fn vault(&self, extensions: &Extensions) -> Result<Arc<Vault>, ErrorData> {
        if let Some(vault) = &self.fixed {
            return Ok(Arc::clone(vault));
        }
        extensions
            .get::<http::request::Parts>()
            .and_then(|parts| parts.extensions.get::<Arc<Vault>>())
            .cloned()
            .ok_or_else(|| ErrorData::invalid_request("no vault is authorized here", None))
    }
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ListFilesParams {
    /// Optional direct, non-hidden folder path relative to the configured vault.
    path_prefix: Option<String>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct FilePathParams {
    /// A non-hidden relative path inside the configured vault.
    path: String,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct WriteFileParams {
    /// A non-hidden relative path inside the configured vault.
    path: String,
    /// The complete raw UTF-8 source to atomically save at `path`.
    content: String,
    /// Required SHA-256 version from read_file when replacing an existing file.
    expected_version: Option<String>,
    /// Create every missing, non-hidden parent folder inside the configured vault.
    #[serde(default)]
    create_parents: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct VaultStatus {
    root: String,
    supported_extensions: Vec<&'static str>,
    write_enabled: bool,
    max_file_bytes: u64,
}

#[tool_router(server_handler)]
impl BrainariumVaultServer {
    #[tool(
        description = "Return the configured vault boundary, supported file formats, and whether write_file is enabled."
    )]
    fn vault_status(&self, extensions: Extensions) -> Result<String, ErrorData> {
        let vault = self.vault(&extensions)?;
        encode(&VaultStatus {
            root: vault.root().display().to_string(),
            supported_extensions: SUPPORTED_EXTENSIONS.to_vec(),
            write_enabled: vault.write_enabled(),
            max_file_bytes: vault.max_file_bytes(),
        })
    }

    #[tool(
        description = "List the Markdown, CSV, TXT, JSON, XML, and HTML files inside the configured vault. Hidden files and symlinks are excluded."
    )]
    fn list_files(
        &self,
        Parameters(ListFilesParams { path_prefix }): Parameters<ListFilesParams>,
        extensions: Extensions,
    ) -> Result<String, ErrorData> {
        let files = self
            .vault(&extensions)?
            .list_files(path_prefix.as_deref())
            .map_err(as_mcp_error)?;
        encode(&files)
    }

    #[tool(
        description = "Read one supported text file as exact UTF-8 source. The path must be non-hidden and relative to the configured vault."
    )]
    fn read_file(
        &self,
        Parameters(FilePathParams { path }): Parameters<FilePathParams>,
        extensions: Extensions,
    ) -> Result<String, ErrorData> {
        let file = self
            .vault(&extensions)?
            .read_file(&path)
            .map_err(as_mcp_error)?;
        encode(&file)
    }

    #[tool(
        description = "Atomically create or replace one supported text file with the supplied raw UTF-8 source. This only works when BRAINARIUM_MCP_ALLOW_WRITE=true. Replacing a file requires expectedVersion from read_file. Set createParents=true to create missing non-hidden parent folders; paths never leave the configured vault. Markdown writes rebuild the local graph cache."
    )]
    fn write_file(
        &self,
        Parameters(WriteFileParams {
            path,
            content,
            expected_version,
            create_parents,
        }): Parameters<WriteFileParams>,
        extensions: Extensions,
    ) -> Result<String, ErrorData> {
        let receipt = self
            .vault(&extensions)?
            .write_file(&path, &content, expected_version.as_deref(), create_parents)
            .map_err(as_mcp_error)?;
        encode(&receipt)
    }

    #[tool(
        description = "Create a non-hidden directory path inside the configured vault. This is idempotent and only works when BRAINARIUM_MCP_ALLOW_WRITE=true. Symlinks, hidden paths, traversal, and paths outside the vault are rejected."
    )]
    fn create_directory(
        &self,
        Parameters(FilePathParams { path }): Parameters<FilePathParams>,
        extensions: Extensions,
    ) -> Result<String, ErrorData> {
        let receipt = self
            .vault(&extensions)?
            .create_directory(&path)
            .map_err(as_mcp_error)?;
        encode(&receipt)
    }

    #[tool(
        description = "Return the deterministic Markdown graph derived from the configured vault's source files. This does not read or modify .brainarium/graph-v1.json, and excludes hidden paths and symlinks."
    )]
    fn vault_graph(&self, extensions: Extensions) -> Result<String, ErrorData> {
        let graph = self
            .vault(&extensions)?
            .vault_graph()
            .map_err(as_mcp_error)?;
        encode(&graph)
    }

    #[tool(
        description = "Return resolved incoming and outgoing Markdown/wiki-link connections for one Markdown file. The result is derived directly from the configured vault's source graph and does not read or modify .brainarium/graph-v1.json."
    )]
    fn file_connections(
        &self,
        Parameters(FilePathParams { path }): Parameters<FilePathParams>,
        extensions: Extensions,
    ) -> Result<String, ErrorData> {
        let connections = self
            .vault(&extensions)?
            .file_connections(&path)
            .map_err(as_mcp_error)?;
        encode(&connections)
    }
}

fn encode<T: Serialize>(value: &T) -> Result<String, ErrorData> {
    serde_json::to_string_pretty(value)
        .map_err(|error| ErrorData::internal_error(error.to_string(), None))
}

fn as_mcp_error(error: VaultError) -> ErrorData {
    match error {
        VaultError::NotFound(message) => ErrorData::resource_not_found(message, None),
        VaultError::InvalidPath(_)
        | VaultError::UnsupportedFileType(_)
        | VaultError::NotAFile(_)
        | VaultError::VersionConflict(_)
        | VaultError::FileTooLarge { .. } => ErrorData::invalid_params(error.to_string(), None),
        VaultError::WriteDisabled => ErrorData::invalid_request(error.to_string(), None),
        VaultError::Configuration(_) | VaultError::Io(_) => {
            ErrorData::internal_error(error.to_string(), None)
        }
    }
}

/// The largest JSON-RPC body the HTTP mode accepts; a file write carries the
/// whole document, so this sits above the default 5 MiB file cap.
const MAX_HTTP_BODY_BYTES: usize = 8 * 1024 * 1024;

/// Authorizes every request before rmcp sees it and attaches the vault it may
/// use. Refusals carry no detail beyond the status.
async fn gate(
    axum::extract::State(config): axum::extract::State<Arc<GatewayConfig>>,
    mut request: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    use axum::{http::StatusCode, response::IntoResponse};

    let Some(target) = http_gateway::parse_target(request.uri().path()) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    // Scoped so no borrow of the (non-`Sync`) request lives across the await.
    let vault = {
        let header = |name: &str| {
            request
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
        };
        http_gateway::identify(&config, header(IDENTITY_HEADER), header("authorization"))
            .and_then(|grant| http_gateway::authorize(&config, &grant, &target))
    };
    match vault {
        Ok(vault) => {
            request.extensions_mut().insert(vault);
            next.run(request).await
        }
        Err(Refusal::Unauthenticated) => {
            (StatusCode::UNAUTHORIZED, [("www-authenticate", "Bearer")]).into_response()
        }
        Err(Refusal::NotFound) => StatusCode::NOT_FOUND.into_response(),
    }
}

/// The HTTP application: the gateway in front of a stateless streamable HTTP
/// service, so a restarted task never strands a client's session.
fn http_app(config: GatewayConfig, port: u16) -> axum::Router {
    let mut allowed_hosts = vec![
        "localhost".to_owned(),
        "127.0.0.1".to_owned(),
        format!("localhost:{port}"),
        format!("127.0.0.1:{port}"),
    ];
    allowed_hosts.extend(config.public_host.clone());
    let mut service_config = StreamableHttpServerConfig::default();
    service_config.allowed_hosts = allowed_hosts;
    service_config.json_response = true;
    service_config.legacy_session_mode = false;
    service_config.max_request_body_bytes = MAX_HTTP_BODY_BYTES;
    let service = StreamableHttpService::new(
        || Ok(BrainariumVaultServer { fixed: None }),
        Arc::new(NeverSessionManager::default()),
        service_config,
    );
    axum::Router::new()
        .fallback_service(service)
        .layer(axum::middleware::from_fn_with_state(Arc::new(config), gate))
}

/// `--http <addr>`, which must be a loopback address: the private-network
/// proxy in front is the only way in (ADR-008).
fn http_address(arguments: &[String]) -> Result<Option<SocketAddr>, String> {
    match arguments {
        [] => Ok(None),
        [flag, address] if flag == "--http" => {
            let address: SocketAddr = address.parse().map_err(|_| {
                format!("--http needs an address such as 127.0.0.1:4480, not {address}")
            })?;
            if !address.ip().is_loopback() {
                return Err("--http must bind to a loopback address".into());
            }
            Ok(Some(address))
        }
        _ => Err("usage: brainarium-mcp [--http 127.0.0.1:<port>]".into()),
    }
}

async fn serve_http(address: SocketAddr) {
    let config = match GatewayConfig::from_environment() {
        Ok(config) => config,
        Err(error) => {
            eprintln!("brainarium-mcp configuration error: {error}");
            std::process::exit(2);
        }
    };
    let listener = match tokio::net::TcpListener::bind(address).await {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("brainarium-mcp could not listen on {address}: {error}");
            std::process::exit(1);
        }
    };
    eprintln!(
        "brainarium-mcp: serving {} over HTTP on {address}",
        config.vaults_root.display()
    );
    if let Err(error) = axum::serve(listener, http_app(config, address.port())).await {
        eprintln!("brainarium-mcp stopped: {error}");
        std::process::exit(1);
    }
}

#[tokio::main]
async fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    match http_address(&arguments) {
        Ok(Some(address)) => return serve_http(address).await,
        Ok(None) => {}
        Err(message) => {
            eprintln!("brainarium-mcp: {message}");
            std::process::exit(2);
        }
    }

    let vault = match Vault::from_environment() {
        Ok(vault) => Arc::new(vault),
        Err(error) => {
            eprintln!("brainarium-mcp configuration error: {error}");
            std::process::exit(2);
        }
    };

    let server = BrainariumVaultServer { fixed: Some(vault) };
    let running = match server.serve(rmcp::transport::stdio()).await {
        Ok(running) => running,
        Err(error) => {
            eprintln!("brainarium-mcp could not initialize stdio: {error}");
            std::process::exit(1);
        }
    };

    if let Err(error) = running.waiting().await {
        eprintln!("brainarium-mcp stopped: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::{
        collections::HashSet,
        fs,
        path::PathBuf,
        sync::atomic::{AtomicUsize, Ordering},
    };
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    static SEQUENCE: AtomicUsize = AtomicUsize::new(0);
    const OWNER: &str = "owner@example.com";

    struct Root(PathBuf);

    impl Drop for Root {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn token_entry(secret: &str, scope: &str, vaults: &str) -> String {
        let digest: String = Sha256::digest(secret.as_bytes())
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        format!(r#"{{"name":"{secret}","sha256":"{digest}","scope":"{scope}","vaults":{vaults}}}"#)
    }

    /// Starts the HTTP app over a root with `notes/note.md` and `work/plan.md`.
    async fn start() -> (u16, Root) {
        let root = Root(std::env::temp_dir().join(format!(
            "brainarium-mcp-http-{}-{}",
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed)
        )));
        fs::create_dir_all(root.0.join("notes")).unwrap();
        fs::create_dir_all(root.0.join("work")).unwrap();
        fs::write(root.0.join("notes/note.md"), "# Note\n").unwrap();
        fs::write(root.0.join("work/plan.md"), "# Plan\n").unwrap();
        let tokens = format!(
            "[{},{}]",
            token_entry("reader", "ro", r#"["notes"]"#),
            token_entry("writer", "rw", r#"["*"]"#)
        );
        let config = GatewayConfig::new(
            &root.0,
            HashSet::from([OWNER.to_owned()]),
            http_gateway::parse_tokens(&tokens).unwrap(),
            Some("brainarium.example.ts.net".into()),
            brainarium_mcp::DEFAULT_MAX_FILE_BYTES,
        )
        .unwrap();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            axum::serve(listener, http_app(config, port)).await.unwrap();
        });
        (port, root)
    }

    /// One JSON-RPC POST over a fresh connection; returns status and body.
    async fn post(port: u16, path: &str, credential: &str, body: &str) -> (u16, String) {
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        let request = format!(
            "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n{credential}Content-Type: application/json\r\nAccept: application/json, text/event-stream\r\nMCP-Protocol-Version: 2025-06-18\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut raw = Vec::new();
        stream.read_to_end(&mut raw).await.unwrap();
        let raw = String::from_utf8_lossy(&raw).into_owned();
        let (head, payload) = raw.split_once("\r\n\r\n").unwrap_or((&raw, ""));
        let status = head
            .split_whitespace()
            .nth(1)
            .and_then(|code| code.parse().ok())
            .unwrap_or(0);
        let chunked = head
            .to_ascii_lowercase()
            .contains("transfer-encoding: chunked");
        (
            status,
            if chunked {
                dechunk(payload)
            } else {
                payload.to_owned()
            },
        )
    }

    fn dechunk(mut payload: &str) -> String {
        let mut body = String::new();
        while let Some((size, rest)) = payload.split_once("\r\n") {
            let size = usize::from_str_radix(size.trim(), 16).unwrap_or(0);
            if size == 0 {
                break;
            }
            body.push_str(&rest[..size]);
            payload = &rest[size + 2..];
        }
        body
    }

    fn tool_call(name: &str, arguments: &str) -> String {
        format!(
            r#"{{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{{"name":"{name}","arguments":{arguments}}}}}"#
        )
    }

    const INITIALIZE: &str = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"test","version":"0"}}}"#;
    const BEARER_READER: &str = "Authorization: Bearer reader\r\n";
    const BEARER_WRITER: &str = "Authorization: Bearer writer\r\n";

    fn login() -> String {
        format!("{IDENTITY_HEADER}: {OWNER}\r\n")
    }

    #[tokio::test]
    async fn serves_tools_to_an_authorized_caller() {
        let (port, _root) = start().await;

        let (status, body) = post(port, "/mcp/notes", BEARER_READER, INITIALIZE).await;
        assert_eq!(status, 200, "{body}");
        assert!(body.contains("serverInfo"), "{body}");

        let (status, body) = post(
            port,
            "/mcp/notes",
            BEARER_READER,
            &tool_call("list_files", "{}"),
        )
        .await;
        assert_eq!(status, 200, "{body}");
        assert!(body.contains("note.md"), "{body}");
        assert!(!body.contains("plan.md"), "{body}");

        let (status, body) =
            post(port, "/mcp/work", &login(), &tool_call("list_files", "{}")).await;
        assert_eq!(status, 200, "{body}");
        assert!(body.contains("plan.md"), "{body}");
    }

    #[tokio::test]
    async fn writes_only_with_a_read_write_grant_on_a_read_write_path() {
        let (port, root) = start().await;
        let write = tool_call("write_file", r##"{"path":"new.md","content":"# New\n"}"##);

        let (_, denied) = post(port, "/mcp/notes", BEARER_READER, &write).await;
        let (_, read_only_path) = post(port, "/mcp/ro/notes", BEARER_WRITER, &write).await;
        assert!(
            !root.0.join("notes/new.md").exists(),
            "{denied} {read_only_path}"
        );
        assert!(
            denied.contains("error") || denied.contains("isError"),
            "{denied}"
        );

        let (status, written) = post(port, "/mcp/notes", BEARER_WRITER, &write).await;
        assert_eq!(status, 200, "{written}");
        assert_eq!(
            fs::read_to_string(root.0.join("notes/new.md")).unwrap(),
            "# New\n"
        );
    }

    #[tokio::test]
    async fn refuses_unknown_callers_and_vaults_outside_the_grant() {
        let (port, _root) = start().await;
        let list = tool_call("list_files", "{}");

        for credential in [
            "",
            "Authorization: Bearer wrong\r\n",
            "tailscale-user-login: stranger@example.com\r\n",
        ] {
            assert_eq!(
                post(port, "/mcp/notes", credential, &list).await.0,
                401,
                "{credential}"
            );
        }
        for path in [
            "/mcp/work",
            "/mcp/missing",
            "/mcp/..",
            "/mcp/.hidden",
            "/other",
        ] {
            assert_eq!(
                post(port, path, BEARER_READER, &list).await.0,
                404,
                "{path}"
            );
        }
    }

    #[test]
    fn binds_only_to_loopback() {
        let arguments = |values: &[&str]| {
            values
                .iter()
                .map(|value| value.to_string())
                .collect::<Vec<_>>()
        };
        assert_eq!(http_address(&[]), Ok(None));
        assert!(
            http_address(&arguments(&["--http", "127.0.0.1:4480"]))
                .unwrap()
                .is_some()
        );
        assert!(http_address(&arguments(&["--http", "0.0.0.0:4480"])).is_err());
        assert!(http_address(&arguments(&["--http", "10.0.0.5:4480"])).is_err());
        assert!(http_address(&arguments(&["--serve"])).is_err());
    }
}
