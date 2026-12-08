; CATCH!
; A pixel falls from the sky: catch it with the paddle at the bottom!
; Click the keyboard part, then use the left and right arrow keys. Each
; catch adds one to the score on the 7-segment display; a miss starts it
; over. Too slow? Turn the clock up to 10 kHz or more.

KEYS    = 1
SEG     = 3
DISP_X  = 0xF0
DISP_Y  = 0xF1
DISP_C  = 0xF2
DISP_M  = 0xF3
BX      = 0x80              ; the falling pixel
BY      = 0x81
PX      = 0x82              ; the middle of the paddle
SCORE   = 0x83

        LDI 16
        STA PX
        STA BX
        LDI 0
        STA BY
        STA SCORE
        LDI 1               ; X moves right after each plot
        STA DISP_M
loop:   IN  KEYS            ; arrow keys: left 0x13, right 0x14
        SUB #0x13           ; 0 = left, 1 = right
        CMP #2
        JC  move
        JMP fall
move:   SHL                 ; 0 or 2...
        SUB #1              ; ...-1 or +1
        LDB PX
        ADD B
        AND #31
        STA PX
fall:   LDA BY              ; the pixel falls a row
        ADD #1
        STA BY
        CMP #31
        JNZ draw
        LDA BX              ; on the paddle's row: it's a catch if
        LDB PX              ; BX - PX + 1 is 0, 1 or 2
        SUB B
        ADD #1
        CMP #3
        LDA SCORE           ; (loading doesn't change the flags)
        JC  catch
        LDI 0xFF            ; missed: the score goes back to 0
catch:  ADD #1
        STA SCORE
        OUT SEG
        LDI 0               ; a new pixel at the top...
        STA BY
        LDA BX              ; ...a bit further along
        ADD #11
        AND #31
        STA BX
draw:   LDI 0x80            ; clear the screen, then draw everything
        STA DISP_M
        LDA PX              ; the paddle: three pixels in a row
        SUB #1
        STA DISP_X
        LDI 31
        STA DISP_Y
        LDI 12
        STA DISP_C
        STA DISP_C
        STA DISP_C
        LDA BX              ; the falling pixel
        STA DISP_X
        LDA BY
        STA DISP_Y
        LDI 9
        STA DISP_C
        LDI 12              ; a short pause
wait:   SUB #1
        JNZ wait
        JMP loop
