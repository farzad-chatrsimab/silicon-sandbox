; FIBONACCI
; 1 1 2 3 5 8 13...: each number is the sum of the two before it. They
; are printed on the terminal in decimal and kept in RAM from 0x90, until
; the next one is too big for a byte (the ADD sets the carry flag).

TERM    = 4
OLD     = 0x80              ; the two latest numbers
NEW     = 0x81
N       = 0x82              ; the number being printed
DIG     = 0x83              ; the digit being counted
LEAD    = 0x84              ; 0 until a digit has been printed
PTR     = 0x85              ; where the next number goes
LIST    = 0x90

        LDI 1
        STA OLD
        STA NEW
        LDI LIST
        STA PTR
next:   LDA OLD
        CALL keep
        LDA OLD             ; the sum of the last two
        LDB NEW
        ADD B
        JC  done            ; it didn't fit in 8 bits
        PUSH A
        LDA NEW             ; slide along: OLD = NEW, NEW = sum
        STA OLD
        POP A
        STA NEW
        JMP next
done:   LDA NEW
        CALL keep
        HLT

keep:   LDB PTR             ; store A in the list...
        STA [B]
        STA N
        LDA B
        ADD #1
        STA PTR
        LDI 0               ; ...and print it in decimal
        STA LEAD
        LDB #100
        CALL digit
        LDB #10
        CALL digit
        LDA N               ; the ones are always printed
        ADD #'0'
        OUT TERM
        LDI ' '
        OUT TERM
        RET

digit:  LDI 0               ; how many times does B fit in N?
        STA DIG
count:  LDA N
        CMP B
        JC  print           ; N < B: done counting
        SUB B
        STA N
        LDA DIG
        ADD #1
        STA DIG
        JMP count
print:  LDA DIG
        LDB LEAD
        OR  B
        JZ  skip            ; a leading zero: print nothing
        LDA DIG
        ADD #'0'
        OUT TERM
        STA LEAD            ; something was printed
skip:   RET
