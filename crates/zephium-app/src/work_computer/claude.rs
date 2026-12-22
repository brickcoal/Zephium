//! This fork's opt-in Claude Code hand-off.
//!
//! It is not confined: Claude Code runs with the person's own access, so it
//! can read and change files outside the granted folder. It is off until the
//! person turns it on in Settings, and each hand-off still asks first. The
//! general command gate stays closed; only this one program is started, with
//! fixed arguments, and the task goes in on standard input.
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use zephium_core::work::runtime::{WorkCommandEvidenceV1, WorkCommandOutputV1};

use crate::work_commands::{CommandResult, Output};

static ENABLED: AtomicBool = AtomicBool::new(false);

pub(crate) fn set_enabled(enabled: bool) {
    ENABLED.store(enabled, Ordering::Release);
}

pub(crate) fn enabled() -> bool {
    ENABLED.load(Ordering::Acquire)
}

/// Turned on, and installed where it can be found.
pub(crate) fn ready() -> bool {
    enabled() && locate().is_some()
}

fn locate() -> Option<PathBuf> {
    let name = if cfg!(windows) {
        "claude.exe"
    } else {
        "claude"
    };
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
    std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).collect::<Vec<_>>())
        .unwrap_or_default()
        .into_iter()
        .chain(home.map(|home| PathBuf::from(home).join(".local/bin")))
        // A relative entry would let the granted folder supply the program.
        .filter(|folder| folder.is_absolute())
        .map(|folder| folder.join(name))
        .find(|path| path.is_file())
}

/// The folder's own settings, hooks and MCP servers are left out: opening a
/// project must not be enough to run its code.
const ARGUMENTS: &[&str] = &[
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--permission-mode",
    "acceptEdits",
    "--no-session-persistence",
    "--setting-sources",
    "user",
    "--strict-mcp-config",
    "--disallowedTools",
    "Bash",
    "WebFetch",
    "WebSearch",
];

/// Ends Claude Code and whatever it started.
async fn stop(child: &mut tokio::process::Child) {
    #[cfg(windows)]
    if let Some(id) = child.id() {
        let system = std::env::var_os("SystemRoot").map(PathBuf::from);
        if let Some(taskkill) = system.map(|root| root.join("System32/taskkill.exe")) {
            let mut command = tokio::process::Command::new(taskkill);
            command
                .args(["/T", "/F", "/PID", &id.to_string()])
                .creation_flags(NO_WINDOW)
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            let _ = command.status().await;
        }
    }
    let _ = child.start_kill();
}

#[cfg(windows)]
const NO_WINDOW: u32 = 0x0800_0000;

/// Runs one hand-off in `cwd`. `shown` is the command line the step records.
pub(crate) async fn run<C, CF, P, PF>(
    cwd: &Path,
    shown: &str,
    task: &str,
    timeout_secs: u32,
    cancelled: C,
    progress: P,
) -> Result<CommandResult, &'static str>
where
    C: Fn() -> CF,
    CF: std::future::Future<Output = bool>,
    P: Fn(WorkCommandOutputV1) -> PF,
    PF: std::future::Future<Output = ()>,
{
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    if !enabled() {
        return Err("Claude Code hand-offs are turned off");
    }
    let program = locate().ok_or("Claude Code was not found")?;
    let started = Instant::now();
    let elapsed = || started.elapsed().as_millis().min(u128::from(u32::MAX)) as u32;
    let mut command = tokio::process::Command::new(program);
    command
        .args(ARGUMENTS)
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(NO_WINDOW);
    let mut child = command
        .spawn()
        .map_err(|_| "Claude Code could not be started")?;
    let mut stdin = child.stdin.take().ok_or("The task could not be sent")?;
    stdin
        .write_all(task.as_bytes())
        .await
        .map_err(|_| "The task could not be sent")?;
    drop(stdin);
    let mut stdout = child.stdout.take().ok_or("The output could not be read")?;
    let mut stderr = child.stderr.take().ok_or("The output could not be read")?;
    let mut output = Output::new();
    let (mut out_open, mut err_open) = (true, true);
    let mut status = None;
    let (mut out, mut err) = ([0u8; 8192], [0u8; 8192]);
    let mut note = None;
    let mut tick = tokio::time::interval(Duration::from_millis(100));
    let mut published = Instant::now();
    progress(output.view()).await;
    while status.is_none() || out_open || err_open {
        tokio::select! {
            read = stdout.read(&mut out), if out_open => match read {
                Ok(n) if n > 0 => output.push(&out[..n]),
                _ => out_open = false,
            },
            read = stderr.read(&mut err), if err_open => match read {
                Ok(n) if n > 0 => output.push(&err[..n]),
                _ => err_open = false,
            },
            result = child.wait(), if status.is_none() => {
                status = Some(result.map_err(|_| "Claude Code could not be waited for")?);
            }
            _ = tick.tick() => {
                let reason = if started.elapsed() >= Duration::from_secs(u64::from(timeout_secs)) {
                    Some(format!("Stopped after {timeout_secs} s"))
                } else if cancelled().await {
                    Some("Stopped".to_owned())
                } else {
                    None
                };
                if let Some(reason) = reason {
                    stop(&mut child).await;
                    note = Some(reason);
                    break;
                }
                if published.elapsed() >= Duration::from_millis(300) {
                    let mut view = output.view();
                    view.elapsed_ms = elapsed();
                    progress(view).await;
                    published = Instant::now();
                }
            }
        }
    }
    let view = output.view();
    let succeeded = note.is_none() && status.is_some_and(|s| s.success());
    let note = note.unwrap_or_else(|| {
        if succeeded {
            "Completed".into()
        } else {
            "The command failed".into()
        }
    });
    Ok(CommandResult {
        evidence: WorkCommandEvidenceV1 {
            cwd: cwd.to_string_lossy().into_owned(),
            command: shown.into(),
            exit: status.and_then(|s| s.code()),
            signal: None,
            elapsed_ms: elapsed(),
            bytes: view.bytes,
            digest: output.digest(),
            text: view.text,
            truncated: view.truncated,
        },
        note,
        succeeded,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn it_is_off_until_turned_on_and_never_loads_the_folders_settings() {
        assert!(!enabled() && !ready());
        let refused = run(
            Path::new("."),
            "claude -p",
            "task",
            1,
            || async { false },
            |_| async {},
        )
        .await;
        assert!(refused.is_err());
        let at = ARGUMENTS.iter().position(|a| *a == "--setting-sources");
        assert_eq!(at.map(|at| ARGUMENTS[at + 1]), Some("user"));
        assert!(ARGUMENTS.contains(&"--strict-mcp-config"));
    }
}
