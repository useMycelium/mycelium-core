// Minimal local adapter for the pinned rattlec library. Accepts one generated module.
use std::io::{self, Read};
fn main() {
    assert_eq!(std::env::args().nth(1).as_deref(),Some("build"));
    let mut src=String::new();
    io::stdin().take(16385).read_to_string(&mut src).unwrap();
    assert!(src.len()<=16384);
    let elf = rattlec::compile(&src).unwrap();
    print!("MYC1 109dccc01e11351735b1d96b33fba8f4c6960118 build ");
    for b in elf {print!("{b:02x}");}
    println!();
}
