/// @requires amount <= 1000000
fn fee(amount: u64) -> u64 {
    let scaled = amount * 3;
    scaled / 1000
}
