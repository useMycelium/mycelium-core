// Shadow-only protocol. Input is normalized by fixtures.mjs on the trusted host.
// No RPCs, signing keys, Git access or executable paths in the request.
use litesvm::LiteSVM;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use solana_account::{Account, ReadableAccount};
use solana_address::Address;
use solana_instruction::{AccountMeta, Instruction};
use solana_instruction_error::InstructionError;
use solana_message::Message;
use solana_transaction::Transaction;
use solana_transaction_error::TransactionError;
use std::{
    collections::HashSet,
    io::{self, Read},
    time::Instant,
};
type Result<T> = std::result::Result<T, String>;
const PAYER: Address = Address::new_from_array([81; 32]);
const LIMIT: u64 = 40 * 1024 * 1024;
fn guard(ok: bool, msg: &str) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(msg.into())
    }
}
fn sha(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
fn text(v: &Value) -> Result<&str> {
    v.as_str().ok_or("string required".into())
}
fn address(v: &Value) -> Result<Address> {
    text(v)?.parse().map_err(|_| "invalid address".into())
}
fn bytes(v: &Value, limit: usize) -> Result<Vec<u8>> {
    let s = text(v)?;
    guard(
        s.len() <= limit * 2 && s.len() % 2 == 0 && s.is_ascii(),
        "invalid hex length",
    )?;
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).map_err(|_| "invalid hex".into()))
        .collect()
}
fn array(v: &Value, max: usize) -> Result<&Vec<Value>> {
    v.as_array()
        .filter(|a| a.len() <= max)
        .ok_or("invalid array".into())
}
fn bank(program: Address, elf: &[u8], accounts: &[Value]) -> Result<(LiteSVM, Vec<AccountMeta>)> {
    let mut vm = LiteSVM::new()
        .with_sigverify(false)
        .with_transaction_history(0)
        .with_log_bytes_limit(Some(16384));
    guard(
        elf.len() >= 64
            && elf.starts_with(b"\x7fELF\x02\x01")
            && matches!(u16::from_le_bytes([elf[18], elf[19]]), 247 | 263),
        "invalid ELF",
    )?;
    guard(
        program != PAYER && vm.get_account(&program).is_none(),
        "reserved program",
    )?;
    vm.airdrop(&PAYER, 2_000_000_000)
        .map_err(|_| "airdrop failed")?;
    vm.add_program(program, elf)
        .map_err(|_| "program load failed")?;
    let mut seen = HashSet::from([PAYER, program]);
    let mut metas = Vec::new();
    for a in accounts {
        let key = address(&a["address"])?;
        guard(seen.insert(key), "duplicate or reserved account")?;
        let meta = if a["builtin"] == true {
            guard(vm.get_account(&key).is_some(), "missing builtin")?;
            AccountMeta::new_readonly(key, false)
        } else {
            let lamports = text(&a["lamports"])?
                .parse::<u64>()
                .map_err(|_| "invalid balance")?;
            guard(
                lamports > 0 && vm.get_account(&key).is_none(),
                "invalid starting account",
            )?;
            vm.set_account(
                key,
                Account {
                    data: bytes(&a["data"], 65536)?,
                    owner: address(&a["owner"])?,
                    lamports,
                    executable: false,
                    rent_epoch: 0,
                },
            )
            .map_err(|_| "account load failed")?;
            let signer = a["signer"].as_bool().ok_or("missing signer")?;
            if a["writable"].as_bool().ok_or("missing writable")? {
                AccountMeta::new(key, signer)
            } else {
                AccountMeta::new_readonly(key, signer)
            }
        };
        metas.push(meta);
    }
    Ok((vm, metas))
}
struct Obs {
    cu: u64,
    code: Option<u32>,
    state: Value,
}
impl Obs {
    fn wire(&self) -> Value {
        if let Some(code) = self.code {
            json!(["rejected", self.cu, code])
        } else {
            json!(["success", self.cu, self.state])
        }
    }
}
fn observe(vm: &LiteSVM, tx: Transaction) -> Result<Obs> {
    let o = match vm.simulate_transaction(tx) {
        Ok(v) => {
            let r = v.meta.return_data;
            let ret = if r.data.is_empty() {
                Value::Null
            } else {
                json!([r.program_id.to_string(), sha(&r.data)])
            };
            let mut accounts = v
                .post_accounts
                .iter()
                .map(|(k, a)| {
                    json!([
                        k.to_string(),
                        a.owner().to_string(),
                        a.lamports().to_string(),
                        a.executable(),
                        sha(a.data())
                    ])
                })
                .collect::<Vec<_>>();
            accounts.sort_unstable_by(|a, b| a[0].as_str().cmp(&b[0].as_str()));
            Obs {
                cu: v.meta.compute_units_consumed,
                code: None,
                state: json!([ret, accounts]),
            }
        }
        Err(v) => match v.err {
            TransactionError::InstructionError(0, InstructionError::Custom(code)) => Obs {
                cu: v.meta.compute_units_consumed,
                code: Some(code),
                state: Value::Null,
            },
            _ => return Err("runtime error, no parity verdict".into()),
        },
    };
    guard(o.cu > 0, "missing CU")?;
    Ok(o)
}
fn run() -> Result<Value> {
    let mut input = Vec::new();
    io::stdin()
        .take(LIMIT + 1)
        .read_to_end(&mut input)
        .map_err(|_| "read failed")?;
    guard(input.len() as u64 <= LIMIT, "request too large")?;
    let q: Value = serde_json::from_slice(&input).map_err(|_| "invalid request")?;
    guard(q["version"] == 1, "unknown protocol")?;
    let budget = if q["budget"].is_null() {
        None
    } else {
        Some(
            q["budget"]
                .as_f64()
                .filter(|v| (0.0..=1000.0).contains(v))
                .ok_or("invalid budget")?,
        )
    };
    let program = address(&q["program"])?;
    let init = array(&q["accounts"], 24)?;
    let cases = array(&q["cases"], 10000)?;
    guard(!cases.is_empty(), "empty suite")?;
    let before = bytes(&q["left"], 4194304)?;
    let after = bytes(&q["right"], 4194304)?;
    let start = Instant::now();
    let (a, metas) = bank(program, &before, init)?;
    let (b, _) = bank(program, &after, init)?;
    guard(
        a.latest_blockhash() == b.latest_blockhash(),
        "initial blockhash mismatch",
    )?;
    let mut rows = Vec::with_capacity(cases.len());
    let mut counts = [0u64; 5];
    for (i, c) in cases.iter().enumerate() {
        let data = bytes(&c["data"], 1232)?;
        let expected = if c["expect"] == "success" {
            None
        } else {
            Some(
                c["expect"]
                    .as_u64()
                    .and_then(|v| u32::try_from(v).ok())
                    .ok_or("invalid expected code")?,
            )
        };
        let ix = Instruction::new_with_bytes(program, &data, metas.clone());
        let tx = Transaction::new_unsigned(Message::new_with_blockhash(
            &[ix],
            Some(&PAYER),
            &a.latest_blockhash(),
        ));
        let x = observe(&a, tx.clone()).map_err(|e| format!("case {i} base: {e}"))?;
        let y = observe(&b, tx).map_err(|e| format!("case {i} candidate: {e}"))?;
        let idx = if x.code != y.code || x.state != y.state {
            2
        } else if x.code != expected {
            3
        } else if x.code.is_some() {
            1
        } else {
            0
        };
        counts[idx] += 1;
        let result = ["matched", "expected-rejection", "different", "inconclusive"][idx];
        let over = idx == 0
            && budget.is_some_and(|pct| 100.0 * (y.cu as f64 - x.cu as f64) > pct * x.cu as f64);
        if over {
            counts[4] += 1;
        }
        let wire = json!([i, c["data"], c["expect"], x.wire(), y.wire(), result, over]);
        rows.push(sha(wire.to_string().as_bytes()));
    }
    Ok(
        json!({"version":1,"elapsedMs":start.elapsed().as_secs_f64()*1000.0,"rows":rows,"counts":counts,"request":sha(&input)}),
    )
}
fn main() {
    match run() {
        Ok(v) => println!("{v}"),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(2)
        }
    }
}
