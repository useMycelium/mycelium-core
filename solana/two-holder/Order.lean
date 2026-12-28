
namespace Mycelium.Vault.Pair

-- After withdrawal, let assets be the remaining assets and owned the
-- withdrawer's shares. If both redemption orders complete, whoever exits
-- last takes the residue after the first pro-rata payment.
theorem last_minus_first (assets supply owned : Nat)
    (hs : 0 < supply) (ho : owned ≤ supply) :
    assets - (supply - owned) * assets / supply =
      owned * assets / supply + (if owned * assets % supply = 0 then 0 else 1) := by
  rw [← rounding_gap _ _ hs]
  let other := (supply - owned) * assets / supply
  let mine := ceilDiv (owned * assets) supply
  have sum : (supply - owned) * assets + owned * assets = assets * supply := by
    rw [← Nat.add_mul, Nat.sub_add_cancel ho, Nat.mul_comm]
  have lo : other * supply ≤ (supply - owned) * assets :=
    (Nat.le_div_iff_mul_le hs).mp (Nat.le_refl _)
  have hi : (supply - owned) * assets < (other + 1) * supply :=
    (Nat.div_lt_iff_lt_mul hs).mp (Nat.lt_succ_self _)
  have cov : owned * assets ≤ mine * supply := ceil_covers _ _ hs
  have lower : assets < other + 1 + mine := by
    suffices assets * supply < (other + 1 + mine) * supply from Nat.lt_of_mul_lt_mul_right this
    rw [Nat.add_mul (other + 1)]
    omega
  have upper : mine ≤ assets - other := by
    apply (ceil_le_iff _ _ _ hs).mpr
    rw [Nat.mul_sub_right_distrib]
    omega
  change assets - other = mine
  omega

end Mycelium.Vault.Pair
#print axioms Mycelium.Vault.Pair.last_minus_first
