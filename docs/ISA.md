# The SS-8 instruction set

The SS-8 is the 8-bit CPU at the heart of Silicon Sandbox. It is small enough to understand
completely: two working registers, 256 bytes of address space, 256 I/O ports and 25
instructions (40 forms counting addressing modes). Everything below is the _default_
microcode; in the Microcode Lab you can change any instruction, or invent new ones, and the
assembler picks the changes up.

## Registers

| Register | Bits | Purpose                                                                                 |
| -------- | ---- | --------------------------------------------------------------------------------------- |
| `A`      | 8    | Accumulator: ALU results land here                                                      |
| `B`      | 8    | Second operand, and a pointer for `LDA [B]` / `STA [B]`                                 |
| `PC`     | 8    | Program counter: the address of the next byte to fetch (starts at `resetPc`, default 0) |
| `SP`     | 8    | Stack pointer: starts at `stackTop` (default `0xF0`); a push writes to `SP − 1`         |
| `IR`     | 8    | Instruction register: the opcode being executed                                         |
| `MAR`    | 8    | Memory address register: drives the address bus                                         |
| `OPR`    | 8    | Operand register: holds an immediate operand or a return address                        |
| `FLAGS`  | 3    | `Z` (result was zero), `C` (carry out / borrow), `N` (bit 7 of the result)              |

## How an instruction runs

Each rising clock edge runs one **micro-step**. A micro-step turns on a set of control
signals: at most one _driver_ puts a value on the CPU's internal bus, and any number of
_latches_ copy it. Every instruction starts with the same two-step **fetch**:

1. `PCO MARI`: the program counter goes to the memory address register.
2. `MEMO II PC+`: memory answers with the opcode, the instruction register latches it, and
   the PC counts on.

Then the instruction's own steps run until one of them says `END`. A step can be
conditional (`?Z`, `?NZ`, `?C`, `?NC`, `?N`, `?NN`): if the condition is false the step
does nothing, but still takes its clock cycle. That is why a conditional jump takes 4
cycles when it jumps and 5 when it doesn't.

Memory reads (`MEMO`) and writes (`MEMI`) use the address that was in `MAR` at the start of
the step, the way a real bus works. Slow devices can stretch a step with wait states.

