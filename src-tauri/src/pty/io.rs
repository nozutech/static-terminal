use std::io::{ErrorKind, Read};

/// Reads the PTY master until EOF, a hard error, or `on_chunk` returns false.
pub(crate) fn read_loop(mut reader: Box<dyn Read + Send>, mut on_chunk: impl FnMut(&[u8]) -> bool) {
    let mut buf = [0u8; 32 * 1024];
    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if !on_chunk(&buf[..n]) {
                    break;
                }
            }
            Err(err) if err.kind() == ErrorKind::Interrupted => continue,
            Err(_) => break,
        }
    }
}
