; SPRITE
; Draws an 8x8 picture on the pixel display, row by row. Each .byte at the
; bottom is one row: a 1 bit is a lit pixel. Change the bits (and the
; COLOR) and draw your own sprite!

DISP_X  = 0xF0
DISP_Y  = 0xF1
DISP_C  = 0xF2
COLOR   = 9                 ; amber
LEFT    = 12                ; where the sprite goes
TOP     = 12
ROWNUM  = 0x80              ; the row being drawn (0-7)
BITS    = 0x81              ; its bits still to draw
COL     = 0x82              ; x of the next pixel

        LDI 0
        STA ROWNUM
row:    LDA ROWNUM          ; B = address of this row's byte
        ADD #sprite
        LDB A
        LDA [B]
        STA BITS
        LDA ROWNUM
        ADD #TOP
        STA DISP_Y
        LDI LEFT
        STA COL
pixel:  LDA COL
        STA DISP_X
        LDA BITS
        SHL                 ; the leftmost bit falls into C
        STA BITS
        LDI 0               ; a 0 bit: black
        JC  lit
        JMP plot
lit:    LDI COLOR
plot:   STA DISP_C
        LDA COL
        ADD #1
        STA COL
        CMP #LEFT + 8       ; end of the row?
        JNZ pixel
        LDA ROWNUM
        ADD #1
        STA ROWNUM
        CMP #8              ; all eight rows?
        JNZ row
        HLT

sprite: .byte 0b00111100
        .byte 0b01000010
        .byte 0b10100101
        .byte 0b10000001
        .byte 0b10100101
        .byte 0b10011001
        .byte 0b01000010
        .byte 0b00111100
