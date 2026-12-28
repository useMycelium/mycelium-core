import Std

set_option autoImplicit false
namespace Mycelium.Vault

-- The ledger uses raw units. The authority flag represents all account checks.
structure Ledger where
  assets : Nat
  supply : Nat
  balance : Nat
  paid : Nat
  deriving DecidableEq, Repr

def cap : Nat := 4294967295

def ceilDiv (n d : Nat) := (n + d - 1) / d

theorem ceil_le_iff (n d k : Nat) (hd : 0 < d) :
    ceilDiv n d ≤ k ↔ n ≤ k * d := by
  unfold ceilDiv
  rw [← Nat.lt_succ_iff]
  rw [Nat.div_lt_iff_lt_mul hd, Nat.succ_mul]
  omega

theorem ceil_covers (n d : Nat) (hd : 0 < d) :
    n ≤ ceilDiv n d * d :=
  (ceil_le_iff n d _ hd).mp (Nat.le_refl _)

theorem rounding_gap (n d : Nat) (hd : 0 < d) :
    ceilDiv n d = n / d + (if n % d = 0 then 0 else 1) := by
  have e := Nat.div_add_mod n d
  have m := Nat.mod_lt n hd
  have l := ceil_covers n d hd
  rw [Nat.mul_comm] at e
  split
  · have upper := (ceil_le_iff n d (n / d) hd).mpr (by omega)
    have lower := Nat.le_of_mul_le_mul_left (show d * (n / d) ≤ d * ceilDiv n d by rw [Nat.mul_comm d, Nat.mul_comm d]; omega) hd
    omega
  · have upper := (ceil_le_iff n d (n / d + 1) hd).mpr (by rw [Nat.add_mul, Nat.one_mul]; omega)
    have lower := (not_congr (ceil_le_iff n d (n / d) hd)).mpr (by omega)
    omega

theorem floor_shortfall (n d : Nat) (hd : 0 < d) :
    (n / d) * d < n ↔ n % d ≠ 0 := by
  have h := Nat.div_add_mod n d
  rw [Nat.mul_comm] at h
  have := Nat.mod_lt n hd
  omega

-- Bound the widest intermediate, including the addition before subtracting 1.
theorem intermediate_fits (x y z : Nat) (hx : x ≤ cap) (hy : y ≤ cap) (hz : z ≤ cap) :
    x * y + z < 2^64 := by
  have h := Nat.add_le_add (Nat.mul_le_mul hx hy) hz
  exact Nat.lt_of_le_of_lt h (by decide)

inductive Op where
  | withdraw
  | redeem
  deriving DecidableEq

structure Quote where
  burn : Nat
  payout : Nat
  deriving DecidableEq, Repr

def quote (s : Ledger) (op : Op) (n : Nat) : Quote :=
  match op with
  | .withdraw => ⟨ceilDiv (n * s.supply) s.assets, n⟩
  | .redeem => ⟨n, n * s.assets / s.supply⟩

def valid (s : Ledger) (auth : Bool) (q : Quote) : Prop :=
  auth = true ∧ 0 < s.assets ∧ 0 < s.supply ∧ s.assets + s.paid ≤ cap ∧
  s.supply ≤ cap ∧ s.balance ≤ s.supply ∧ 0 < q.burn ∧ q.burn ≤ s.balance ∧
  0 < q.payout ∧ q.payout ≤ s.assets ∧ (q.burn = s.supply → q.payout = s.assets)

instance (s : Ledger) (auth : Bool) (q : Quote) : Decidable (valid s auth q) := by
  unfold valid
  infer_instance

def applyQuote (s : Ledger) (q : Quote) : Ledger :=
  ⟨s.assets - q.payout, s.supply - q.burn, s.balance - q.burn, s.paid + q.payout⟩

def step (s : Ledger) (auth : Bool) (op : Op) (n : Nat) : Option Ledger :=
  let q := quote s op n
  if valid s auth q then some (applyQuote s q) else none

theorem accepted (s t : Ledger) (auth : Bool) (op : Op) (n : Nat)
    (h : step s auth op n = some t) :
    valid s auth (quote s op n) ∧ t = applyQuote s (quote s op n) := by
  simp only [step] at h
  split at h
  · exact ⟨by assumption, (Option.some.inj h).symm⟩
  · contradiction

theorem no_authority (s : Ledger) (op : Op) (n : Nat) :
    step s false op n = none := by simp [step,valid]

def post (s : Ledger) (auth : Bool) (op : Op) (n : Nat) :=
  (step s auth op n).getD s

theorem rejected_unchanged (s : Ledger) (auth : Bool) (op : Op) (n : Nat)
    (h : ¬ valid s auth (quote s op n)) : post s auth op n = s := by
  simp [post,step,h]

