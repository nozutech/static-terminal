use serde::Deserialize;

const MAX_FDS: usize = 512;
const MAX_CHILDREN: usize = 16;
const MAX_ID_LEN: usize = 128;
const UUID_LEN: usize = 36;
const ID_FLAGS: &[&str] = &["--resume", "-r", "--session-id", "--session", "-s"];

/// Best-effort id of the AI CLI session `pid` is running. Live sources come
/// before argv so a session switched inside the CLI wins over the launch flags.
pub(super) fn lookup(pid: u32, argv: &[String]) -> Option<String> {
    claude_session(pid)
        .or_else(|| from_open_files(pid))
        .or_else(|| from_argv(argv))
}

fn from_argv(argv: &[String]) -> Option<String> {
    argv.iter().enumerate().find_map(|(i, arg)| {
        let value = match arg.split_once('=') {
            Some((flag, value)) if ID_FLAGS.contains(&flag) => value,
            Some(_) => return None,
            None if arg == "resume" || ID_FLAGS.contains(&arg.as_str()) => {
                argv.get(i + 1)?.as_str()
            }
            None => return None,
        };
        is_id(value).then(|| value.to_owned())
    })
}

fn claude_session(pid: u32) -> Option<String> {
    let home = std::env::var_os("HOME")?;
    let path = std::path::Path::new(&home)
        .join(".claude/sessions")
        .join(format!("{pid}.json"));
    parse_claude_session(&std::fs::read_to_string(path).ok()?, pid)
}

fn parse_claude_session(text: &str, pid: u32) -> Option<String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ClaudeSession {
        pid: u32,
        session_id: String,
    }
    let session: ClaudeSession = serde_json::from_str(text).ok()?;
    (session.pid == pid && is_id(&session.session_id)).then_some(session.session_id)
}

fn from_open_files(pid: u32) -> Option<String> {
    id_in_open_files(pid)
        .or_else(|| os::child_pids(pid).into_iter().find_map(id_in_open_files))
}

fn id_in_open_files(pid: u32) -> Option<String> {
    os::open_paths(pid).iter().find_map(|path| from_path(path))
}

/// `<uuid>.jsonl` (Claude, Qwen, Grok), `rollout-<time>-<uuid>.jsonl` (Codex),
/// or a `ses_…` path segment (OpenCode).
fn from_path(path: &str) -> Option<String> {
    let name = path.rsplit('/').next()?;
    if let Some(stem) = name.strip_suffix(".jsonl") {
        let uuid = match stem.strip_prefix("rollout-") {
            Some(rest) => rest.get(rest.len().checked_sub(UUID_LEN)?..)?,
            None => stem,
        };
        return is_uuid(uuid).then(|| uuid.to_owned());
    }
    path.split('/').find_map(opencode_id)
}

fn opencode_id(segment: &str) -> Option<String> {
    let rest = segment.strip_prefix("ses_")?;
    let len = rest.bytes().take_while(u8::is_ascii_alphanumeric).count();
    (len > 0).then(|| format!("ses_{}", &rest[..len]))
}

fn is_uuid(value: &str) -> bool {
    value.len() == UUID_LEN
        && value.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => b.is_ascii_hexdigit(),
        })
}

fn is_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= MAX_ID_LEN
        && !value.starts_with('-')
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b':'))
}

#[cfg(target_os = "macos")]
mod os {
    use std::mem::{MaybeUninit, size_of};

    use super::{MAX_CHILDREN, MAX_FDS};
    use crate::process::foreground::vnode_path;

    const PROC_PIDFDVNODEPATHINFO: libc::c_int = 2;

    /// `struct proc_fileinfo` from `<sys/proc_info.h>`. libc does not bind it.
    #[allow(dead_code)]
    #[repr(C)]
    struct ProcFileInfo {
        fi_openflags: u32,
        fi_status: u32,
        fi_offset: libc::off_t,
        fi_type: i32,
        fi_guardflags: u32,
    }

