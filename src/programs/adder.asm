; ADDER
; Flip the switches: the left four are one number (0-15), the right four
; another. Their sum appears on the 7-segment display, and in binary on
; the LEDs. Try 1111 + 0001: the sum needs a fifth bit!

SWITCHES = 0
LEDS     = 2
SEG      = 3
RIGHT    = 0x80             ; the right-hand number, kept in RAM

loop:   IN  SWITCHES
        AND #0x0F           ; keep the right four switches
        STA RIGHT
        IN  SWITCHES
        SHR                 ; move the left four down
        SHR
        SHR
        SHR
        LDB RIGHT
        ADD B               ; A = left + right
        OUT SEG
        OUT LEDS
        JMP loop