**Interrupts** are taken between instructions, when an interrupt controller raises the
CPU's `INT` pin. The CPU runs the interrupt sequence `SP- | SPO MARI | PCO MEMI | VECO PCI
END`: it pushes the PC and jumps to the address the controller supplies. `HLT` halts the
CPU until reset or an interrupt arrives. There is no automatic `FLAGS` save: push and pop
`F` in the handler if it changes flags.

## Instructions

`n` is an 8-bit number, `a` an address, `p` a port. Cycles include the 2-cycle fetch and
assume memory without wait states.

| Opcode | Instruction | Bytes | Cycles | Flags | What it does                                            |
| ------ | ----------- | ----- | ------ | ----- | ------------------------------------------------------- |
| `0x00` | `NOP`       | 1     | 3      | –     | Do nothing for one instruction.                         |
| `0x01` | `HLT`       | 1     | 3      | –     | Halt: stop until reset or an interrupt.                 |
| `0x10` | `LDI n`     | 2     | 4      | –     | Load the number n into A.                               |
| `0x11` | `LDA a`     | 2     | 5      | –     | Load A from memory address a.                           |
| `0x12` | `LDA [B]`   | 1     | 4      | –     | Load A from the address held in B.                      |
| `0x13` | `LDA B`     | 1     | 3      | –     | Copy B into A.                                          |
| `0x14` | `LDB a`     | 2     | 5      | –     | Load B from memory address a.                           |
| `0x15` | `LDB #n`    | 2     | 4      | –     | Load the number n into B.                               |
| `0x16` | `LDB A`     | 1     | 3      | –     | Copy A into B.                                          |
| `0x17` | `STA a`     | 2     | 5      | –     | Store A at memory address a.                            |
| `0x18` | `STA [B]`   | 1     | 4      | –     | Store A at the address held in B.                       |
| `0x20` | `ADD B`     | 1     | 3      | Z C N | A = A + B.                                              |
| `0x21` | `ADD #n`    | 2     | 5      | Z C N | A = A + n.                                              |
| `0x22` | `SUB B`     | 1     | 3      | Z C N | A = A − B (C = borrow).                                 |
| `0x23` | `SUB #n`    | 2     | 5      | Z C N | A = A − n (C = borrow).                                 |
| `0x24` | `AND B`     | 1     | 3      | Z N   | A = A AND B (bitwise).                                  |
| `0x25` | `AND #n`    | 2     | 5      | Z N   | A = A AND n (bitwise).                                  |
| `0x26` | `OR B`      | 1     | 3      | Z N   | A = A OR B (bitwise).                                   |
| `0x27` | `OR #n`     | 2     | 5      | Z N   | A = A OR n (bitwise).                                   |
| `0x28` | `XOR B`     | 1     | 3      | Z N   | A = A XOR B (bitwise).                                  |
| `0x29` | `XOR #n`    | 2     | 5      | Z N   | A = A XOR n (bitwise).                                  |
| `0x2A` | `CMP B`     | 1     | 3      | Z C N | Compare A with B: set flags from A − B, keep A.         |
| `0x2B` | `CMP #n`    | 2     | 5      | Z C N | Compare A with n: set flags from A − n, keep A.         |
| `0x2C` | `NOT`       | 1     | 3      | Z N   | A = NOT A (flip every bit).                             |
| `0x2D` | `SHL`       | 1     | 3      | Z C N | Shift A left one bit (C = bit 7).                       |
| `0x2E` | `SHR`       | 1     | 3      | Z C N | Shift A right one bit (C = bit 0).                      |
| `0x40` | `JMP a`     | 2     | 4      | –     | Jump to address a.                                      |
| `0x41` | `JZ a`      | 2     | 4–5    | –     | Jump to a if Z is set (last result was zero).           |
| `0x42` | `JNZ a`     | 2     | 4–5    | –     | Jump to a if Z is clear (last result was not zero).     |
| `0x43` | `JC a`      | 2     | 4–5    | –     | Jump to a if C is set (carry, or borrow after SUB/CMP). |
| `0x44` | `CALL a`    | 2     | 7      | –     | Push the return address, then jump to a.                |
| `0x45` | `RET`       | 1     | 4      | –     | Return: pop the return address into PC.                 |
| `0x50` | `PUSH A`    | 1     | 5      | –     | Push A onto the stack.                                  |
| `0x51` | `PUSH B`    | 1     | 5      | –     | Push B onto the stack.                                  |
| `0x52` | `PUSH F`    | 1     | 5      | –     | Push FLAGS onto the stack.                              |
| `0x53` | `POP A`     | 1     | 4      | –     | Pop the top of the stack into A.                        |
| `0x54` | `POP B`     | 1     | 4      | –     | Pop the top of the stack into B.                        |
| `0x55` | `POP F`     | 1     | 4      | Z C N | Pop the top of the stack into FLAGS.                    |
| `0x60` | `IN p`      | 2     | 5      | –     | Read I/O port p into A.                                 |
| `0x61` | `OUT p`     | 2     | 5      | –     | Write A to I/O port p.                                  |

### Micro-steps

