
/-- For every 4-tuple the two limit programs give identical status and write. -/
theorem limitsAgree (cap debit floorVal credit : W) :
    execute limitsrootbit cap debit floorVal credit =
    execute limitsrattle cap debit floorVal credit := by
  rw [limitsrootbitCorrect, limitsrattleCorrect]

theorem partialAgree (q a b p : W) :
    execute partialrootbit q a b p = execute partialrattle q a b p := by
  rw [partialrootbitCorrect, partialrattleCorrect]

theorem wholeAgree (q a b p : W) :
    execute wholerootbit q a b p = execute wholerattle q a b p := by
  rw [wholerootbitCorrect, wholerattleCorrect]

def affected (q a b p : W) : Prop := p = 0 ∧ 0 < a ∧ a < q ∧ q ≤ b

theorem rootbitExactChange (q a b p : W) :
    execute partialrootbit q a b p ≠ execute wholerootbit q a b p ↔ affected q a b p := by
  rw [partialrootbitCorrect, wholerootbitCorrect]
  simp [partialPolicy, wholePolicy, exitPolicy, pay, reject, affected]
  repeat' split
  all_goals simp_all [BitVec.lt_def, BitVec.le_def, BitVec.toNat_eq] <;> omega

theorem rattleExactChange (q a b p : W) :
    execute partialrattle q a b p ≠ execute wholerattle q a b p ↔ affected q a b p := by
  rw [← partialAgree, ← wholeAgree]
  exact rootbitExactChange q a b p

/-- Both succeed inside the change region. The old rule writes the entire
    available amount and the new one writes exactly zero. -/
theorem bothSucceed (q a b p : W) (h : affected q a b p) :
    execute partialrootbit q a b p = pay a ∧
    execute partialrattle q a b p = pay a ∧
    execute wholerootbit q a b p = pay 0 ∧
    execute wholerattle q a b p = pay 0 := by
  have valid : 0 < q ∧ q ≤ b ∧ p = 0 := by unfold affected at h; simp only [BitVec.lt_def, BitVec.le_def, BitVec.toNat_eq] at *; omega
  have short : ¬ q ≤ a := by unfold affected at h; simp only [BitVec.lt_def, BitVec.le_def, BitVec.toNat_eq] at *; omega
  rw [← partialAgree, ← wholeAgree, partialrootbitCorrect, wholerootbitCorrect]
  simp only [partialPolicy, wholePolicy, exitPolicy, if_pos valid, if_neg short]
  simp

theorem smallestShortfall :
    execute partialrootbit 2 1 2 0 = pay 1 ∧
    execute wholerattle 2 1 2 0 = pay 0 := by
  rw [partialrootbitCorrect, wholerattleCorrect]
  decide

#print axioms limitsAgree
#print axioms partialAgree
#print axioms wholeAgree
#print axioms rootbitExactChange
#print axioms rattleExactChange
#print axioms bothSucceed
#print axioms smallestShortfall
end Mycelium
