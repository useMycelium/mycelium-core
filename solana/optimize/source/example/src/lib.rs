#![no_std]

// A local replay fixture only. The first 5,000 units pay the full rate,
// the rest pay half. Round down once and enforce a user-specified fee cap.
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    loop {}
}

/// # Safety
/// Accepts the runtime's aligned serialized input for one account.
/// This example uses no CPI, allocation, or external data.
#[no_mangle]
pub unsafe extern "C" fn entrypoint(input: *mut u8) -> u64 {
    let words = input.cast::<u64>();
    if *words != 1 || *input.add(9) != 1 || *input.add(10) != 1 || *words.add(11) != 8 {
        return 1;
    }
    // 96 bytes of account metadata, 8 bytes of data, 10,240 bytes of
    // growth padding and 8 bytes of rent epoch, then the instruction length.
    let ix = words.add(10352 / 8);
    if *ix != 32 {
        return 1;
    }
    for i in 0..4 {
        if *words.add(6 + i) != *ix.add(5 + i) {
            return 1;
        }
    }
    let amount = *ix.add(1);
    let rate = *ix.add(2);
    let cap = *ix.add(3);
    let discount = *ix.add(4);
    if amount == 0 || amount > 10_000 || rate == 0 || rate > 10_000 ||
       cap == 0 || cap > 10_000 || discount > 10_000 {
        return 2;
    }
    let first = amount.min(5_000);
    let weight = 2 * first + (amount - first);
    let fee = (weight * rate * (10_000 - discount)) / 200_000_000;
    *words.add(12) = fee.min(cap);
    0
}
