use anyhow::{bail, Result};
use flate2::{Compress, Compression, Decompress, FlushCompress, FlushDecompress, Status};

const SPARE: usize = 4 * 1024;

pub struct Packer(Compress);

impl Default for Packer {
    fn default() -> Self {
        Packer(Compress::new(Compression::new(4), false))
    }
}

impl Packer {
    pub fn pack(&mut self, text: &str) -> Vec<u8> {
        let mut left = text.as_bytes();
        let mut packed = Vec::with_capacity(left.len() / 4 + SPARE);
        loop {
            let before = self.0.total_in();
            if self.0.compress_vec(left, &mut packed, FlushCompress::Sync).is_err() {
                return packed;
            }
            left = &left[(self.0.total_in() - before) as usize..];
            if left.is_empty() && packed.len() < packed.capacity() {
                return packed;
            }
            packed.reserve(left.len() / 4 + SPARE);
        }
    }
}

pub struct Unpacker {
    stream: Decompress,
    limit: usize,
}

impl Unpacker {
    pub fn new(limit: usize) -> Self {
        Unpacker { stream: Decompress::new(false), limit }
    }

    pub fn unpack(&mut self, packed: &[u8]) -> Result<String> {
        let mut left = packed;
        let mut text = Vec::with_capacity((packed.len() * 4 + SPARE).min(self.limit + 1));
        loop {
            let before = self.stream.total_in();
            let status = self.stream.decompress_vec(left, &mut text, FlushDecompress::Sync)?;
            left = &left[(self.stream.total_in() - before) as usize..];
            if text.len() > self.limit {
                bail!("a message over {} bytes", self.limit);
            }
            if status == Status::StreamEnd {
                bail!("the packed stream ended");
            }
            if left.is_empty() && text.len() < text.capacity() {
                return Ok(String::from_utf8(text)?);
            }
            text.reserve((left.len() * 4 + SPARE).min(self.limit + 1));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIMIT: usize = 32 << 20;

    #[test]
    fn every_message_arrives_whole_and_in_order() {
        let (mut packer, mut unpacker) = (Packer::default(), Unpacker::new(LIMIT));
        let noise: String = (0..400_000u32).map(|n| char::from(b'!' + (n.wrapping_mul(2_654_435_761) >> 25) as u8 % 90)).collect();
        for text in ["{}", "", "olá, 世界", &"x".repeat(5 << 20), &noise, "{\"op\":\"last\"}"] {
            assert_eq!(unpacker.unpack(&packer.pack(text)).unwrap(), text);
        }
    }

    #[test]
    fn small_messages_shrink_because_the_stream_remembers_the_ones_before() {
        let mut packer = Packer::default();
        let word =
            |n: usize| format!(r#"{{"op":"event","sessionId":"s18f2c9a7","seq":{n},"event":{{"type":"assistant_delta","itemId":"m1","text":"word "}}}}"#);
        packer.pack(&word(0));
        let packed: usize = (1..=100).map(|n| packer.pack(&word(n)).len()).sum();
        assert!(packed * 4 < word(100).len() * 100, "{packed} bytes for 100 words");
    }

    #[test]
    fn a_small_frame_cannot_unpack_past_the_limit() {
        let bomb = Packer::default().pack(&"x".repeat(2 << 20));
        assert!(bomb.len() < 32 << 10);
        assert!(Unpacker::new(1 << 20).unpack(&bomb).is_err());
    }

    #[test]
    fn garbage_is_an_error() {
        assert!(Unpacker::new(LIMIT).unpack(&[0xff; 64]).is_err());
    }

    #[test]
    fn a_finished_stream_is_an_error_even_when_its_text_is_whole() {
        let mut packed = Vec::with_capacity(256);
        Compress::new(Compression::new(4), false).compress_vec(b"hello", &mut packed, FlushCompress::Finish).unwrap();
        assert!(Unpacker::new(1024).unpack(&packed).is_err());
    }
}
