pub fn bytes_to_hex(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|b| format!("{:02X}", b))
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn parse_hex_string(input: &str) -> Result<Vec<u8>, String> {
    let cleaned: String = input
        .replace("0x", "")
        .replace("0X", "")
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();

    if cleaned.is_empty() {
        return Err("Payload HEX kosong".into());
    }
    if cleaned.len() % 2 != 0 {
        return Err("Panjang karakter HEX harus genap (contoh: 02 41 03)".into());
    }

    (0..cleaned.len())
        .step_by(2)
        .map(|i| {
            u8::from_str_radix(&cleaned[i..i + 2], 16)
                .map_err(|_| format!("Karakter HEX tidak valid: '{}'", &cleaned[i..i + 2]))
        })
        .collect()
}

pub fn parse_mix_string(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(input.len());
    let mut idx = 0;

    while idx < input.len() {
        let rest = &input[idx..];
        if let Some(after_open) = rest.strip_prefix('{') {
            // Escape "{{" untuk karakter '{' literal
            if after_open.starts_with('{') {
                out.push(b'{');
                idx += 2;
                continue;
            }

            let mut chars = after_open.chars();
            if let (Some(c1), Some(c2), Some(close)) = (chars.next(), chars.next(), chars.next()) {
                if c1.is_ascii_hexdigit()
                    && c2.is_ascii_hexdigit()
                    && (close == '}' || close == ')')
                {
                    let byte = u8::from_str_radix(&after_open[..2], 16)
                        .map_err(|_| format!("Byte HEX tidak valid: '{{{}}}'", &after_open[..2]))?;
                    out.push(byte);
                    idx += 1 + c1.len_utf8() + c2.len_utf8() + close.len_utf8();
                    continue;
                }
            }

            return Err(
                "Format hex pada mode Mix harus 2 digit hex di dalam kurung, contoh: {01} atau {0D}{0A}"
                    .into(),
            );
        }

        if let Some(ch) = rest.chars().next() {
            let mut buf = [0u8; 4];
            out.extend_from_slice(ch.encode_utf8(&mut buf).as_bytes());
            idx += ch.len_utf8();
        }
    }

    Ok(out)
}

pub fn encode_payload(data: &str, line_ending: &str, send_format: &str) -> Result<Vec<u8>, String> {
    let suffix = match line_ending {
        "lf" => b"\n".as_slice(),
        "cr" => b"\r".as_slice(),
        "crlf" => b"\r\n".as_slice(),
        _ => b"".as_slice(),
    };

    match send_format {
        "HEX" => parse_hex_string(data),
        "Mix" => {
            let mut bytes = parse_mix_string(data)?;
            bytes.extend_from_slice(suffix);
            Ok(bytes)
        }
        _ => {
            let mut bytes = data.as_bytes().to_vec();
            bytes.extend_from_slice(suffix);
            Ok(bytes)
        }
    }
}