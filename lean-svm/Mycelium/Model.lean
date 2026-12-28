import Std
set_option autoImplicit false
namespace Mycelium.Counter

/-- A decoded call. State is the 8-byte value at offset 0.
    This model specifies wrapping addition. It is independent of the Rootbit compiler. -/
structure Input where
  state : UInt64
  amount : UInt64
  version : UInt8

def permit (threshold : UInt64) (x : Input) : Bool :=
  decide (x.version = 2 ∧ x.amount > threshold)

def outcome (threshold : UInt64) (x : Input) : Except UInt64 UInt64 :=
  if permit threshold x then .ok (x.state + x.amount) else .error 13

def postValue (threshold : UInt64) (x : Input) : UInt64 :=
  match outcome threshold x with
  | .ok value => value
  | .error _ => x.state

theorem exactDifference (x : Input) :
    outcome 0 x ≠ outcome 1 x ↔ x.version = 2 ∧ x.amount = 1 := by
  simp only [outcome, permit, decide_eq_true_eq]
  by_cases hv : x.version = 2
  · simp only [hv, true_and, GT.gt, UInt64.lt_iff_toNat_lt, UInt64.toNat_ofNat]
    rw [← UInt64.toNat_inj (a := x.amount) (b := 1)]
    change ((if 0 < x.amount.toNat then Except.ok (x.state + x.amount) else Except.error (13 : UInt64)) ≠
      (if 1 < x.amount.toNat then Except.ok (x.state + x.amount) else Except.error (13 : UInt64))) ↔ x.amount.toNat = 1
    split <;> split <;> simp only [ne_eq, not_true_eq_false, reduceCtorEq, not_false_eq_true, true_iff, false_iff] <;> omega
  · simp [hv]

theorem sameOnAcceptance (x : Input) (h : x.version = 2 ∧ x.amount > 1) :
    outcome 0 x = .ok (x.state + x.amount) ∧ outcome 1 x = .ok (x.state + x.amount) := by
  simp only [outcome, permit, decide_eq_true_eq]
  have h0 : x.version = 2 ∧ x.amount > 0 :=
    ⟨h.1, by
      have h1 := UInt64.lt_iff_toNat_lt.mp h.2
      apply UInt64.lt_iff_toNat_lt.mpr
      exact Nat.lt_trans (by decide : (0 : UInt64).toNat < (1 : UInt64).toNat) h1⟩
  simp [h.1, h.2, h0.2]

theorem rejectedValue (t : UInt64) (x : Input) (h : outcome t x = .error 13) :
    postValue t x = x.state := by
  simp only [postValue, h]

theorem oneWitness (s : UInt64) :
    outcome 0 ⟨s,1,2⟩ = .ok (s+1) ∧ outcome 1 ⟨s,1,2⟩ = .error 13 := by
  exact ⟨rfl,rfl⟩

end Mycelium.Counter