theorem conservation (s t : Ledger) (auth : Bool) (op : Op) (n : Nat)
    (h : step s auth op n = some t) :
    t.assets + t.paid = s.assets + s.paid ∧
    t.supply + (quote s op n).burn = s.supply ∧
    t.balance + (quote s op n).burn = s.balance ∧ t.balance ≤ t.supply := by
  obtain ⟨v,rfl⟩ := accepted s t auth op n h
  unfold valid at v
  simp only [applyQuote]
  omega

theorem no_orphaned_assets (s t : Ledger) (auth : Bool) (op : Op) (n : Nat)
    (h : step s auth op n = some t) (zero : t.supply = 0) : t.assets = 0 := by
  obtain ⟨v,rfl⟩ := accepted s t auth op n h
  unfold valid at v
  simp only [applyQuote] at *
  omega

-- Cross multiplication avoids loss of precision, even when the vault closes.
theorem backing_preserved (s t : Ledger) (auth : Bool) (op : Op) (n : Nat)
    (h : step s auth op n = some t) :
    s.assets * t.supply ≤ t.assets * s.supply := by
  obtain ⟨v,rfl⟩ := accepted s t auth op n h
  have cover : (quote s op n).payout * s.supply ≤ s.assets * (quote s op n).burn := by
    cases op with
    | withdraw =>
      simp only [quote]
      rw [Nat.mul_comm s.assets]
      exact ceil_covers _ _ v.2.1
    | redeem =>
      simp only [quote]
      rw [Nat.mul_comm s.assets, Nat.mul_comm _ s.supply]
      exact Nat.mul_div_le _ _
  simp only [applyQuote, Nat.mul_sub_left_distrib, Nat.mul_sub_right_distrib]
  exact Nat.sub_le_sub_left cover _

theorem witness :
    step ⟨10,6,4,0⟩ true .withdraw 3 = some ⟨7,4,2,3⟩ ∧
    step ⟨10,6,1,0⟩ true .withdraw 3 = none ∧
    3 * 6 / 10 = 1 ∧ 7 * 6 < 10 * 5 := by decide

-- The deliberate mutation affects only exact-asset withdrawals.
def floorStep (s : Ledger) (auth : Bool) (n : Nat) : Option Ledger :=
  let q := Quote.mk (n * s.supply / s.assets) n
  if valid s auth q then some (applyQuote s q) else none

theorem different_burn_iff (s : Ledger) (n : Nat) (ha : 0 < s.assets) :
    (quote s .withdraw n).burn ≠ n * s.supply / s.assets ↔ n * s.supply % s.assets ≠ 0 := by
  simp only [quote, rounding_gap _ _ ha]
  split <;> omega

theorem redeem_maximal (s : Ledger) (n : Nat) (hs : 0 < s.supply) :
    let q := quote s .redeem n
    q.payout * s.supply ≤ n * s.assets ∧ n * s.assets < (q.payout + 1) * s.supply := by
  simp only [quote]
  exact ⟨(Nat.le_div_iff_mul_le hs).mp (Nat.le_refl _),
    (Nat.div_lt_iff_lt_mul hs).mp (Nat.lt_succ_self _)⟩

def closePosition (s : Ledger) := step s true .redeem s.balance

theorem later_payout :
    let s : Ledger := ⟨10,6,4,0⟩
    (step s true .withdraw 3).bind closePosition = some ⟨4,2,0,6⟩ ∧
    (floorStep s true 3).bind closePosition = some ⟨3,2,0,7⟩ := by decide

-- A smaller burn can also change which requests pass the balance guard.
theorem insufficient_shares :
    let s : Ledger := ⟨10,6,1,0⟩
    step s true .withdraw 3 = none ∧ floorStep s true 3 = some ⟨7,5,0,3⟩ := by decide

end Mycelium.Vault

#print axioms Mycelium.Vault.ceil_le_iff
#print axioms Mycelium.Vault.ceil_covers
#print axioms Mycelium.Vault.rounding_gap
#print axioms Mycelium.Vault.floor_shortfall
#print axioms Mycelium.Vault.intermediate_fits
#print axioms Mycelium.Vault.accepted
#print axioms Mycelium.Vault.no_authority
#print axioms Mycelium.Vault.rejected_unchanged
#print axioms Mycelium.Vault.conservation
#print axioms Mycelium.Vault.no_orphaned_assets
#print axioms Mycelium.Vault.backing_preserved
#print axioms Mycelium.Vault.witness
#print axioms Mycelium.Vault.different_burn_iff
#print axioms Mycelium.Vault.redeem_maximal
#print axioms Mycelium.Vault.later_payout
#print axioms Mycelium.Vault.insufficient_shares
