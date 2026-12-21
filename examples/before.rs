/// @requires amount <= 1000000
fn fee(amount: u64) -> u64 {
    (amount * 3) / 1000
}
