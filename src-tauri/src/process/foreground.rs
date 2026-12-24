use serde::Serialize;

use crate::process::session_id;

const MAX_ARGS: usize = 64;
const MAX_ARG_LEN: usize = 1024;

/// Foreground job of a PTY. Logos and resume commands are decided in TypeScript from this snapshot.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ForegroundProcess {
    pub(crate) pid: u32,
    pub(crate) comm: String,
    pub(crate) argv0: Option<String>,
    pub(crate) argv: Vec<String>,
    pub(crate) cwd: Option<String>,
    pub(crate) session_id: Option<String>,
}

pub(crate) fn lookup(pid: u32) -> Option<ForegroundProcess> {
    if pid == 0 {
        return None;
    }
    let comm = comm_for(pid)?;
    let argv = argv_for(pid);
    let argv0 = argv.first().cloned();
    let cwd = cwd_for(pid);
    let session_id = session_id::lookup(pid, &argv);
    Some(ForegroundProcess {
        pid,
        comm,
        argv0,
        argv,
        cwd,
        session_id,
    })
}

#[cfg(target_os = "macos")]
fn cwd_for(pid: u32) -> Option<String> {
    let pid = i32::try_from(pid).ok()?;
    let mut info = std::mem::MaybeUninit::<libc::proc_vnodepathinfo>::zeroed();
    let size = std::mem::size_of::<libc::proc_vnodepathinfo>() as libc::c_int;
    let n = unsafe {
        libc::proc_pidinfo(
            pid,
            libc::PROC_PIDVNODEPATHINFO,
            0,
            info.as_mut_ptr().cast(),
            size,
        )
    };
    if n != size {
        return None;
    }
    let info = unsafe { info.assume_init() };
    vnode_path(&info.pvi_cdir)
}

#[cfg(target_os = "macos")]
pub(super) fn vnode_path(info: &libc::vnode_info_path) -> Option<String> {
    let bytes = unsafe {
        std::slice::from_raw_parts(
            info.vip_path.as_ptr().cast::<u8>(),
            std::mem::size_of_val(&info.vip_path),
        )
    };
    let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
    let path = std::str::from_utf8(&bytes[..end]).ok()?;
    if path.is_empty() {
        None
    } else {
        Some(path.to_owned())
    }
}

#[cfg(target_os = "macos")]
fn comm_for(pid: u32) -> Option<String> {
    let pid = i32::try_from(pid).ok()?;
    let mut buf = [0u8; 64];
    let n = unsafe { libc::proc_name(pid, buf.as_mut_ptr().cast(), buf.len() as u32) };
    if n > 0 {
        let end = buf.iter().position(|&b| b == 0).unwrap_or(n as usize);
        if let Ok(name) = std::str::from_utf8(&buf[..end]) {
            let name = name.trim();
            if !name.is_empty() {
                return Some(name.to_owned());
            }
        }
    }
    path_basename(pid)
}

