import Mycelium.Effects
import LeanSVM.Verify.HandlerForm
import LeanSVM.Verify.DslAuto

set_option autoImplicit false
namespace Mycelium.Counter
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler

/-- State and reviewer are separate signers. Only the first account receives a write.
    The supported instruction is exactly nine bytes, little-endian amount followed by version. -/
def counter (threshold : UInt64) (_now : UInt64) : Handler 1 (Fin 2) 9 Input UInt64 where
  targets := fun _ => 0
  specs := [(0, { signer := true, writable := true, owner := .program,
                   minSize := 8, exactSize := some 8 }), (1, { signer := true })]
  distinct := [(0,1)]
  read := readInput
  compute := fun x _ => applyDelta threshold x
  fields := fun _ _ _ value => Writes.put 0 value Writes.nil
  event := fun _ _ value => ⟨1,value,0,0,0⟩

theorem writesSafe (threshold now : UInt64) :
    (counter threshold now).toUpdateN.Safe := by dsl_safe counter threshold now

theorem readsBounded (threshold now : UInt64) :
    (counter threshold now).toUpdateN.Bounded := by
  refine (counter threshold now).bounded ?wf (fun x len sat _ => ?read)
  case wf => dsl_each decide
  case read =>
    apply inputBounded x len
    apply fits_of_specs sat
    case mem => dsl_mem
    all_goals decide

theorem computeMatches (t now slot : UInt64) (x : Input) :
    ((counter t now).compute x slot).eval = outcome t x := by
  exact scalarMatches t x

theorem exactHandlerDifference (now slot : UInt64) (x : Input) :
    ((counter 0 now).compute x slot).eval ≠ ((counter 1 now).compute x slot).eval ↔
    x.version = 2 ∧ x.amount = 1 := by
  rw [computeMatches, computeMatches]
  exact exactDifference x

/-- The complete successful write set after a common, successful guarded decode. -/
theorem writesOnSuccess (t now slot : UInt64) (x : Input) (value : UInt64)
    (h : ((counter t now).compute x slot).eval = .ok value) :
    value = x.state + x.amount ∧
    (counter t now).targets 0 = 0 ∧
    ((counter t now).fields 0 x slot value).words = (Writes.put 0 (x.state + x.amount) Writes.nil).words := by
  rw [computeMatches] at h
  unfold outcome at h
  split at h
  · cases h
    exact ⟨rfl,rfl,rfl⟩
  · cases h

end Mycelium.Counter
