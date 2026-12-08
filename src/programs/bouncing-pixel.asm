; BOUNCING PIXEL
; A pixel flies across the display and bounces off the edges. DX and DY
; are +1 or -1 (0xFF): adding 0xFF to a byte is the same as subtracting 1.

DISP_X  = 0xF0
DISP_Y  = 0xF1
DISP_C  = 0xF2
X       = 0x80
Y       = 0x81
DX      = 0x82
DY      = 0x83

        LDI 3
        STA X
        LDI 10
        STA Y
        LDI 1
        STA DX
        STA DY
loop:   LDA X               ; rub out the pixel
        STA DISP_X
        LDA Y
        STA DISP_Y
        LDI 0
        STA DISP_C
        LDA X               ; X = X + DX; at an edge, turn around
        LDB DX
        ADD B
        STA X
        CMP #0
        JZ  flipx
        CMP #31
        JNZ movey
flipx:  LDA DX              ; DX = -DX (flip the bits, add one)
        NOT
        ADD #1
        STA DX
movey:  LDA Y               ; the same for Y
        LDB DY
        ADD B
        STA Y
        CMP #0
        JZ  flipy
        CMP #31
        JNZ draw
flipy:  LDA DY
        NOT
        ADD #1
        STA DY
draw:   LDA X
        STA DISP_X
        LDA Y
        STA DISP_Y
        LDI 8               ; bright green
        STA DISP_C
        JMP loop
