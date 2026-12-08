; BEEP MELODY
; Plays a little tune on the sound chip, note by note, forever, and shows
; each note on the LEDs. Notes count semitones from C1: 49 is C5, 50 is
; C#5, 51 is D5... 0 is silence and 0xFF marks the end of the tune.

NOTE    = 5
CTRL    = 6
LEDS    = 2

        LDI 0x10            ; square wave, loudest, plucked (notes fade)
        OUT CTRL
start:  LDB #tune
play:   LDA [B]             ; the next note
        CMP #0xFF
        JZ  start           ; the end: from the top
        OUT NOTE
        OUT LEDS
        LDI 25              ; hold it for a moment
hold:   SUB #1
        JNZ hold
        LDA B               ; on to the next note
        ADD #1
        LDB A
        JMP play

tune:   .byte 49, 53, 56, 61, 56, 53, 49, 0
        .byte 51, 54, 58, 63, 58, 54, 56, 0
        .byte 49, 49, 56, 56, 58, 58, 56, 0
        .byte 0xFF