| Instruction | Steps (after fetch)                                                   |
| ----------- | --------------------------------------------------------------------- |
| `NOP`       | `END`                                                                 |
| `HLT`       | `HLT END`                                                             |
| `LDI n`     | `PCO MARI \| MEMO AI PC+ END`                                         |
| `LDA a`     | `PCO MARI \| MEMO MARI PC+ \| MEMO AI END`                            |
| `LDA [B]`   | `BO MARI \| MEMO AI END`                                              |
| `LDA B`     | `BO AI END`                                                           |
| `LDB a`     | `PCO MARI \| MEMO MARI PC+ \| MEMO BI END`                            |
| `LDB #n`    | `PCO MARI \| MEMO BI PC+ END`                                         |
| `LDB A`     | `AO BI END`                                                           |
| `STA a`     | `PCO MARI \| MEMO MARI PC+ \| AO MEMI END`                            |
| `STA [B]`   | `BO MARI \| AO MEMI END`                                              |
| `ADD B`     | `ALUO AI FU ALU=ADD SRC=B END`                                        |
| `ADD #n`    | `PCO MARI \| MEMO OPI PC+ \| ALUO AI FU ALU=ADD SRC=OPR END`          |
| `SUB B`     | `ALUO AI FU ALU=SUB SRC=B END`                                        |
| `SUB #n`    | `PCO MARI \| MEMO OPI PC+ \| ALUO AI FU ALU=SUB SRC=OPR END`          |
| `AND B`     | `ALUO AI FU ALU=AND SRC=B END`                                        |
| `AND #n`    | `PCO MARI \| MEMO OPI PC+ \| ALUO AI FU ALU=AND SRC=OPR END`          |
| `OR B`      | `ALUO AI FU ALU=OR SRC=B END`                                         |
| `OR #n`     | `PCO MARI \| MEMO OPI PC+ \| ALUO AI FU ALU=OR SRC=OPR END`           |
| `XOR B`     | `ALUO AI FU ALU=XOR SRC=B END`                                        |
| `XOR #n`    | `PCO MARI \| MEMO OPI PC+ \| ALUO AI FU ALU=XOR SRC=OPR END`          |
| `CMP B`     | `FU ALU=SUB SRC=B END`                                                |
| `CMP #n`    | `PCO MARI \| MEMO OPI PC+ \| FU ALU=SUB SRC=OPR END`                  |
| `NOT`       | `ALUO AI FU ALU=NOT END`                                              |
| `SHL`       | `ALUO AI FU ALU=SHL END`                                              |
| `SHR`       | `ALUO AI FU ALU=SHR END`                                              |
| `JMP a`     | `PCO MARI \| MEMO PCI END`                                            |
| `JZ a`      | `PCO MARI \| ?Z MEMO PCI END \| PC+ END`                              |
| `JNZ a`     | `PCO MARI \| ?NZ MEMO PCI END \| PC+ END`                             |
| `JC a`      | `PCO MARI \| ?C MEMO PCI END \| PC+ END`                              |
| `CALL a`    | `PCO MARI \| MEMO OPI PC+ SP- \| SPO MARI \| PCO MEMI \| OPO PCI END` |
| `RET`       | `SPO MARI \| MEMO PCI SP+ END`                                        |
| `PUSH A`    | `SP- \| SPO MARI \| AO MEMI END`                                      |
| `PUSH B`    | `SP- \| SPO MARI \| BO MEMI END`                                      |
| `PUSH F`    | `SP- \| SPO MARI \| FO MEMI END`                                      |
| `POP A`     | `SPO MARI \| MEMO AI SP+ END`                                         |
| `POP B`     | `SPO MARI \| MEMO BI SP+ END`                                         |
| `POP F`     | `SPO MARI \| MEMO FI SP+ END`                                         |
| `IN p`      | `PCO MARI \| MEMO MARI PC+ \| IOO AI END`                             |
| `OUT p`     | `PCO MARI \| MEMO MARI PC+ \| AO IOI END`                             |

fetch: `PCO MARI | MEMO II PC+`
interrupt: `SP- | SPO MARI | PCO MEMI | VECO PCI END`

### Signals

| Signal | Meaning                                                                                |
| ------ | -------------------------------------------------------------------------------------- |
| `AO`   | A drives the bus                                                                       |
| `BO`   | B drives the bus                                                                       |
| `PCO`  | PC (program counter) drives the bus                                                    |
| `SPO`  | SP (stack pointer) drives the bus                                                      |
| `OPO`  | OPR (operand register) drives the bus                                                  |
| `FO`   | FLAGS drive the bus                                                                    |
| `ALUO` | The ALU result drives the bus                                                          |
| `MEMO` | Memory read: the device at address MAR puts a byte on the data bus (RD)                |
| `IOO`  | I/O read: the device at port MAR puts a byte on the data bus (RD + IO)                 |
| `VECO` | Interrupt acknowledge: the interrupt controller puts its vector on the data bus (INTA) |
| `AI`   | A latches the bus                                                                      |
| `BI`   | B latches the bus                                                                      |
| `PCI`  | PC latches the bus (this is how a jump works)                                          |
| `SPI`  | SP latches the bus                                                                     |
| `OPI`  | OPR latches the bus                                                                    |
| `II`   | IR (instruction register) latches the bus; the decoder reads it                        |
| `FI`   | FLAGS latch the bus                                                                    |
| `MARI` | MAR latches the bus; MAR drives the address bus                                        |
| `MEMI` | Memory write: the device at address MAR stores the bus value (WR)                      |
| `IOI`  | I/O write: the device at port MAR stores the bus value (WR + IO)                       |
| `PC+`  | PC counts up by one                                                                    |
| `SP+`  | SP counts up by one (pop)                                                              |
| `SP-`  | SP counts down by one (push)                                                           |
| `FU`   | FLAGS update from the ALU (Z, C, N)                                                    |
| `HLT`  | Halt the CPU until reset or an interrupt                                               |
| `END`  | End of instruction: go back to fetch                                                   |