    /// `struct vnode_fdinfowithpath` from `<sys/proc_info.h>`. libc does not bind it.
    #[allow(dead_code)]
    #[repr(C)]
    struct VnodeFdInfoWithPath {
        pfi: ProcFileInfo,
        pvip: libc::vnode_info_path,
    }

    pub(super) fn open_paths(pid: u32) -> Vec<String> {
        let Ok(pid) = i32::try_from(pid) else {
            return Vec::new();
        };
        let mut fds = vec![
            libc::proc_fdinfo {
                proc_fd: 0,
                proc_fdtype: 0,
            };
            MAX_FDS
        ];
        let bytes = unsafe {
            libc::proc_pidinfo(
                pid,
                libc::PROC_PIDLISTFDS,
                0,
                fds.as_mut_ptr().cast(),
                (fds.len() * size_of::<libc::proc_fdinfo>()) as libc::c_int,
            )
        };
        if bytes <= 0 {
            return Vec::new();
        }
        fds.truncate(bytes as usize / size_of::<libc::proc_fdinfo>());
        fds.iter()
            .filter(|fd| fd.proc_fdtype == libc::PROX_FDTYPE_VNODE as u32)
            .filter_map(|fd| fd_path(pid, fd.proc_fd))
            .collect()
    }

    fn fd_path(pid: i32, fd: i32) -> Option<String> {
        let mut info = MaybeUninit::<VnodeFdInfoWithPath>::zeroed();
        let size = size_of::<VnodeFdInfoWithPath>() as libc::c_int;
        let n = unsafe {
            libc::proc_pidfdinfo(
                pid,
                fd,
                PROC_PIDFDVNODEPATHINFO,
                info.as_mut_ptr().cast(),
                size,
            )
        };
        if n != size {
            return None;
        }
        let info = unsafe { info.assume_init() };
        vnode_path(&info.pvip)
    }

