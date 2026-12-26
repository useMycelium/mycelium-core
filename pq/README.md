# Mycelium · Post-quantum implementation checks

Run `node pq/check.mjs pq-report.json` from Core on the latest Node 24 with ML-KEM, ML-DSA and signature contexts. The reference run used Node 24.24.0 and OpenSSL 3.5.10 on Linux x64. No packages, wallet or credentials are required. For the standalone ZIP, extract the files together and run `node check.mjs pq-report.json`.

The runner fetches eight public files from [NIST ACVP-Server](https://github.com/usnistgov/ACVP-Server/tree/3adf0837732eab0f801b387692b2db2166687208/gen-val/json-files), checks every SHA-256 digest in vectors.json and requires all selected answers to match. For offline use set MYC_ACVP_DIR to a directory containing those files named exactly as in vectors.json. Only use the public test vectors. The program handles no application keys.

| Family | Sets | Checks per set |
|---|---|---|
| [ML-KEM](https://csrc.nist.gov/pubs/fips/203/final) | 512, 768, 1024 | 25 public keys derived from keyGen seeds and 10 decapsulated shared secrets |
| [ML-DSA](https://csrc.nist.gov/pubs/fips/204/final) | 44, 65, 87 | 25 public keys derived from keyGen seeds and 15 external pure signature decisions with context |

This covers 225 cases in one implementation. It omits expanded private key comparisons, encapsulation and signature generation vectors, prehash and internal modes, and key checks. It provides neither formal proof nor certification. A successful run writes only case IDs, expected verdicts, status and benchmark metadata. Use a fresh report path and only consume reports after a zero exit status.

Each operation gets 50 warmups followed by 1,000 sequential synchronous calls using Node crypto. MYC_ROUNDS accepts 100 to 100000. The runner uses the nearest-rank p50 and p95 of individual wall-clock durations in microseconds. Key generation makes fresh pairs. The other operations reuse a single ephemeral key pair per set. Signatures cover a 1,024-byte message without context in timing runs. Decapsulation and verification reuse a valid ciphertext or signature. Timings include the API overhead. Ciphertext and signature sizes are in bytes. Machine load, hardware, runtime and randomness affect timing. CI reports these figures without enforcing a timing threshold. These measurements do not establish constant-time behavior or Solana compute costs.
