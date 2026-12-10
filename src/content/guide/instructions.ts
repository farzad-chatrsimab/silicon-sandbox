/**
 * Field Guide: one entry per SS-8 instruction. The forms, opcodes, timings and micro-steps
 * are listed from the default microcode when an entry is shown; the text here explains
 * what each instruction is for.
 */
import { instructionTry } from './setups';
import type { GuideEntry } from './types';

interface Op {
  mnemonic: string;
  /** What the mnemonic stands for. */
  name: string;
  summary: string;
  body: string;
  related: string[];
  keywords?: string[];
  program: string;
  tryText: string;
  hz?: number;
  switches?: boolean;
}

const OPS: Op[] = [
  {
    mnemonic: 'NOP',
    name: 'do nothing',
    summary: 'Does nothing at all for one instruction.',
    body: `**NOP** (no operation) does nothing, and takes 3 clock ticks to do it. That's useful more often than you'd think: as a tiny delay, or as a placeholder you'll fill in later.

Its opcode is 0x00, so memory full of zeros is a long slide of NOPs: a CPU that runs off the end of its program happily slides through it.`,
    related: ['op-hlt', 'fetch-execute'],
    program: `; A slow count: the NOPs pass the time.
        LDI 0
loop:   OUT 3
        NOP
        NOP
        NOP
        ADD #1
        JMP loop
`,
    tryText:
      'Press Run and watch the display count. Delete the NOPs, load the program again and run: it counts faster.',
  },
  {
    mnemonic: 'HLT',
    name: 'halt',
    summary: 'Stops the CPU until a reset or an interrupt.',
    body: `**HLT** stops the CPU. It sits still until you press reset, or until an [[interrupts|interrupt]] wakes it up.

Every program that finishes should end with HLT. Without it the CPU doesn't know the program is over: it carries on running whatever bytes come next, as if they were instructions.`,
    related: ['op-nop', 'interrupts'],
    keywords: ['stop', 'halt', 'end'],
    program: `; Show 1, 2, 3, then stop.
        LDI 1
        OUT 3
        LDI 2
        OUT 3
        LDI 3
        OUT 3
        HLT
`,
    tryText:
      'Press Run: the display shows 1, 2, 3 and the CPU halts. Delete the HLT, load the program again and run: the CPU wanders on through empty memory.',
  },
  {
    mnemonic: 'LDI',
    name: 'load a number',
    summary: 'Puts a number straight into A.',
    body: `**LDI n** loads the number n into A. The number is stored in memory right after the instruction itself (an _immediate_ value), so \`LDI 42\` is two bytes: 0x10 (the opcode) and 0x2A (42).

It's usually the first instruction of a program: A needs a starting value.`,
    related: ['op-lda', 'op-ldb', 'cpu-registers', 'assembly'],
    keywords: ['load', 'immediate', 'set'],
    program: `        LDI 42          ; A = 42
        OUT 3           ; show it
        HLT
`,
    tryText:
      'Press Run: the display shows 42. Press E to open the code editor: LDI 42 is two bytes, 10 2A, the opcode and then the number itself.',
  },
  {
    mnemonic: 'LDA',
    name: 'load A',
    summary: 'Loads A from memory, from the address in B, or from B itself.',
    body: `**LDA** fills A from somewhere:

- \`LDA a\` reads the byte at memory address a. With a label, \`LDA count\` reads a variable.
- \`LDA [B]\` reads the byte at the address held in B. B is a _pointer_: add 1 to B and the next LDA reads the next byte, which is how programs walk through a string or a table.
- \`LDA B\` simply copies B into A.

It doesn't change the flags.`,
    related: ['op-sta', 'op-ldb', 'ram', 'memory-map'],
    keywords: ['load', 'read', 'memory', 'pointer', 'indirect'],
    program: `; Read a byte from memory, two ways.
        LDA value       ; A = the byte at the label 'value'
        OUT 3
        LDB #value      ; B = the address of 'value'
        LDA [B]         ; the same byte, through B
        OUT 2
        HLT
value:  .byte 99
`,
    tryText:
      'Press Run: 99 appears on the display, and on the LEDs in binary. Change the .byte value, load the program again and run.',
  },
  {
    mnemonic: 'LDB',
    name: 'load B',
    summary: 'Loads B from memory, with a number, or from A.',
    body: `**LDB** fills B, the CPU's second register:

- \`LDB a\` reads the byte at memory address a.
- \`LDB #n\` loads the number n. The # says "this number itself, not an address".
- \`LDB A\` copies A into B: a quick way to keep a value safe while A does something else.

B is the second number for \`ADD B\`, \`SUB B\` and friends, and the pointer for \`LDA [B]\` and \`STA [B]\`.`,
    related: ['op-lda', 'op-add', 'cpu-registers'],
    keywords: ['load', 'register b'],
    program: `        LDB #20         ; B = 20
        LDI 22          ; A = 22
        ADD B           ; A = A + B = 42
        OUT 3
        HLT
`,
    tryText: 'Press Run: 20 + 22 shows 42. Open the Debug tab and step (S) to watch A and B.',
  },
  {
    mnemonic: 'STA',
    name: 'store A',
    summary: 'Writes A into memory.',
    body: `**STA** writes the value in A into memory:

- \`STA a\` writes to address a (in RAM, or a memory-mapped device like the screen).
- \`STA [B]\` writes to the address held in B.

Writing into ROM does nothing (it's read-only), and the Problems list will mention it.`,
    related: ['op-lda', 'ram', 'display', 'memory-map'],
    keywords: ['store', 'write', 'save', 'memory', 'variable'],
    program: `; Store A in RAM, forget it, and read it back.
SPOT    = 0x80
        LDI 7
        STA SPOT        ; RAM at 0x80 = 7
        LDI 0           ; forget it
        LDA SPOT        ; ...and get it back
        OUT 3
        HLT
`,
    tryText: 'Double-click the RAM, then step with S: watch 07 land at address 0x80.',
    hz: 2,
  },
  {
    mnemonic: 'ADD',
    name: 'add',
    summary: 'Adds B or a number to A.',
    body: `**ADD** adds to A: \`ADD B\` adds B, \`ADD #n\` adds the number n. The answer replaces A.

A byte can only hold 0 to 255, so a bigger answer wraps around: 200 + 100 = 300, which is 44 with 256 left over. The leftover sets the **C** (carry) flag, so the program can tell. Z and N are set as usual (see [[flags]]).`,
    related: ['binary-addition', 'op-sub', 'flags', 'adder'],
    keywords: ['add', 'plus', 'sum', 'arithmetic', 'carry', 'increment'],
    program: `        LDI 200
        ADD #100        ; 300 doesn't fit in a byte!
        OUT 3           ; shows 44 (300 - 256)
        HLT
`,
    tryText:
      'Press Run: 200 + 100 shows 44, because a byte can’t hold 300. The Debug tab shows the C (carry) flag on: that’s the missing 256.',
  },
  {
    mnemonic: 'SUB',
    name: 'subtract',
    summary: 'Subtracts B or a number from A.',
    body: `**SUB** subtracts from A: \`SUB B\` or \`SUB #n\`. The answer replaces A.

Go below zero and it wraps around: 7 − 9 gives 254, which is how −2 is written in a byte (see [[negative-numbers]]). Then the **C** flag means _borrow_: the number taken away was bigger. Z is set if the answer is 0, which makes \`SUB #1\` and \`JNZ\` a perfect countdown loop.`,
    related: ['op-add', 'op-cmp', 'negative-numbers', 'flags'],
    keywords: ['subtract', 'minus', 'decrement', 'borrow'],
    program: `        LDI 10
        SUB #3          ; A = 7
        OUT 3
        SUB #9          ; 7 - 9 = -2, written as 254
        OUT 2
        HLT
`,
    tryText:
      'Step with S: the display shows 7, then the LEDs show 254 (11111110) for −2, and the Debug tab shows the C (borrow) flag on.',
    hz: 2,
  },
  {
    mnemonic: 'AND',
    name: 'bitwise AND',
    summary: 'Keeps the bits of A that are also 1 in B or a number; clears the rest.',
    body: `**AND** combines A with B (\`AND B\`) or a number (\`AND #n\`) bit by bit, using the [[gate-and|AND]] rule: each bit of the answer is 1 only if it's 1 in both.

That makes it a _mask_: \`AND #15\` (00001111) keeps the low four bits of A and clears the top four. \`AND #1\` keeps only bit 0, which is 1 for odd numbers.`,
    related: ['gate-and', 'op-or', 'op-xor', 'binary'],
    keywords: ['and', 'mask', 'bitwise', 'clear bits'],
    program: `        LDI 0b10110110
        OUT 2
        AND #0b00001111 ; keep only the low 4 bits
        OUT 2           ; 00000110
        HLT
`,
    tryText:
      'Step with S and watch the LEDs: 10110110 becomes 00000110 when the mask keeps only the right-hand four bits.',
    hz: 2,
  },
  {
    mnemonic: 'OR',
    name: 'bitwise OR',
    summary: 'Turns on the bits of A that are 1 in B or a number.',
    body: `**OR** combines A with B (\`OR B\`) or a number (\`OR #n\`) bit by bit, using the [[gate-or|OR]] rule: each bit of the answer is 1 if it's 1 in either.

It _sets_ bits: \`OR #128\` turns on bit 7 and leaves the others as they were. It's also how two 4-bit halves get glued into one byte.`,
    related: ['gate-or', 'op-and', 'binary'],
    keywords: ['or', 'set bits', 'bitwise'],
    program: `        LDI 0b00000101
        OUT 2
        OR  #0b11110000 ; turn on the top 4 bits
        OUT 2           ; 11110101
        HLT
`,
    tryText:
      'Step with S and watch the LEDs: OR turns the four left-hand lights on and leaves the others alone.',
    hz: 2,
  },
  {
    mnemonic: 'XOR',
    name: 'bitwise exclusive OR',
    summary: 'Flips the bits of A that are 1 in B or a number.',
    body: `**XOR** combines A with B (\`XOR B\`) or a number (\`XOR #n\`) bit by bit, using the [[gate-xor|XOR]] rule: each bit of the answer is 1 if the two bits differ.

Think of it as a _flip_ switch: XOR with 1 flips a bit, XOR with 0 leaves it. \`XOR #255\` flips all eight. And two equal numbers XOR to 0, so XOR can also tell whether two values are the same.`,
    related: ['gate-xor', 'op-not', 'binary'],
    keywords: ['xor', 'flip', 'toggle', 'bitwise', 'exclusive or'],
    program: `; Blink: XOR with 255 flips every bit.
        LDI 0b10101010
loop:   OUT 2
        XOR #255
        JMP loop
`,
    tryText:
      'Press Run: every pass flips all eight LEDs. Change 255 to 0b00001111 to blink only the right-hand four.',
  },
  {
    mnemonic: 'CMP',
    name: 'compare',
    summary: 'Compares A with B or a number, setting the flags without changing A.',
    body: `**CMP** works out A − B (\`CMP B\`) or A − n (\`CMP #n\`), but throws the answer away and keeps only the [[flags]]. A stays as it was. Then a jump decides what to do:

- **Z** set: they were equal. \`JZ\` jumps if equal, \`JNZ\` if not.
- **C** set: A was smaller (it had to borrow). \`JC\` jumps if A is smaller.

\`CMP\` followed by a jump is how a program asks a question.`,
    related: ['flags', 'op-jz', 'op-jnz', 'op-jc', 'loops-and-jumps'],
    keywords: ['compare', 'equal', 'test', 'condition', 'if'],
    program: `; Count to 5, then stop.
        LDI 0
loop:   ADD #1
        OUT 3
        CMP #5          ; sets Z when A is 5
        JNZ loop        ; not 5 yet? go round again
        HLT
`,
    tryText: 'Press Run: it counts to 5 and stops. Change CMP #5 to another number, load it again and run.',
  },
  {
    mnemonic: 'NOT',
    name: 'flip all bits',
    summary: 'Flips every bit of A.',
    body: `**NOT** flips every bit of A: 0s become 1s and 1s become 0s, like eight [[gate-not|NOT gates]] side by side. 00001111 becomes 11110000.

NOT followed by \`ADD #1\` turns a number into its negative (see [[negative-numbers]]).`,
    related: ['gate-not', 'op-xor', 'negative-numbers'],
    keywords: ['not', 'invert', 'complement', 'flip'],
    program: `        LDI 0b00001111
        OUT 2
        NOT             ; flip every bit
        OUT 2           ; 11110000
        HLT
`,
    tryText: 'Step with S and watch the LEDs swap: the lit right half goes dark and the left half lights.',
    hz: 2,
  },
  {
    mnemonic: 'SHL',
    name: 'shift left',
    summary: 'Moves every bit of A one place left, doubling it.',
    body: `**SHL** moves every bit of A one place to the left. A 0 comes in on the right, and bit 7 falls off the left end into the **C** flag.

In binary, moving left doubles a number, just as adding a 0 multiplies by ten in decimal: 3 (00000011) becomes 6 (00000110). Shifts and adds are how computers multiply.`,
    related: ['op-shr', 'binary', 'flags'],
    keywords: ['shift', 'left', 'double', 'multiply'],
    program: `; A walking light.
loop:   LDI 1
shift:  OUT 2
        SHL             ; the lit LED moves left
        JNZ shift       ; until it falls off the end (A = 0)
        JMP loop
`,
    tryText: 'Press Run: the light walks left, falls off the end, and starts again on the right.',
  },
  {
    mnemonic: 'SHR',
    name: 'shift right',
    summary: 'Moves every bit of A one place right, halving it.',
    body: `**SHR** moves every bit of A one place to the right. A 0 comes in on the left, and bit 0 falls off the right end into the **C** flag.

Moving right halves a number, dropping any remainder: 7 becomes 3. The bit that falls into C tells you whether the number was odd.`,
    related: ['op-shl', 'binary', 'flags'],
    keywords: ['shift', 'right', 'halve', 'divide'],
    program: `; A walking light, going right.
loop:   LDI 128
shift:  OUT 2
        SHR             ; the lit LED moves right
        JNZ shift       ; until it falls off the end (A = 0)
        JMP loop
`,
    tryText: 'Press Run: the light walks right. Change 128 to 192 to send two lights.',
  },
  {
    mnemonic: 'JMP',
    name: 'jump',
    summary: 'Continues the program at another address.',
    body: `**JMP a** puts a into PC, so the next instruction comes from address a. Jump back to an earlier label and you've made a loop that runs forever.

You almost always jump to a label: the assembler works out the address for you.`,
    related: ['loops-and-jumps', 'op-jz', 'op-call'],
    keywords: ['jump', 'goto', 'loop', 'branch'],
    program: `        LDI 0
loop:   OUT 3
        ADD #1
        JMP loop        ; back to 'loop', forever
`,
    tryText:
      'Press Run: JMP sends the CPU back to loop after every count. Step with S and watch PC jump back.',
  },
  {
    mnemonic: 'JZ',
    name: 'jump if zero',
    summary: 'Jumps if the last result was zero (or a compare was equal).',
    body: `**JZ a** jumps to a only if the **Z** flag is set: the last calculation gave 0, or the last \`CMP\` found the numbers equal. Otherwise the CPU just carries on with the next instruction.

It takes 4 clock ticks when it jumps and 5 when it doesn't (see [[microcode]]).`,
    related: ['flags', 'op-jnz', 'op-cmp', 'loops-and-jumps'],
    keywords: ['jump', 'zero', 'equal', 'branch', 'if'],
    program: `; Count down to zero, then stop.
        LDI 5
loop:   OUT 3
        SUB #1
        JZ  done        ; reached 0? leave the loop
        JMP loop
done:   OUT 3
        HLT
`,
    tryText: 'Press Run: it counts 5, 4, 3, 2, 1, 0 and stops when JZ sees the zero.',
  },
  {
    mnemonic: 'JNZ',
    name: 'jump if not zero',
    summary: 'Jumps unless the last result was zero.',
    body: `**JNZ a** jumps to a only if the **Z** flag is clear: the last result was not 0, or the last \`CMP\` found the numbers different.

It's the classic way to repeat something a number of times: count down with \`SUB #1\` and \`JNZ\` back to the start until the count reaches 0.`,
    related: ['flags', 'op-jz', 'op-sub', 'loops-and-jumps'],
    keywords: ['jump', 'not zero', 'loop', 'repeat', 'branch'],
    program: `        LDI 5
loop:   OUT 3
        SUB #1
        JNZ loop        ; not zero yet? go round again
        OUT 3
        HLT
`,
    tryText: 'Press Run: the loop runs five times, then JNZ lets the CPU fall through to HLT.',
  },
  {
    mnemonic: 'JC',
    name: 'jump if carry',
    summary: 'Jumps if the last calculation carried (or a compare found A smaller).',
    body: `**JC a** jumps to a only if the **C** flag is set: the last addition overflowed past 255, a subtraction had to borrow, or the last \`CMP\` found A smaller than the other number.

So \`CMP #10\` then \`JC small\` means "if A is less than 10, go to small".`,
    related: ['flags', 'op-cmp', 'op-add', 'loops-and-jumps'],
    keywords: ['jump', 'carry', 'less than', 'overflow', 'branch'],
    program: `; Add 50 until it overflows past 255.
        LDI 0
loop:   OUT 3
        ADD #50
        JC  done        ; carried out of the byte? stop
        JMP loop
done:   HLT
`,
    tryText: 'Press Run: 0, 50, 100, 150, 200, 250, then 300 doesn’t fit, C is set and JC jumps to the end.',
  },
  {
    mnemonic: 'CALL',
    name: 'call a subroutine',
    summary: 'Jumps to a subroutine, remembering where to come back to.',
    body: `**CALL a** jumps to a like \`JMP\`, but first pushes the return address (the instruction after the CALL) onto the [[stack]]. The subroutine ends with \`RET\`, which pops that address back into PC.

A subroutine is a piece of program you can use from many places: print a message, wait a bit, draw a sprite. It needs RAM for the stack.`,
    related: ['op-ret', 'stack', 'op-push'],
    keywords: ['call', 'subroutine', 'function', 'procedure'],
    program: `        LDI 3
        CALL show       ; go to 'show', and come back
        LDI 9
        CALL show
        HLT
show:   OUT 3           ; a subroutine
        OUT 2
        RET             ; back to just after the CALL
`,
    tryText: 'Step with S: the CPU goes into show twice and comes back each time to just after its CALL.',
    hz: 2,
  },
  {
    mnemonic: 'RET',
    name: 'return',
    summary: 'Returns from a subroutine (or an interrupt handler).',
    body: `**RET** pops the top of the [[stack]] into PC: it goes back to wherever the last \`CALL\` (or interrupt) came from.

Everything a subroutine pushes, it must pop before its RET, or RET pops the wrong byte and the program jumps somewhere strange.`,
    related: ['op-call', 'stack', 'interrupts'],
    keywords: ['return', 'subroutine', 'back'],
    program: `        LDI 1
        CALL twice
        CALL twice
        HLT
twice:  ADD #1          ; add 2, in two steps
        ADD #1
        OUT 3
        RET             ; back to the caller
`,
    tryText: 'Step with S and watch SP in the Debug tab: CALL lowers it by one, RET puts it back.',
    hz: 2,
  },
  {
    mnemonic: 'PUSH',
    name: 'push onto the stack',
    summary: 'Saves A, B or the flags on the stack.',
    body: `**PUSH** saves a register on top of the [[stack]]: \`PUSH A\`, \`PUSH B\` or \`PUSH F\` (the flags). SP goes down by one and the value is written there.

Push a value to keep it safe while you use the register for something else, then \`POP\` it back. Interrupt handlers push everything they touch.`,
    related: ['op-pop', 'stack', 'interrupts'],
    keywords: ['push', 'save', 'stack'],
    program: `; Keep A safe on the stack while A does something else.
        LDI 42
        PUSH A          ; save 42
        LDI 7
        OUT 3           ; show 7
        POP A           ; get 42 back
        OUT 3
        HLT
`,
    tryText:
      'Step with S: the display shows 7, then 42 comes back off the stack. Double-click the RAM to see it at 0xEF.',
    hz: 2,
  },
  {
    mnemonic: 'POP',
    name: 'pop off the stack',
    summary: 'Takes the top of the stack back into A, B or the flags.',
    body: `**POP** takes the byte on top of the [[stack]] into a register: \`POP A\`, \`POP B\` or \`POP F\`. SP goes back up by one.

The stack is last in, first out: if you push A then B, pop B first, then A.`,
    related: ['op-push', 'stack'],
    keywords: ['pop', 'restore', 'stack'],
    program: `; Swap A and B using the stack.
        LDI 1
        LDB #2
        PUSH A          ; the stack: 1
        PUSH B          ; the stack: 1, 2
        POP A           ; A = 2
        POP B           ; B = 1
        OUT 3
        HLT
`,
    tryText: 'Open the Debug tab and step with S: A and B swap places through the stack.',
    hz: 2,
  },
  {
    mnemonic: 'IN',
    name: 'read a port',
    summary: 'Reads an I/O port into A.',
    body: `**IN p** reads I/O port p into A: port 0 is the switches, 1 the keyboard, 11 the disk's status (see [[io-ports]]). It doesn't change the flags, so follow it with \`CMP\` to test what you read.`,
    related: ['op-out', 'io-ports', 'switches', 'keyboard'],
    keywords: ['in', 'input', 'read', 'port'],
    program: `loop:   IN  0           ; A = the switches
        OUT 3           ; show them as a number
        JMP loop
`,
    tryText: 'Press Run and click the switches: IN 0 reads them, and the display shows the number they make.',
    hz: 1000,
    switches: true,
  },
  {
    mnemonic: 'OUT',
    name: 'write a port',
    summary: 'Writes A to an I/O port.',
    body: `**OUT p** writes A to I/O port p: port 2 is the LEDs, 3 the 7-segment display, 4 the terminal, 5 and 6 the sound chip (see [[io-ports]]). A stays as it was, so you can send the same value to several ports in a row.`,
    related: ['op-in', 'io-ports', 'leds', 'terminal'],
    keywords: ['out', 'output', 'write', 'port', 'print'],
    program: `        LDI 0
loop:   OUT 2           ; to the LEDs (port 2)
        OUT 3           ; and the display (port 3)
        ADD #1
        JMP loop
`,
    tryText: 'Press Run: every count goes out twice, to the LEDs in binary and to the display in decimal.',
  },
];

export const INSTRUCTION_ENTRIES: GuideEntry[] = OPS.map((op) => ({
  id: `op-${op.mnemonic.toLowerCase()}`,
  title: `${op.mnemonic}: ${op.name}`,
  category: 'instructions',
  summary: op.summary,
  body: op.body,
  mnemonic: op.mnemonic,
  related: op.related,
  keywords: ['instruction', op.mnemonic.toLowerCase(), ...(op.keywords ?? [])],
  tryIt: instructionTry(
    op.tryText,
    op.program,
    op.hz ?? 4,
    op.switches ? [{ type: 'switches', label: 'Switches' }] : [],
  ),
}));
