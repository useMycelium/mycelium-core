import Mycelium.Model
import LeanSVM.Verify.Query

set_option autoImplicit false
namespace Mycelium.Counter
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query

def applyDelta (t : UInt64) (x : Input) : Scalar UInt64 := do
    Scalar.require (permit t x) 13
    return x.state + x.amount

theorem scalarMatches (t : UInt64) (x : Input) :
    (applyDelta t x).eval = outcome t x := by
  change ((if permit t x then Except.ok () else Except.error (13 : UInt64)) >>=
      fun _ => Except.ok (x.state + x.amount)) = outcome t x
  unfold outcome
  cases permit t x <;> rfl

def readInput : Query (Fin 2) 9 Input := do
    Query.check ((← ixLen) == 9) Err.invalidInstructionData
    let old ← Query.word 0 0
    let amount ← argAt 0
    let version ← argByteAt 8
    return ⟨old, amount, version⟩

theorem inputBounded (x : Inputs (Fin 2)) (size : 9 ≤ x.ix.size)
    (fits : Query.Fits x 0 0 8) : readInput.bounded x := by
  exact ⟨trivial, fun _ _ => ⟨trivial, fun _ _ => ⟨fits, fun _ _ =>
    ⟨Nat.le_trans (by decide : 0 + 8 ≤ 9) size, fun _ _ =>
      ⟨size, fun _ _ => trivial⟩⟩⟩⟩⟩

def decoded (x : Inputs (Fin 2)) : Input :=
  ⟨byteArrayReadU64 (x.acct 0).data 0, byteArrayReadU64 x.ix 0, byteArrayRead x.ix 8⟩

theorem decoding (x : Inputs (Fin 2)) (h : x.ix.size = 9) :
    readInput.eval x = .ok (decoded x) := by
  simp only [readInput, Bind.bind, Query.bind, Pure.pure, Query.pure, ixLen, Query.check,
    Query.word, argAt, argByteAt, h]
  rfl

def evaluate (t : UInt64) (x : Inputs (Fin 2)) : Except UInt64 UInt64 := do
  let v ← readInput.eval x
  (applyDelta t v).eval

theorem decodedDifference (x : Inputs (Fin 2)) (size : x.ix.size = 9) :
    evaluate 0 x ≠ evaluate 1 x ↔ byteArrayRead x.ix 8 = 2 ∧ byteArrayReadU64 x.ix 0 = 1 := by
  unfold evaluate
  rw [decoding x size]
  change (applyDelta 0 (decoded x)).eval ≠ (applyDelta 1 (decoded x)).eval ↔ _
  rw [scalarMatches,scalarMatches]
  exact exactDifference (decoded x)
end Mycelium.Counter
