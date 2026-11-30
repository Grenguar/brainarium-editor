//! Who may reach which vault over streamable HTTP (ADR-008).
//!
//! The HTTP mode serves every visible child directory of a vaults root at
//! `/mcp/<vault>` (read-write when the caller's grant allows it) and
//! `/mcp/ro/<vault>` (always read-only). A caller proves who it is with an
//! allowlisted `Tailscale-User-Login` header, set by `tailscale serve` for the
//! owner's devices, or with a bearer token for tagged agent hosts, which the
//! proxy never vouches for. Every request is authorized on its own, so a
//! session cannot carry a grant from one path to another.

use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::Arc,
};

use sha2::{Digest, Sha256};

use crate::{DEFAULT_MAX_FILE_BYTES, Vault, VaultError};

/// The identity header `tailscale serve` sets after authenticating a peer.
pub const IDENTITY_HEADER: &str = "tailscale-user-login";

/// What a caller may do: read-only or read-write, on all vaults or a list.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Grant {
    pub write: bool,
    pub vaults: VaultScope,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VaultScope {
    All,
    Only(HashSet<String>),
}

impl VaultScope {
    fn allows(&self, vault: &str) -> bool {
        match self {
            Self::All => true,
            Self::Only(names) => names.contains(vault),
        }
    }
}

/// One agent token, stored only as the SHA-256 of its secret.
#[derive(Debug, Clone)]
pub struct TokenGrant {
    pub name: String,
    digest: [u8; 32],
    pub grant: Grant,
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct TokenConfig {
    name: String,
    sha256: String,
    scope: String,
    vaults: Vec<String>,
}

/// Configuration for `brainarium-mcp --http`, read once from the environment.
#[derive(Debug, Clone)]
pub struct GatewayConfig {
    pub vaults_root: PathBuf,
    pub allowed_logins: HashSet<String>,
    pub tokens: Vec<TokenGrant>,
    /// The public `Host` the proxy forwards, such as `brainarium.tailnet.ts.net`.
    pub public_host: Option<String>,
    pub max_file_bytes: u64,
}

impl GatewayConfig {
    pub fn from_environment() -> Result<Self, VaultError> {
        let vaults_root = std::env::var("BRAINARIUM_VAULTS_ROOT").map_err(|_| {
            VaultError::Configuration(
                "BRAINARIUM_VAULTS_ROOT must name the directory that holds the vaults".into(),
            )
        })?;
        let allowed_logins = std::env::var("BRAINARIUM_ALLOWED_LOGINS")
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|login| !login.is_empty())
            .map(str::to_owned)
            .collect();
        let tokens = parse_tokens(&std::env::var("BRAINARIUM_MCP_TOKENS").unwrap_or_default())?;
        let public_host = std::env::var("BRAINARIUM_PUBLIC_HOST")
            .ok()
            .map(|host| host.trim().to_owned())
            .filter(|host| !host.is_empty());
        let max_file_bytes = std::env::var("BRAINARIUM_MCP_MAX_FILE_BYTES")
            .ok()
            .map(|value| {
                value.parse::<u64>().map_err(|_| {
                    VaultError::Configuration(
                        "BRAINARIUM_MCP_MAX_FILE_BYTES must be a positive integer".into(),
                    )
                })
            })
            .transpose()?
            .unwrap_or(DEFAULT_MAX_FILE_BYTES);
        Self::new(
            vaults_root,
            allowed_logins,
            tokens,
            public_host,
            max_file_bytes,
        )
    }

    pub fn new(
        vaults_root: impl AsRef<Path>,
        allowed_logins: HashSet<String>,
        tokens: Vec<TokenGrant>,
        public_host: Option<String>,
        max_file_bytes: u64,
    ) -> Result<Self, VaultError> {
        let vaults_root = fs::canonicalize(vaults_root.as_ref()).map_err(|error| {
            VaultError::Configuration(format!(
                "could not open the vaults root {}: {error}",
                vaults_root.as_ref().display()
            ))
        })?;
        if !vaults_root.is_dir() {
            return Err(VaultError::Configuration(
                "BRAINARIUM_VAULTS_ROOT must point to a directory".into(),
            ));
        }
        if allowed_logins.is_empty() && tokens.is_empty() {
            return Err(VaultError::Configuration(
                "set BRAINARIUM_ALLOWED_LOGINS or BRAINARIUM_MCP_TOKENS; nobody could connect"
                    .into(),
            ));
        }
        Ok(Self {
            vaults_root,
            allowed_logins,
            tokens,
            public_host,
            max_file_bytes,
        })
    }
}