### ALU operations

| Op     | Meaning                                       |
| ------ | --------------------------------------------- |
| `PASS` | result = Y (copy the second input)            |
| `ADD`  | result = A + Y                                |
| `SUB`  | result = A − Y (C = borrow)                   |
| `AND`  | result = A AND Y                              |
| `OR`   | result = A OR Y                               |
| `XOR`  | result = A XOR Y                              |
| `NOT`  | result = NOT A                                |
| `SHL`  | result = A shifted left (C = bit pushed out)  |
| `SHR`  | result = A shifted right (C = bit pushed out) |
| `INC`  | result = A + 1                                |
| `DEC`  | result = A − 1                                |
| `ADC`  | result = A + Y + C (add with carry)           |
| `SBC`  | result = A − Y − C (subtract with borrow)     |
| `ROL`  | rotate A left through the carry flag          |
| `ROR`  | rotate A right through the carry flag         |

## Assembly language

```asm
; Count down from 10 on the LEDs.
LEDS = 2                ; a constant
        LDI 10
loop:   OUT LEDS        ; labels end with ':'
        SUB #1          ; '#' marks an immediate number
        JNZ loop
        HLT
msg:    .string "HI"    ; data: "HI" followed by a 0 byte
```

- **Numbers:** `42`, `0x2A`, `$2A`, `2Ah`, `0b101010`, `%101010`, `'*'` (a character).
- **Expressions:** `+ - * / % & | ^ ~ << >>` and parentheses, labels and constants, `$`
  (the current address). Values are 8-bit; negative numbers wrap (`-1` = `0xFF`).
- **Constants:** `NAME = value` or `.equ NAME, value`.
- **Directives:** `.org addr` (place the next byte at `addr`), `.byte a, b, …`,
  `.string "text"` (with a 0 terminator), `.ascii "text"` (without), `.fill count, value`.
- Mnemonics, registers and labels are case-insensitive. Comments start with `;`.
- Mistakes are explained in plain language, with a "did you mean" hint where one is likely.

## Editing the microcode

Select a CPU and press **Microcode Lab** in the Inspector. The Lab shows the fetch
sequence, the interrupt sequence and every instruction as editable steps, with each
instruction's cycle count.

Step text is a list of signals separated by spaces, steps are separated by `|`,
`ALU=op SRC=B|OPR` picks the ALU operation and its second input, and a leading `?Z`, `?NZ`,
`?C`, `?NC`, `?N` or `?NN` runs a step only when that flag condition holds (a conditional
step with `END` finishes the instruction early when taken, which is how the jumps work).

An instruction's **syntax** tells the assembler how it's written: `INC` (no operand),
`ADD3 n` or `ADD3 #n` (an immediate byte, with `#` optional or required), `JP a` (an
address), `OUT p` (a port), or a register form like `LDA B` or `LDA [B]`. For example:

```text
opcode 70   INC     ALU=INC ALUO AI FU END            A = A + 1, 3 cycles
opcode 71   SWAP    AO OPI | BO AI | OPO BI END       swap A and B through OPR
opcode 72   DBL     AO BI | ALU=ADD ALUO AI FU END    A = A + A (B is overwritten)
```

A validator explains steps where two values drive the bus at once, latches with nothing
driving them, clashing opcodes or syntax, and operand bytes the PC never skips past (the
CPU would run them as instructions). **Apply** stores the microcode in the CPU part as one
undoable edit, so it travels with the board and share links, and the code editor
assembles with it at once. **Reset to default** brings back the standard instruction set.
The [tools guide](TOOLS.md#microcode-lab) has more ideas.
