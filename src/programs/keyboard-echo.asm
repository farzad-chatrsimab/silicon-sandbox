; KEYBOARD ECHO
; Click the keyboard part, then type: every key appears on the terminal,
; and its code shows on the LEDs. Enter starts a new line.

KEYS    = 1
LEDS    = 2
TERM    = 4

        LDB #prompt         ; print the prompt, one character at a time
show:   LDA [B]
        CMP #0              ; a 0 byte ends the text
        JZ  wait
        OUT TERM
        LDA B
        ADD #1
        LDB A
        JMP show
wait:   IN  KEYS            ; 0 means no key is waiting
        CMP #0
        JZ  wait
        OUT TERM            ; echo it
        OUT LEDS            ; and show its code
        JMP wait

prompt: .string "TYPE SOMETHING!\n"
