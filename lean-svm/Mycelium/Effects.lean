import Mycelium.Query
set_option autoImplicit false
namespace Mycelium.Counter
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query

/-- Reference policy for two named slots. Signer flags are runtime inputs. -/
def authorized (x : Inputs (Fin 2)) : Bool :=
  x.signer 0 && x.signer 1 && x.writable 0 && x.key 0 != x.key 1 &&
  (x.acct 0).owner == x.pid && (x.acct 0).data.size == 8 && x.ix.size == 9

def writes (n : UInt64) : Writes := Writes.put 0 n Writes.nil

/-- Effects requested by the reference policy, before any runtime commit.
    Rejections produce an empty effect list. -/
def plan (t : UInt64) (x : Inputs (Fin 2)) : List (Fin 2 × UInt64 × UInt64) :=
  if authorized x then
    match evaluate t x with
    | .ok n => (writes n).words.map (fun pair => (0, pair))
    | .error _ => []
  else []

theorem rejectedWrites (t : UInt64) (x : Inputs (Fin 2)) (code : UInt64)
    (h : evaluate t x = .error code) : plan t x = [] := by
  simp [plan, h]

theorem missingSigner (t : UInt64) (x : Inputs (Fin 2))
    (h : x.signer 0 = false ∨ x.signer 1 = false) : plan t x = [] := by
  rcases h with h | h <;> simp [plan, authorized, h]

theorem singleWrite (t : UInt64) (x : Inputs (Fin 2)) (n : UInt64)
    (ok : authorized x = true) (h : evaluate t x = .ok n) :
    plan t x = [(0,0,n)] := by
  simp [plan, ok, h, writes, Writes.put, Writes.nil]

theorem writeBounds (t : UInt64) (x : Inputs (Fin 2))
    (a : Fin 2) (off n : UInt64) (h : (a,off,n) ∈ plan t x) :
    a = 0 ∧ off.toNat + 8 ≤ (x.acct a).data.size ∧ x.writable a = true ∧
    (x.acct a).owner = x.pid ∧ x.signer 0 = true ∧ x.signer 1 = true := by
  unfold plan at h
  split at h
  · rename_i good
    simp only [authorized, Bool.and_eq_true, beq_iff_eq] at good
    split at h
    · simp [writes, Writes.put, Writes.nil] at h
      obtain ⟨rfl, rfl, _⟩ := h
      obtain ⟨⟨⟨⟨⟨⟨s0,s1⟩,wr⟩,_⟩,own⟩,size⟩,_⟩ := good
      exact ⟨rfl, by rw [size]; decide, wr, own, s0, s1⟩
    · simp at h
  · simp at h

theorem planDifference (x : Inputs (Fin 2)) (ok : authorized x = true) :
    plan 0 x ≠ plan 1 x ↔ byteArrayRead x.ix 8 = 2 ∧ byteArrayReadU64 x.ix 0 = 1 := by
  have len : x.ix.size = 9 := by
    simp only [authorized, Bool.and_eq_true, beq_iff_eq] at ok
    exact ok.2
  have bridge (t : UInt64) : evaluate t x = outcome t (decoded x) := by
    unfold evaluate
    rw [decoding x len]
    exact scalarMatches t (decoded x)
  rw [← decodedDifference x len]
  simp only [plan, ok, ↓reduceIte, bridge]
  unfold outcome
  cases permit 0 (decoded x) <;> cases permit 1 (decoded x) <;> simp [writes,Writes.put,Writes.nil]

end Mycelium.Counter
