//! Credential vault backed by the OS secret store (Windows Credential Manager via `keyring`).
//!
//! Secrets live under the `opencode-infinite-plugin` service; JSON config files keep only
//! metadata. Account names are stable identifiers, never secret material.

#![forbid(unsafe_code)]

use std::sync::Mutex;

const DEFAULT_SERVICE: &str = "opencode-infinite-plugin";

/// On Linux `keyring`'s secret-service backend reaches D-Bus through `zbus` with the `tokio`
/// feature: its blocking bridge starts a Tokio runtime. The sidecar calls the vault from Tokio
/// tasks (startup, `/providers`), and starting a runtime inside a runtime panics. Every vault
/// operation therefore runs on a short-lived OS thread, one at a time so concurrent prompts
/// cannot race on the keyring.
static VAULT_ACCESS: Mutex<()> = Mutex::new(());

fn detached<T: Send + 'static>(
    action: &'static str,
    run: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let handle = std::thread::Builder::new()
        .name("infinite-vault".into())
        .spawn(move || {
            let _serial = VAULT_ACCESS.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            run()
        })
        .map_err(|e| format!("credential vault unavailable while trying to {action}: {e}"))?;
    match handle.join() {
        Ok(result) => result,
        Err(panic) => {
            let detail = panic
                .downcast_ref::<&str>()
                .map(|s| (*s).to_string())
                .or_else(|| panic.downcast_ref::<String>().cloned())
                .unwrap_or_else(|| "unknown error".to_string());
            Err(format!("credential vault {action} failed: {detail}"))
        }
    }
}

pub const ACCOUNT_PROVIDER_DEEPAI_KEY: &str = "providers.deepai.apiKey";
pub const ACCOUNT_PROVIDER_OMNIROUTE_KEY: &str = "providers.omniroute.apiKey";

/// Service name; `OPENCODE_INFINITE_VAULT_SERVICE` lets smoke runs use an isolated credential set.
pub fn service_name() -> String {
    std::env::var("OPENCODE_INFINITE_VAULT_SERVICE")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_SERVICE.to_string())
}

fn entry(account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(&service_name(), account)
        .map_err(|e| format!("credential vault unavailable for {account}: {e}"))
}

/// Stores a secret. Never logs or embeds the value in errors.
pub fn set(account: &str, value: &str) -> Result<(), String> {
    let account = account.to_string();
    let value = value.to_string();
    detached("write", move || {
        entry(&account)?
            .set_password(&value)
            .map_err(|e| format!("credential vault write failed for {account}: {e}"))
    })
}

/// Reads a secret; a missing entry is `Ok(None)`, never an error.
pub fn get(account: &str) -> Result<Option<String>, String> {
    let account = account.to_string();
    detached("read", move || match entry(&account)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("credential vault read failed for {account}: {e}")),
    })
}

/// Removes a secret; already absent is `Ok(())`.
pub fn delete(account: &str) -> Result<(), String> {
    let account = account.to_string();
    detached("delete", move || {
        match entry(&account)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("credential vault delete failed for {account}: {e}")),
        }
    })
}

/// True when a non-empty secret exists in the vault for the account.
pub fn has(account: &str) -> bool {
    matches!(get(account), Ok(Some(v)) if !v.trim().is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_names_are_distinct() {
        let accounts = [
            ACCOUNT_PROVIDER_DEEPAI_KEY,
            ACCOUNT_PROVIDER_OMNIROUTE_KEY,
        ];
        for (i, a) in accounts.iter().enumerate() {
            for b in accounts.iter().skip(i + 1) {
                assert_ne!(a, b);
            }
        }
    }

    #[test]
    fn roundtrip_against_isolated_service() {
        if std::env::var("OPENCODE_INFINITE_VAULT_TEST").as_deref() != Ok("1") {
            return;
        }
        let account = format!("test.roundtrip.{}", std::process::id());
        assert_eq!(get(&account).unwrap(), None);
        set(&account, "secret-value").unwrap();
        assert_eq!(get(&account).unwrap().as_deref(), Some("secret-value"));
        assert!(has(&account));
        delete(&account).unwrap();
        assert_eq!(get(&account).unwrap(), None);
        delete(&account).unwrap();
    }

    #[test]
    fn works_from_inside_a_tokio_runtime() {
        if std::env::var("OPENCODE_INFINITE_VAULT_TEST").as_deref() != Ok("1") {
            return;
        }
        let account = format!("test.tokio.{}", std::process::id());
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .unwrap();
        runtime.block_on(async {
            let task = tokio::spawn(async move {
                assert_eq!(get(&account).unwrap(), None);
                set(&account, "secret-value").unwrap();
                assert_eq!(get(&account).unwrap().as_deref(), Some("secret-value"));
                assert!(has(&account));
                delete(&account).unwrap();
                assert_eq!(get(&account).unwrap(), None);
            });
            assert!(
                task.await.is_ok(),
                "vault calls must not panic inside a Tokio task"
            );
        });
    }
}
