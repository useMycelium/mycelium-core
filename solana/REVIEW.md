# Reading a Mycelium review

Start with the base and head hashes in **Mycelium / Solana policy**. Confirm they match the revisions you want to compare. A change to main alone may leave the previous review on the pull request.

The [comparison policy](POLICY.md) currently covers four compiled programs. The counter has 10,003 paired cases. The Rootbit, Rattlec and Rust fee programs have 10,008 each. The total of 40,027 includes 27 expected rejections.

## When a check needs review

1. Look for the program and input that changed. In [the counter example](https://github.com/useMycelium/mycelium-core/pull/5#issuecomment-8106410968), amount 1 succeeds on the base and returns custom error 13 on the candidate.
2. Check the rejection counts and the compute budget separately. A single call can exceed its cap even if mean compute units stay flat. The mean includes only matched successes.
3. Follow the [local reproduction guide](../examples/behavior/README.md) for the counter. For another program, inspect the workflow report and any replay fixture it produced.

A sampled match covers the tested inputs and starting states. LiteSVM signature checks are disabled in this replay. The result does not establish full equivalence, signature validity or that a binary was built from the claimed source.
