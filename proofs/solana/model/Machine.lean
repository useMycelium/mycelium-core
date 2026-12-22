import Std.Tactic.BVDecide

/- Restricted symbolic sBPF interpreter for the one-account fixture.
   Each code element is an unsigned 8-byte little-endian instruction slot.
   Branches are followed symbolically. Unknown operations and memory fault.
   Code extraction, the ABI and this restricted semantics are trust boundaries. -/
set_option maxRecDepth 8192
set_option maxHeartbeats 6000000
namespace Mycelium

abbrev W := BitVec 64
inductive Atom where
  | lit (n : Nat)
  | arg (i : Nat)
  deriving Repr

inductive Cell where
  | word (a : Atom)
  | input (byteOffset : Nat)
  | owner (limb : Nat)
  | frame
  | unset

inductive Cmp where
  | eq | ne | gt | ge | lt | le
  deriving Repr

inductive Tree where
  | fault
  | done (rc : Atom) (write : Option Atom)
  | test (c : Cmp) (a b : Atom) (yes no : Tree)
  deriving Repr

structure State where
  reg : Nat → Cell
  stack : Nat → Cell
  write : Option Atom

def init : State :=
  ⟨fun i => if i = 1 then .input 0 else if i = 10 then .frame else .unset,
   fun _ => .unset, none⟩

def put (s : State) (r : Nat) (x : Cell) : State :=
  {s with reg := fun i => if i = r then x else s.reg i}

def loadInput (pos : Nat) (byte : Bool) : Cell :=
  if byte then
    if pos = 9 ∨ pos = 10 then .word (.lit 1) else .unset
  else match pos with
  | 0 => .word (.lit 1)
  | 88 => .word (.lit 8)
  | 10352 => .word (.lit 32)
  | 48 | 10392 => .owner 0
  | 56 | 10400 => .owner 1
  | 64 | 10408 => .owner 2
  | 72 | 10416 => .owner 3
  | 10360 => .word (.arg 0)
  | 10368 => .word (.arg 1)
  | 10376 => .word (.arg 2)
  | 10384 => .word (.arg 3)
  | _ => .unset

def load (s : State) (src off : Nat) (byte : Bool) : Cell :=
  match s.reg src with
  | .input p => if off < 32768 then loadInput (p + off) byte else .unset
  | .frame => if !byte && off >= 61440 && off <= 65528 && off % 8 == 0
              then s.stack (65536 - off) else .unset
  | _ => .unset

def compareW (c : Cmp) (a b : W) : Bool :=
  match c with
  | .eq => a == b
  | .ne => !(a == b)
  | .lt => decide (a < b)
  | .le => decide (a ≤ b)
  | .gt => decide (b < a)
  | .ge => decide (b ≤ a)

def branch (c : Cmp) (x y : Cell) (t f : Unit → Tree) : Tree :=
  match x, y with
  | .word (.lit a), .word (.lit b) =>
    if compareW c (BitVec.ofNat 64 a) (BitVec.ofNat 64 b) then t () else f ()
  | .word a, .word b => .test c a b (t ()) (f ())
  | .owner i, .owner j =>
    if i = j then match c with
      | .eq => t ()
      | .ne => f ()
      | _ => .fault
    else .fault
  | _, _ => .fault

abbrev Code := Nat → Nat

def run (code : Code) : Nat → Nat → State → Tree
  | 0, _, _ => .fault
  | n+1, pc, s =>
    let ins := code pc
    let op := ins % 256
    let d := ins / 256 % 16
    let r := ins / 4096 % 16
    let off := ins / 65536 % 65536
    let k := ins / 4294967296
    let next := fun state => run code n (pc+1) state
    let skip := fun _ : Unit => if off < 32768 then run code n (pc+1+off) s else .fault
    let fall := fun _ : Unit => next s
    let imm := Cell.word (.lit k)
    if d > 10 ∨ r > 10 ∨ k >= 2147483648 then .fault else
    match op with
    | 0x79 | 0x71 =>
      if d = 10 ∨ k ≠ 0 then .fault else
      match load s r off (op == 0x71) with
      | .unset => .fault
      | v => next (put s d v)
    | 0x7b =>
      if k ≠ 0 then .fault else
      match s.reg d, s.reg r with
      | .frame, .word a =>
        if off ≥ 61440 ∧ off ≤ 65528 ∧ off % 8 = 0 then
          next {s with stack := fun i => if i = 65536 - off then .word a else s.stack i}
        else .fault
      | .input p, .word a =>
        if p + off = 96 ∧ s.write.isNone then next {s with write := some a} else .fault
      | _, _ => .fault
    | 0x18 =>
      if d ≠ 10 ∧ r = 0 ∧ off = 0 ∧ code (pc+1) = 0x400000000 then
        run code n (pc+2) (put s d (.input k))
      else .fault
    | 0xb7 => if d ≠ 10 ∧ r = 0 ∧ off = 0 then next (put s d imm) else .fault
    | 0x95 =>
      if ins ≠ 0x95 then .fault else
      match s.reg 0 with
      | .word ret => .done ret s.write
      | _ => .fault
    | 0x05 => if d = 0 ∧ r = 0 ∧ k = 0 then skip () else .fault
    | 0x15 | 0x55 | 0xb5 =>
      if r ≠ 0 then .fault else
      branch (if op = 0x15 then .eq else if op = 0x55 then .ne else .le)
        (s.reg d) imm skip fall
    | 0x1d | 0x5d | 0x2d | 0x3d | 0xad | 0xbd =>
      if k ≠ 0 then .fault else
      let c := match op with
        | 0x1d => Cmp.eq
        | 0x5d => Cmp.ne
        | 0x2d => Cmp.gt
        | 0x3d => Cmp.ge
        | 0xad => Cmp.lt
        | _ => Cmp.le
      branch c (s.reg d) (s.reg r) skip fall
    | _ => .fault

def atom (a b c d : W) : Atom → W
  | .lit n => BitVec.ofNat 64 n
  | .arg i => match i with
    | 0 => a
    | 1 => b
    | 2 => c
    | _ => d

abbrev Result := Option (W × Option W)
def observe (a b c d : W) : Tree → Result
  | .fault => none
  | .done rc out => some (atom a b c d rc, out.map (atom a b c d))
  | .test cmp x y yes no =>
    if compareW cmp (atom a b c d x) (atom a b c d y)
    then observe a b c d yes else observe a b c d no

def execute (code : Code) (a b c d : W) : Result :=
  observe a b c d (run code 128 0 init)

def reject : Result := some (200, none)
def pay (v : W) : Result := some (0, some v)

def limitsPolicy (cap debit floorVal credit : W) : Result :=
  if 0 < debit ∧ debit ≤ cap ∧ 0 < floorVal ∧ floorVal ≤ credit then pay credit
  else reject

def exitPolicy (full : Bool) (q available balance paused : W) : Result :=
  if 0 < q ∧ q ≤ balance ∧ paused = 0 then
    if q ≤ available then pay q else pay (if full then 0 else available)
  else reject

def partialPolicy := exitPolicy false
def wholePolicy := exitPolicy true
