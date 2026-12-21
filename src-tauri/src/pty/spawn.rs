use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use portable_pty::{Child, CommandBuilder, MasterPty, PtySize, native_pty_system};

use crate::session::SessionError;

pub(crate) struct SpawnedPty {
    pub(crate) master: Box<dyn MasterPty + Send>,
    pub(crate) writer: Box<dyn Write + Send>,
    pub(crate) reader: Box<dyn Read + Send>,
    pub(crate) child: Box<dyn Child + Send + Sync>,
}

pub(crate) fn spawn_shell(
    cwd: Option<&Path>,
    cols: u16,
    rows: u16,
) -> Result<SpawnedPty, SessionError> {
    let shell = user_shell();
    let args: &[&str] = if cfg!(unix) { &["-l"] } else { &[] };
    open_pty(&shell, args, resolve_cwd(cwd), cols, rows)
}

fn open_pty(
    program: &str,
    args: &[&str],
    cwd: Option<PathBuf>,
    cols: u16,
    rows: u16,
) -> Result<SpawnedPty, SessionError> {
    if cols == 0 || rows == 0 {
        return Err(SessionError::InvalidSize);
    }

    let system = native_pty_system();
    let pair = system
        .openpty(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|err| SessionError::Pty(err.to_string()))?;

    let mut cmd = CommandBuilder::new(program);
    cmd.args(args);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    if let Some(dir) = cwd {
        cmd.cwd(dir);
    }

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|err| SessionError::Pty(err.to_string()))?;
    // The slave handle must close in the parent so the reader sees EOF
    // when the child exits.
    drop(pair.slave);

    let reader = match pair.master.try_clone_reader() {
        Ok(reader) => reader,
        Err(err) => {
            let _ = child.kill();
            return Err(SessionError::Pty(err.to_string()));
        }
    };
    let writer = match pair.master.take_writer() {
        Ok(writer) => writer,
        Err(err) => {
            let _ = child.kill();
            return Err(SessionError::Pty(err.to_string()));
        }
    };

    Ok(SpawnedPty {
        master: pair.master,
        writer,
        reader,
        child,
    })
}

fn user_shell() -> String {
    if let Ok(shell) = std::env::var("SHELL")
        && !shell.is_empty()
    {
        return shell;
    }
    if cfg!(windows) {
        "powershell.exe".to_owned()
    } else {
        "/bin/zsh".to_owned()
    }
}

fn resolve_cwd(cwd: Option<&Path>) -> Option<PathBuf> {
    match cwd {
        Some(dir) if !dir.as_os_str().is_empty() => Some(dir.to_path_buf()),
        _ => std::env::var_os("HOME").map(PathBuf::from),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    #[test]
    fn rejects_empty_size() {
        match open_pty("/bin/echo", &["hi"], None, 0, 24) {
            Err(SessionError::InvalidSize) => {}
            Err(err) => panic!("expected invalid size, got {err}"),
            Ok(_) => panic!("expected invalid size"),
        }
    }

    #[cfg(unix)]
    #[test]
    fn echo_reaches_the_master() {
        let pty = open_pty("/bin/echo", &["static-pty"], None, 80, 24).unwrap();
        let SpawnedPty {
            reader,
            mut child,
            master,
            writer,
        } = pty;

        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut collected = Vec::new();
            crate::pty::read_loop(reader, |chunk| {
                collected.extend_from_slice(chunk);
                true
            });
            let _ = tx.send(collected);
        });

        let buf = rx
            .recv_timeout(Duration::from_secs(3))
            .expect("timed out waiting for echo");
        let text = String::from_utf8_lossy(&buf);
        assert!(
            text.contains("static-pty"),
            "unexpected pty output: {text:?}"
        );

        let status = child.wait().expect("wait for echo");
        drop((master, writer));
        assert!(status.success());
    }
}