    pub(super) fn child_pids(pid: u32) -> Vec<u32> {
        let Ok(pid) = i32::try_from(pid) else {
            return Vec::new();
        };
        let mut pids = [0 as libc::pid_t; MAX_CHILDREN];
        let count = unsafe {
            libc::proc_listchildpids(
                pid,
                pids.as_mut_ptr().cast(),
                std::mem::size_of_val(&pids) as libc::c_int,
            )
        };
        if count <= 0 {
            return Vec::new();
        }
        pids[..(count as usize).min(MAX_CHILDREN)]
            .iter()
            .filter_map(|&child| u32::try_from(child).ok())
            .filter(|&child| child > 0)
            .collect()
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
mod os {
    use super::{MAX_CHILDREN, MAX_FDS};

    pub(super) fn open_paths(pid: u32) -> Vec<String> {
        let Ok(dir) = std::fs::read_dir(format!("/proc/{pid}/fd")) else {
            return Vec::new();
        };
        dir.flatten()
            .take(MAX_FDS)
            .filter_map(|entry| std::fs::read_link(entry.path()).ok())
            .filter_map(|path| path.to_str().map(str::to_owned))
            .collect()
    }

    pub(super) fn child_pids(pid: u32) -> Vec<u32> {
        std::fs::read_to_string(format!("/proc/{pid}/task/{pid}/children"))
            .map(|text| {
                text.split_whitespace()
                    .filter_map(|value| value.parse().ok())
                    .take(MAX_CHILDREN)
                    .collect()
            })
            .unwrap_or_default()
    }
}

#[cfg(not(unix))]
mod os {
    pub(super) fn open_paths(_pid: u32) -> Vec<String> {
        Vec::new()
    }

    pub(super) fn child_pids(_pid: u32) -> Vec<u32> {
        Vec::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| value.to_string()).collect()
    }

    #[test]
    fn argv_flags_carry_the_session_id() {
        let cases: &[(&[&str], Option<&str>)] = &[
            (&["claude", "--resume", "abc-123"], Some("abc-123")),
            (&["claude", "-r", "abc-123"], Some("abc-123")),
            (
                &["node", "/usr/local/bin/codex", "resume", "01a28445-a8e8-72e1-bd56-873d16bd4cb5"],
                Some("01a28445-a8e8-72e1-bd56-873d16bd4cb5"),
            ),
            (&["cursor-agent", "--resume=chat_42"], Some("chat_42")),
            (&["opencode", "-s", "ses_7b8c9d0e"], Some("ses_7b8c9d0e")),
            (&["opencode", "--session", "ses_7b8c9d0e"], Some("ses_7b8c9d0e")),
            (
                &["goose", "session", "--resume", "--session-id", "20261224_1"],
                Some("20261224_1"),
            ),
            (&["codex", "resume", "--last"], None),
            (&["claude", "--resume"], None),
            (&["claude", "-r", "fix the login bug"], None),
            (&["claude", "--model=opus"], None),
            (&["zsh"], None),
        ];
        for (argv, expected) in cases {
            assert_eq!(
                from_argv(&args(argv)).as_deref(),
                *expected,
                "argv {argv:?}"
            );
        }
    }

    #[test]
    fn claude_session_file_needs_a_matching_pid() {
        let text = r#"{"pid":70836,"sessionId":"362c4d5c-0a6d-4dc0-bcbc-a596d1164988","cwd":"/Users/me","startedAt":1798108064648,"procStart":"Thu Dec 24 10:27:43 2026","kind":"interactive"}"#;
        assert_eq!(
            parse_claude_session(text, 70836).as_deref(),
            Some("362c4d5c-0a6d-4dc0-bcbc-a596d1164988")
        );
        assert_eq!(parse_claude_session(text, 70837), None);
        assert_eq!(parse_claude_session("{\"pid\":70836}", 70836), None);
        assert_eq!(parse_claude_session("not json", 70836), None);
    }

    #[test]
    fn transcript_paths_carry_the_session_id() {
        let cases: &[(&str, Option<&str>)] = &[
            (
                "/Users/me/.claude/projects/-Users-me-app/8af4e6d0-b8b4-4a43-acfa-7c0c790df339.jsonl",
                Some("8af4e6d0-b8b4-4a43-acfa-7c0c790df339"),
            ),
            (
                "/Users/me/.codex/sessions/2026/12/22/rollout-2026-12-22T16-18-53-01a29e55-7f95-7a63-b676-ce617d84b2f5.jsonl",
                Some("01a29e55-7f95-7a63-b676-ce617d84b2f5"),
            ),
            (
                "/Users/me/.local/share/opencode/storage/session/app/ses_4f2a9c1b.json",
                Some("ses_4f2a9c1b"),
            ),
            ("/Users/me/.claude/history.jsonl", None),
            ("/Users/me/.codex/sessions/rollout-short.jsonl", None),
            ("/Users/me/notes.txt", None),
        ];
        for (path, expected) in cases {
            assert_eq!(from_path(path).as_deref(), *expected, "path {path}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn open_transcript_of_a_live_process_is_found() {
        let id = "5f0c3a52-9d1e-4c7b-8a2f-0123456789ab";
        let dir = std::env::temp_dir().join("static-terminal-session-id-test");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("{id}.jsonl"));
        let file = std::fs::File::create(&path).unwrap();

        let found = id_in_open_files(std::process::id());

        drop(file);
        let _ = std::fs::remove_file(&path);
        assert_eq!(found.as_deref(), Some(id));
    }

    #[cfg(unix)]
    #[test]
    fn child_pids_lists_a_spawned_child() {
        let mut child = std::process::Command::new("/bin/sleep")
            .arg("5")
            .spawn()
            .unwrap();
        let children = os::child_pids(std::process::id());
        let _ = child.kill();
        let _ = child.wait();
        assert!(
            children.contains(&child.id()),
            "{children:?} lacks {}",
            child.id()
        );
    }
}
