
-- Diagnostics only. The universal proof never relies on this sample.
def showResult : Result → String
  | none => "unsupported execution"
  | some (rc, none) => s!"status {rc.toNat}, no write"
  | some (rc, some w) => s!"status {rc.toNat}, write {w.toNat}"

def witness (name : String) (code : Code) (policy : W → W → W → W → Result)
    (a b c d : W) : String :=
  let wanted := policy a b c d
  let got := execute code a b c d
  if wanted = got then "" else
    s!"{name} [{a.toNat}, {b.toNat}, {c.toNat}, {d.toNat}] expected {showResult wanted}, observed {showResult got}"
