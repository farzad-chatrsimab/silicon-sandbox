; HELLO, WORLD! for the SS-8
;
; Prints a greeting on the terminal, then loops forever:
;   - the switches are copied to the LEDs (flip some!)
;   - keys you type are echoed to the terminal
;   - a counter ticks on the 7-segment display
;   - a diagonal line is drawn on the pixel display, changing colour as it goes

TERM     = 4                ; I/O ports
LEDS     = 2
SEG      = 3
SWITCHES = 0
KEYS     = 1
COUNT    = 0x80             ; a variable in RAM
DISP_X   = 0xF0             ; the pixel display's registers
DISP_Y   = 0xF1
DISP_C   = 0xF2

        LDB #msg            ; B points at the next character
print:  LDA [B]
        CMP #0              ; the string ends with a 0 byte
        JZ  main
        OUT TERM
        LDA B               ; B = B + 1
        ADD #1
        LDB A
        JMP print

main:   LDI 0
        STA COUNT
loop:   IN  SWITCHES
        OUT LEDS
        IN  KEYS            ; 0 when no key is waiting
        CMP #0
        JZ  tick
        OUT TERM            ; echo the key
tick:   LDA COUNT
        ADD #1
        STA COUNT
        OUT SEG
        AND #31             ; X = Y = count mod 32: a diagonal
        STA DISP_X
        STA DISP_Y
        LDA COUNT
        SHR                 ; colour = count / 32
        SHR
        SHR
        SHR
        SHR
        STA DISP_C          ; plot!
        JMP loop

msg:    .string "HELLO, WORLD!\n"