/// Parses `BRAINARIUM_MCP_TOKENS`: a JSON array of
/// `{"name", "sha256", "scope": "ro"|"rw", "vaults": ["*"] | [names]}`.
pub fn parse_tokens(json: &str) -> Result<Vec<TokenGrant>, VaultError> {
    if json.trim().is_empty() {
        return Ok(Vec::new());
    }
    let invalid = |detail: String| {
        VaultError::Configuration(format!("BRAINARIUM_MCP_TOKENS is invalid: {detail}"))
    };
    let configs: Vec<TokenConfig> =
        serde_json::from_str(json).map_err(|error| invalid(error.to_string()))?;
    configs
        .into_iter()
        .map(|config| {
            let digest = decode_digest(&config.sha256)
                .ok_or_else(|| invalid(format!("{}: sha256 must be 64 hex digits", config.name)))?;
            let write = match config.scope.as_str() {
                "rw" => true,
                "ro" => false,
                other => return Err(invalid(format!("{}: unknown scope {other}", config.name))),
            };
            let vaults = if config.vaults.iter().any(|vault| vault == "*") {
                VaultScope::All
            } else {
                VaultScope::Only(config.vaults.into_iter().collect())
            };
            Ok(TokenGrant {
                name: config.name,
                digest,
                grant: Grant { write, vaults },
            })
        })
        .collect()
}

fn decode_digest(hex: &str) -> Option<[u8; 32]> {
    let hex = hex.trim().as_bytes();
    if hex.len() != 64 {
        return None;
    }
    let mut digest = [0_u8; 32];
    for (index, pair) in hex.chunks(2).enumerate() {
        let text = std::str::from_utf8(pair).ok()?;
        digest[index] = u8::from_str_radix(text, 16).ok()?;
    }
    Some(digest)
}

/// Compares every byte, so timing does not reveal how much of a digest matched.
fn same_digest(left: &[u8; 32], right: &[u8; 32]) -> bool {
    left.iter()
        .zip(right)
        .fold(0_u8, |difference, (a, b)| difference | (a ^ b))
        == 0
}

/// Why a request is refused, mapped to an HTTP status by the caller.
#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    /// 401: no credential, or one that is not recognized.
    Unauthenticated,
    /// 404: not an MCP path, or a vault this caller cannot see.
    NotFound,
}

/// The parsed target of `/mcp/<vault>` or `/mcp/ro/<vault>`.
#[derive(Debug, PartialEq, Eq)]
pub struct Target {
    pub vault: String,
    pub read_only: bool,
}

/// Parses a raw request path. The vault name is one percent-decoded segment,
/// so an encoded `/` can never become a separator.
pub fn parse_target(path: &str) -> Option<Target> {
    let rest = path.strip_prefix("/mcp/")?;
    let (read_only, encoded) = match rest.strip_prefix("ro/") {
        Some(name) => (true, name),
        None => (false, rest),
    };
    let encoded = encoded.strip_suffix('/').unwrap_or(encoded);
    if encoded.is_empty() || encoded.contains('/') {
        return None;
    }
    let vault = percent_decode(encoded)?;
    Some(Target { vault, read_only })
}

fn percent_decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let pair = bytes.get(index + 1..index + 3)?;
            decoded.push(u8::from_str_radix(std::str::from_utf8(pair).ok()?, 16).ok()?);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).ok()
}

/// The same rule as the web server's vault names: one visible component.
pub fn is_valid_vault_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 255
        && name.trim() == name
        && !name.starts_with('.')
        && !name.contains(['/', '\\'])
        && !name.chars().any(|character| character.is_control())
}

