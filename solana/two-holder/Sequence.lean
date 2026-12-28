
-- This layer tracks both balances and both credits explicitly. The authority
-- argument abstracts the signer, account and ownership checks in the VM.
namespace Mycelium.Vault.Pair
structure Book where
  assets : Nat
  supply : Nat
  sa : Nat
  sb : Nat
  ca : Nat
  cb : Nat
  deriving DecidableEq, Repr

def shares (s : Book) (b : Bool) := if b then s.sb else s.sa
def view (s : Book) (b : Bool) : Ledger :=
  ⟨s.assets, s.supply, shares s b, s.ca + s.cb⟩

def price (s : Book) (b floor : Bool) (op : Op) (n : Nat) : Quote :=
  match op with
  | .withdraw => if floor then ⟨n * s.supply / s.assets, n⟩ else quote (view s b) op n
  | .redeem => quote (view s b) op n

def update (s : Book) (b : Bool) (q : Quote) : Book :=
  if b then ⟨s.assets-q.payout, s.supply-q.burn, s.sa, s.sb-q.burn, s.ca, s.cb+q.payout⟩
  else ⟨s.assets-q.payout, s.supply-q.burn, s.sa-q.burn, s.sb, s.ca+q.payout, s.cb⟩

def run (s : Book) (b floor authorized : Bool) (op : Op) (n : Nat) : Option Book :=
  let q := price s b floor op n
  if s.sa + s.sb = s.supply ∧ valid (view s b) authorized q then some (update s b q) else none

theorem denied (s : Book) (b f : Bool) (op : Op) (x : Nat) :
    run s b f false op x = none := by simp [run, valid]

theorem accounting (s t : Book) (b f auth : Bool) (op : Op) (x : Nat)
    (h : run s b f auth op x = some t) :
    t.assets + t.ca + t.cb = s.assets + s.ca + s.cb ∧ t.sa + t.sb = t.supply ∧
    (if b then t.sa = s.sa ∧ t.ca = s.ca else t.sb = s.sb ∧ t.cb = s.cb) := by
  simp only [run] at h
  split at h
  · rename_i ok
    cases h
    cases b <;> simp [valid, view, shares, update] at ok ⊢ <;> omega
  · contradiction

def close (s : Book) (b f : Bool) :=
  if shares s b = 0 then some s else run s b f true .redeem (shares s b)

def sequence (s : Book) (b f reverseOrder : Bool) (x : Nat) : Option Book := do
  let t ← run s b f true .withdraw x
  let first := if reverseOrder then !b else b
  let u ← close t first f
  close u (!first) f

theorem both_orders :
    let s : Book := ⟨10,6,4,2,0,0⟩
    sequence s false false false 3 = some ⟨0,0,0,0,6,4⟩ ∧
    sequence s false true false 3 = some ⟨0,0,0,0,7,3⟩ ∧
    sequence s false false true 3 = some ⟨0,0,0,0,7,3⟩ ∧
    sequence s false true true 3 = some ⟨0,0,0,0,8,2⟩ := by decide

-- Serialize every accepted state, and mark the first rejected call with X.
def emit (s : Book) := s!"{s.assets},{s.supply},{s.sa},{s.sb},{s.ca},{s.cb}"

def trace (s : Book) (b f reverseOrder : Bool) (x : Nat) : String := Id.run do
  let some t := run s b f true .withdraw x | return "X"
  let mut v := t
  let mut rows := emit t
  let first := if reverseOrder then !b else b
  for k in [first, !first] do
    if shares v k > 0 then
      let some u := close v k f | return rows ++ ";X"
      v := u
      rows := rows ++ ";" ++ emit v
  return rows
end Mycelium.Vault.Pair

#print axioms Mycelium.Vault.Pair.denied
#print axioms Mycelium.Vault.Pair.accounting
#print axioms Mycelium.Vault.Pair.both_orders

open Mycelium.Vault.Pair in
def main : IO Unit := do
  for a in [2:11] do
    for s in [2:10] do
      for l in [1:s] do
        for x in [1:a] do
          for b in [false, true] do
            let start : Book := ⟨a,s,l,s-l,0,0⟩
            for rev in [false, true] do
              IO.println s!"PAIR {a},{s},{l},{x},{b},{rev} {trace start b false rev x} {trace start b true rev x}"
