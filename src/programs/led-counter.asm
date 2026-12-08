; LED COUNTER
; Counts up in binary on the LEDs, with a little pause so you can watch
; the bits ripple: the rightmost LED flips every time, the next one every
; second time, and so on.

LEDS    = 2                 ; I/O port of the LEDs

        LDI 0
loop:   OUT LEDS            ; show A on the LEDs
        LDB A               ; keep the count in B while we wait
        LDI 30              ; wait: count 30 down to 0
wait:   SUB #1
        JNZ wait
        LDA B               ; the count again
        ADD #1
        JMP loop
