; MULTIPLY
; The SS-8 has no multiply instruction, so we add in a loop:
; 6 x 7 = 7 + 7 + 7 + 7 + 7 + 7. Watch the total grow on the 7-segment
; display until it shows 2A (42 in hex). Change X and Y and run it again.

SEG     = 3
X       = 6
Y       = 7
TOTAL   = 0x80
COUNT   = 0x81

        LDI 0
        STA TOTAL
        LDI X
        STA COUNT           ; add Y this many times
loop:   LDA TOTAL
        ADD #Y
        STA TOTAL
        OUT SEG
        LDA COUNT
        SUB #1              ; one fewer to go (sets Z at zero)
        STA COUNT
        JNZ loop
        HLT                 ; TOTAL = X * Y