#[cfg(target_os = "macos")]
fn path_basename(pid: i32) -> Option<String> {
    let mut buf = [0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
    let n = unsafe { libc::proc_pidpath(pid, buf.as_mut_ptr().cast(), buf.len() as u32) };
    if n <= 0 {
        return None;
    }
    let path = std::str::from_utf8(&buf[..n as usize]).ok()?;
    let name = path.rsplit('/').next()?.trim();
    if name.is_empty() {
        None
    } else {
        Some(name.to_owned())
    }
}

#[cfg(target_os = "macos")]
fn argv_for(pid: u32) -> Vec<String> {
    let Ok(pid) = i32::try_from(pid) else {
        return Vec::new();
    };
    procargs2(pid)
        .map(|buf| parse_argv(&buf))
        .unwrap_or_default()
}

#[cfg(target_os = "macos")]
fn procargs2(pid: i32) -> Option<Vec<u8>> {
    let mut mib = [libc::CTL_KERN, libc::KERN_PROCARGS2, pid];
    let mut size: libc::size_t = 0;
    let rc = unsafe {
        libc::sysctl(
            mib.as_mut_ptr(),
            3,
            std::ptr::null_mut(),
            &mut size,
            std::ptr::null_mut(),
            0,
        )
    };
    if rc != 0 || size == 0 {
        return None;
    }
    let mut buf = vec![0u8; size];
    let rc = unsafe {
        libc::sysctl(
            mib.as_mut_ptr(),
            3,
            buf.as_mut_ptr().cast(),
            &mut size,
            std::ptr::null_mut(),
            0,
        )
    };
    if rc != 0 {
        return None;
    }
    buf.truncate(size);
    Some(buf)
}

/// Layout: argc (i32), exec path, padding NULs, then argv[0..argc].
#[cfg(any(target_os = "macos", test))]
fn parse_argv(buf: &[u8]) -> Vec<String> {
    if buf.len() < 4 {
        return Vec::new();
    }
    let Ok(argc_bytes) = buf[0..4].try_into() else {
        return Vec::new();
    };
    let argc = i32::from_ne_bytes(argc_bytes);
    if argc < 1 {
        return Vec::new();
    }
    let mut i = 4;
    while i < buf.len() && buf[i] != 0 {
        i += 1;
    }
    while i < buf.len() && buf[i] == 0 {
        i += 1;
    }
    let mut args = Vec::new();
    let limit = (argc as usize).min(MAX_ARGS);
    while args.len() < limit && i < buf.len() {
        let start = i;
        while i < buf.len() && buf[i] != 0 {
            i += 1;
        }
        if let Ok(value) = std::str::from_utf8(&buf[start..i]) {
            let value = value.trim();
            if !value.is_empty() {
                args.push(clip_arg(value));
            }
        }
        if i < buf.len() && buf[i] == 0 {
            i += 1;
        } else {
            break;
        }
    }
    args
}

fn clip_arg(value: &str) -> String {
    if value.len() <= MAX_ARG_LEN {
        value.to_owned()
    } else {
        value.chars().take(MAX_ARG_LEN).collect()
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
fn comm_for(pid: u32) -> Option<String> {
    let text = std::fs::read_to_string(format!("/proc/{pid}/comm")).ok()?;
    let name = text.trim();
    if name.is_empty() {
        None
    } else {
        Some(name.to_owned())
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
fn argv_for(pid: u32) -> Vec<String> {
    let Ok(bytes) = std::fs::read(format!("/proc/{pid}/cmdline")) else {
        return Vec::new();
    };
    bytes
        .split(|b| *b == 0)
        .filter(|part| !part.is_empty())
        .take(MAX_ARGS)
        .filter_map(|part| std::str::from_utf8(part).ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(clip_arg)
        .collect()
}

#[cfg(all(unix, not(target_os = "macos")))]
fn cwd_for(pid: u32) -> Option<String> {
    let path = std::fs::read_link(format!("/proc/{pid}/cwd")).ok()?;
    path.to_str().map(str::to_owned)
}

#[cfg(not(unix))]
fn comm_for(_pid: u32) -> Option<String> {
    None
}

#[cfg(not(unix))]
fn argv_for(_pid: u32) -> Vec<String> {
    Vec::new()
}

#[cfg(not(unix))]
fn cwd_for(_pid: u32) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_argv_skips_exec_path_and_keeps_args() {
        let mut buf = Vec::new();
        buf.extend_from_slice(&3i32.to_ne_bytes());
        buf.extend_from_slice(b"/usr/bin/env\0\0");
        buf.extend_from_slice(b"node\0/Users/me/.npm-global/bin/opencode\0--help\0");
        assert_eq!(
            parse_argv(&buf),
            vec![
                "node".to_string(),
                "/Users/me/.npm-global/bin/opencode".to_string(),
                "--help".to_string()
            ]
        );
    }

    #[cfg(unix)]
    #[test]
    fn lookup_self_has_comm() {
        let proc = lookup(std::process::id()).expect("current process");
        assert_eq!(proc.pid, std::process::id());
        assert!(!proc.comm.is_empty());
        assert!(!proc.argv.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn lookup_self_reports_cwd() {
        let proc = lookup(std::process::id()).expect("current process");
        let expected = std::env::current_dir().unwrap().canonicalize().unwrap();
        let cwd = std::path::PathBuf::from(proc.cwd.expect("cwd"));
        assert_eq!(cwd.canonicalize().unwrap(), expected);
    }
}
