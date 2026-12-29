import Std
namespace Mycelium.Authority

structure Votes where
  a : Bool
  b : Bool
  c : Bool
  d : Bool

inductive Policy where
  | original | rotated | stale | lowered
  deriving DecidableEq, Repr
open Policy

def votes (p : Policy) (v : Votes) : Nat :=
  (if p = original then v.a else v.d).toNat + v.b.toNat + v.c.toNat

def approve (p : Policy) (v : Votes) : Bool :=
  decide (votes p v ≥ if p = lowered then 1 else 2)

def spend (p : Policy) (v : Votes) : Bool :=
  (if p = original ∨ p = stale then v.a else v.d) || v.c

def rotate (p : Policy) (v : Votes) : Option Policy :=
  if p = original ∧ approve p v then some rotated else none

-- Abstract atomic settlement. The signed replay separately tests runtime rollback.
def settle (p : Policy) (v : Votes) (guard : Policy → Bool) : Policy :=
  match rotate p v with
  | none => p
  | some q => if guard q then q else p

theorem rotation_iff (v : Votes) :
    rotate original v = some rotated ↔ 2 ≤ votes original v := by
  simp [rotate, approve]

theorem single_approval_rejected (v : Votes) (h : votes original v < 2) :
    rotate original v = none := by
  simp [rotate, approve, Nat.not_le.mpr h]

theorem cannot_rotate_twice (v : Votes) : rotate rotated v = none := by
  simp [rotate]

theorem old_vote_removed (a b c d : Bool) :
    approve rotated ⟨a,b,c,d⟩ = approve rotated ⟨false,b,c,d⟩ := by rfl

theorem old_spender_removed (a b c d : Bool) :
    spend rotated ⟨a,b,c,d⟩ = spend rotated ⟨false,b,c,d⟩ := by rfl

theorem unrelated_spender_kept (a b d : Bool) :
    spend rotated ⟨a,b,true,d⟩ = true := by simp [spend]

theorem stale_votes_match (v : Votes) :
    approve stale v = approve rotated v := by rfl

theorem stale_exact_gap (v : Votes) :
    spend stale v ≠ spend rotated v ↔ v.c = false ∧ v.a ≠ v.d := by
  rcases v with ⟨a,b,c,d⟩
  cases a <;> cases b <;> cases c <;> cases d <;> decide

theorem lowered_exact_gap (v : Votes) :
    approve lowered v ≠ approve rotated v ↔ votes rotated v = 1 := by
  rcases v with ⟨a,b,c,d⟩
  cases a <;> cases b <;> cases c <;> cases d <;> decide

theorem rollback (v : Votes) (g : Policy → Bool) (h : g rotated = false) :
    settle original v g = original := by
  cases ha : approve original v <;> simp [settle, rotate, ha, h]

theorem commit_pair (v : Votes) (g : Policy → Bool)
    (h : 2 ≤ votes original v) (ok : g rotated = true) :
    settle original v g = rotated := by
  simp [settle, (rotation_iff v).mpr h, ok]

theorem witness :
    approve original ⟨true,true,false,false⟩ = true ∧
    approve rotated ⟨true,true,false,false⟩ = false ∧
    spend stale ⟨true,false,false,false⟩ = true ∧
    spend rotated ⟨true,false,false,false⟩ = false := by decide

def decode (n : Nat) : Votes := ⟨n.testBit 0, n.testBit 1, n.testBit 2, n.testBit 3⟩
def table (p : Policy) : List (List Nat) :=
  (List.range 16).map fun n =>
    let v := decode n
    [(approve original v).toNat, (spend original v).toNat,
     (approve original v).toNat, (approve p v).toNat, (spend p v).toNat]

#eval [table rotated, table stale, table lowered]
end Mycelium.Authority
#print axioms Mycelium.Authority.rotation_iff
#print axioms Mycelium.Authority.single_approval_rejected
#print axioms Mycelium.Authority.cannot_rotate_twice
#print axioms Mycelium.Authority.old_vote_removed
#print axioms Mycelium.Authority.old_spender_removed
#print axioms Mycelium.Authority.unrelated_spender_kept
#print axioms Mycelium.Authority.stale_votes_match
#print axioms Mycelium.Authority.stale_exact_gap
#print axioms Mycelium.Authority.lowered_exact_gap
#print axioms Mycelium.Authority.rollback
#print axioms Mycelium.Authority.commit_pair
#print axioms Mycelium.Authority.witness
