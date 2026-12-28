
-- Mycelium v0.20 preview. Accounting only. No second signer or VM execution.
namespace Mycelium.Vault.TwoHolder

-- After the first holder exits, assume exactly one remaining holder owns all
-- outstanding shares. Keep the first credit separate when changing the view.
def settle (s : Ledger) : Option (Nat × Nat) := do
  if s.balance ≠ 0 then none else
    let t ← step ⟨s.assets, s.supply, s.supply, 0⟩ true .redeem s.supply
    if t.assets = 0 ∧ t.supply = 0 ∧ t.balance = 0 then
      some (s.paid, t.paid)
    else none

theorem last_holder (s : Ledger) (hb : s.balance = 0) (ha : 0 < s.assets)
    (hs : 0 < s.supply) (hac : s.assets + s.paid ≤ cap) (hsc : s.supply ≤ cap) :
    settle s = some (s.paid, s.assets) := by
  have h : s.supply * s.assets / s.supply = s.assets := Nat.mul_div_cancel_left _ hs
  have hcap : s.assets ≤ cap := by omega
  simp [settle, hb, step, quote, valid, h, ha, hs, hcap, hsc, applyQuote]

-- Each first-holder closure must succeed. A zero balance cannot be redeemed.
def exitBoth (s : Ledger) (useFloor : Bool) (n : Nat) : Option (Nat × Nat) :=
  (if useFloor then floorStep s true n else step s true .withdraw n).bind fun t =>
    (closePosition t).bind settle

theorem settlement_total (s : Ledger) (a b : Nat)
    (h : settle s = some (a,b)) : a + b = s.assets + s.paid := by
  unfold settle at h
  split at h
  · contradiction
  · cases e : step ⟨s.assets, s.supply, s.supply, 0⟩ true .redeem s.supply with
    | none => simp [e] at h
    | some t =>
      have hc := (conservation _ _ _ _ _ e).1
      simp only [e, Option.bind_eq_bind, Option.bind] at h
      split at h
      · simp only [Option.some.injEq, Prod.mk.injEq] at h
        simp only [Nat.add_zero] at hc
        omega
      · contradiction

theorem full_exit_total (s : Ledger) (f : Bool) (n a b : Nat)
    (h : exitBoth s f n = some (a,b)) : a + b = s.assets + s.paid := by
  unfold exitBoth at h
  cases e : (if f then floorStep s true n else step s true .withdraw n) with
  | none => simp [e] at h
  | some t =>
    have first : t.assets + t.paid = s.assets + s.paid := by
      split at e
      · unfold floorStep at e
        dsimp only at e
        split at e
        · cases e
          rename_i hv
          simp only [valid] at hv
          simp only [applyQuote]
          omega
        · contradiction
      · exact (conservation _ _ _ _ _ e).1
    cases g : closePosition t with
    | none => simp [e, g] at h
    | some u =>
      have second := (conservation t u true .redeem t.balance g).1
      have final : settle u = some (a,b) := by simpa [e, g] using h
      exact (settlement_total _ _ _ final).trans (second.trans first)

theorem credit_shift (s : Ledger) (n a b c d : Nat)
    (h : exitBoth s false n = some (a,b)) (k : exitBoth s true n = some (c,d)) :
    a < c ↔ d < b := by
  have ref := full_exit_total _ _ _ _ _ h
  have candidate := full_exit_total _ _ _ _ _ k
  omega

theorem example_exit :
    let s : Ledger := ⟨10,6,4,0⟩
    exitBoth s false 3 = some (6,4) ∧ exitBoth s true 3 = some (7,3) := by decide

end Mycelium.Vault.TwoHolder

#print axioms Mycelium.Vault.TwoHolder.last_holder
#print axioms Mycelium.Vault.TwoHolder.settlement_total
#print axioms Mycelium.Vault.TwoHolder.full_exit_total
#print axioms Mycelium.Vault.TwoHolder.credit_shift
#print axioms Mycelium.Vault.TwoHolder.example_exit
