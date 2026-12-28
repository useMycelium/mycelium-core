import Std

namespace Mycelium.AuthorityDiff

-- With disjoint left-only, shared and right-only member classes,
-- a change toward the right must satisfy these two threshold tests.
def changed (oldK newK leftOnly shared rightOnly : Nat) : Prop :=
  leftOnly + shared < oldK ∧ newK ≤ rightOnly + shared

-- Taking new-only keys first uses the fewest possible shared keys.
theorem minimum_shared {oldK newK a b c fresh : Nat}
    (h : changed oldK newK a b c) (hc : c ≤ fresh) :
    newK - fresh ≤ b := by
  unfold changed at h
  omega

theorem witness_size (newK fresh : Nat) :
    min fresh newK + (newK - fresh) = newK := by omega

theorem no_smaller {oldK newK a b c outside : Nat}
    (h : changed oldK newK a b c) : newK ≤ a + b + c + outside := by
  unfold changed at h
  omega

-- The converse constructs a witness with no old-only members.
theorem exact_change (oldK newK common fresh lost : Nat) :
    (∃ a b c : Nat, a ≤ lost ∧ b ≤ common ∧ c ≤ fresh ∧ changed oldK newK a b c) ↔
    newK ≤ fresh + common ∧ newK - fresh < oldK := by
  constructor
  · rintro ⟨a,b,c,_,hb,hc,h⟩
    unfold changed at h
    omega
  · intro h
    refine ⟨0, newK - fresh, min fresh newK, ?_, ?_, ?_, ?_⟩
    · omega
    · omega
    · omega
    · unfold changed
      omega

end Mycelium.AuthorityDiff

#print axioms Mycelium.AuthorityDiff.minimum_shared
#print axioms Mycelium.AuthorityDiff.witness_size
#print axioms Mycelium.AuthorityDiff.no_smaller
#print axioms Mycelium.AuthorityDiff.exact_change
