-- Appended to the checked-in Mycelium/Model.lean by run.mjs.
open Mycelium.Counter

-- A separate checked-add hypothesis for these two binaries.
-- Preserve the original model and its wrapping semantics.
def checked (t : UInt64) (x : Input) : Except UInt64 UInt64 :=
  match outcome t x with
  | .ok result => if x.state.toNat + x.amount.toNat ≥ 2^64 then .error 11 else .ok result
  | .error code => .error code

theorem overflowWitness :
    outcome 0 ⟨18446744073709551615, 2, 2⟩ = .ok 1 ∧
    checked 0 ⟨18446744073709551615, 2, 2⟩ = .error 11 := ⟨rfl, rfl⟩

def renderOutcome (x : Input) (o : Except UInt64 UInt64) : String :=
  match o with
  | .ok result => s!"ok,{result}"
  | .error code => s!"custom:{code},{x.state}"

def main (args : List String) : IO Unit := do
  for arg in args do
    let [some t, some s, some a, some v] := (arg.splitOn ",").map String.toNat?
      | throw (IO.userError "expected threshold,state,amount,version")
    unless t ≤ 1 && s < 2^64 && a < 2^64 && v < 256 do
      throw (IO.userError "out of range")
    let x : Input := ⟨s.toUInt64, a.toUInt64, v.toUInt8⟩
    let result := match outcome t.toUInt64 x with
      | .ok _ => "ok"
      | .error e => s!"custom:{e}"
    IO.println s!"{result},{postValue t.toUInt64 x},{renderOutcome x (checked t.toUInt64 x)}"
