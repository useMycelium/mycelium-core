// Compile a single in-memory module. Never resolve source paths on the host.
use rattlec::interp::{Config, run};
use std::{env, io::{self, Read}};

fn build() -> Result<(), String> {
    let mut src = String::new();
    io::stdin().take(16385).read_to_string(&mut src).map_err(|_| "Invalid UTF-8.")?;
    if src.trim().is_empty() || src.len() > 16384 {return Err("Expected 1–16,384 bytes.".into());}
    let elf = rattlec::compile(&src).map_err(|e| e.to_string())?;
    if elf.len() > 16384 { return Err("This preview accepts compiled programs up to 16 KiB.".into()); }
    let mode = env::args().nth(1).ok_or("Missing mode.")?;
    if mode == "floor" || mode == "ceil" {
        let program = rattlec::parse_program(&src).map_err(|e| e.to_string())?;
        for x in [0u64,1,333,334,999,1000,1001,10_000,u64::MAX] {
            let input = [0u64,8,x,0,0,0,0].into_iter().flat_map(u64::to_le_bytes).collect();
            let out = run(&program, Config { input, step_limit: 20000, ..Default::default() });
            let fee = (x as u128 * 30 + if mode == "ceil" {9999} else {0}) / 10000;
            let expected = format!("{x:#x}, {fee:#x}, 0x0, 0x0, 0x0");
            if out.result != Ok(0) || out.logs != [expected] {
                let actual = out.logs.first().and_then(|v|v.split(", ").nth(1))
                    .and_then(|s|u64::from_str_radix(s.strip_prefix("0x")?,16).ok());
                return Err(format!("Input {x} expects fee {fee}. {} Check return status and log format.",
                    actual.map(|v|format!("Logged fee {v}.")).unwrap_or_else(||"No matching fee log.".into())));
            }
        }
    } else if mode != "build" {return Err("Invalid mode.".into());}
    print!("MYC1 109dccc01e11351735b1d96b33fba8f4c6960118 {mode} ");
    for byte in elf {print!("{byte:02x}");}
    println!();
    Ok(())
}
fn main() {
    if let Err(e) = build() {
        println!("ERROR {}", e.chars().take(500).collect::<String>());
        std::process::exit(1)
    }
}