/// The caller's grant from the identity header or the bearer token.
pub fn identify(
    config: &GatewayConfig,
    login: Option<&str>,
    authorization: Option<&str>,
) -> Result<Grant, Refusal> {
    if let Some(login) = login
        && config.allowed_logins.contains(login)
    {
        return Ok(Grant {
            write: true,
            vaults: VaultScope::All,
        });
    }
    let token = authorization
        .and_then(|value| value.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .ok_or(Refusal::Unauthenticated)?;
    let digest: [u8; 32] = Sha256::digest(token.as_bytes()).into();
    // Check every token so the work done does not depend on which matched.
    let mut matched = None;
    for candidate in &config.tokens {
        if same_digest(&candidate.digest, &digest) {
            matched = Some(candidate);
        }
    }
    matched
        .map(|candidate| candidate.grant.clone())
        .ok_or(Refusal::Unauthenticated)
}

/// Opens the vault a request may use, with write authority only when both
/// the path and the grant allow it.
pub fn authorize(
    config: &GatewayConfig,
    grant: &Grant,
    target: &Target,
) -> Result<Arc<Vault>, Refusal> {
    if !is_valid_vault_name(&target.vault) || !grant.vaults.allows(&target.vault) {
        return Err(Refusal::NotFound);
    }
    let directory = config.vaults_root.join(&target.vault);
    // `symlink_metadata` does not follow links, so a linked folder is never a vault.
    let is_directory = fs::symlink_metadata(&directory)
        .map(|metadata| metadata.file_type().is_dir())
        .unwrap_or(false);
    if !is_directory {
        return Err(Refusal::NotFound);
    }
    let write = grant.write && !target.read_only;
    Vault::open(&directory, write, config.max_file_bytes)
        .map(Arc::new)
        .map_err(|_| Refusal::NotFound)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static SEQUENCE: AtomicUsize = AtomicUsize::new(0);

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "brainarium-gateway-{}-{}",
                std::process::id(),
                SEQUENCE.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn token_json(secret: &str, scope: &str, vaults: &str) -> String {
        let digest = Sha256::digest(secret.as_bytes())
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        format!(r#"[{{"name":"agent","sha256":"{digest}","scope":"{scope}","vaults":{vaults}}}]"#)
    }

    fn config(root: &Path, tokens: &str) -> GatewayConfig {
        GatewayConfig::new(
            root,
            HashSet::from(["owner@example.com".to_owned()]),
            parse_tokens(tokens).unwrap(),
            None,
            DEFAULT_MAX_FILE_BYTES,
        )
        .unwrap()
    }

    #[test]
    fn parses_vault_paths_without_letting_separators_through() {
        assert_eq!(
            parse_target("/mcp/notes"),
            Some(Target {
                vault: "notes".into(),
                read_only: false
            })
        );
        assert_eq!(
            parse_target("/mcp/ro/My%20Notes/"),
            Some(Target {
                vault: "My Notes".into(),
                read_only: true
            })
        );
        assert_eq!(
            parse_target("/mcp/a%2Fb").map(|target| target.vault),
            Some("a/b".into())
        );
        assert!(!is_valid_vault_name("a/b"));
        for path in ["/mcp/", "/mcp/a/b", "/other/notes", "/mcp/%zz", "/mcp/ro/"] {
            assert_eq!(parse_target(path), None, "{path}");
        }
    }

    #[test]
    fn identifies_logins_and_tokens_only() {
        let root = TempDir::new();
        let config = config(root.path(), &token_json("s3cret", "ro", r#"["notes"]"#));

        let owner = identify(&config, Some("owner@example.com"), None).unwrap();
        assert!(owner.write);
        let agent = identify(&config, None, Some("Bearer s3cret")).unwrap();
        assert!(!agent.write);
        assert_eq!(
            agent.vaults,
            VaultScope::Only(HashSet::from(["notes".into()]))
        );

        for (login, authorization) in [
            (None, None),
            (Some("someone@example.com"), None),
            (None, Some("Bearer wrong")),
            (None, Some("s3cret")),
            (None, Some("Bearer ")),
        ] {
            assert_eq!(
                identify(&config, login, authorization),
                Err(Refusal::Unauthenticated)
            );
        }
    }

    #[test]
    fn authorizes_listed_visible_directories_within_the_grant() {
        let root = TempDir::new();
        fs::create_dir(root.path().join("notes")).unwrap();
        fs::create_dir(root.path().join("work")).unwrap();
        fs::create_dir(root.path().join(".hidden")).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(root.path().join("notes"), root.path().join("linked")).unwrap();
        let config = config(root.path(), &token_json("s3cret", "rw", r#"["notes"]"#));
        let agent = identify(&config, None, Some("Bearer s3cret")).unwrap();
        let owner = identify(&config, Some("owner@example.com"), None).unwrap();
        let target = |vault: &str, read_only| Target {
            vault: vault.into(),
            read_only,
        };

        assert!(
            authorize(&config, &agent, &target("notes", false))
                .unwrap()
                .write_enabled()
        );
        assert!(
            !authorize(&config, &agent, &target("notes", true))
                .unwrap()
                .write_enabled()
        );
        assert!(authorize(&config, &owner, &target("work", false)).is_ok());
        for vault in ["work", ".hidden", "linked", "..", "missing", "a/b"] {
            assert_eq!(
                authorize(&config, &agent, &target(vault, false)).err(),
                Some(Refusal::NotFound),
                "{vault}"
            );
        }
        for vault in [".hidden", "linked", ".."] {
            assert_eq!(
                authorize(&config, &owner, &target(vault, false)).err(),
                Some(Refusal::NotFound),
                "{vault}"
            );
        }
    }

    #[test]
    fn rejects_malformed_token_configuration() {
        for json in [
            "not json",
            r#"[{"name":"a","sha256":"abc","scope":"rw","vaults":["*"]}]"#,
            &token_json("x", "admin", r#"["*"]"#),
            r#"[{"name":"a","sha256":"00","scope":"rw","vaults":[],"extra":1}]"#,
        ] {
            assert!(parse_tokens(json).is_err(), "{json}");
        }
        let root = TempDir::new();
        assert!(
            GatewayConfig::new(
                root.path(),
                HashSet::new(),
                Vec::new(),
                None,
                DEFAULT_MAX_FILE_BYTES
            )
            .is_err()
        );
    }
}
