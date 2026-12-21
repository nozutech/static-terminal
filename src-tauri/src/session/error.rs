use std::fmt;

#[derive(Debug)]
pub(crate) enum SessionError {
    AlreadyRunning,
    NotFound,
    InvalidSize,
    Pty(String),
    Io(std::io::Error),
}

impl fmt::Display for SessionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::AlreadyRunning => write!(f, "a session is already running"),
            Self::NotFound => write!(f, "session not found"),
            Self::InvalidSize => write!(f, "terminal size must be at least 1x1"),
            Self::Pty(message) => write!(f, "pty error: {message}"),
            Self::Io(err) => write!(f, "io error: {err}"),
        }
    }
}

impl std::error::Error for SessionError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Io(err) => Some(err),
            _ => None,
        }
    }
}

impl From<std::io::Error> for SessionError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err)
    }
}
