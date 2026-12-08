# Custom chips

A custom chip is a group of parts packaged into one part of your own, with a name, a colour, a pixel icon and
named pins. A half adder made of two gates becomes one `HALF ADDER` chip; four of those can go inside a bigger chip,
and so on. Chips work exactly like the parts inside them, because they _are_ those parts: the simulator still runs
every gate.

## Making a chip

1. **Select the parts** that go inside: drag a box around them, or Shift-click them one by one.
2. Press **Make a chip** in the inspector, or <kbd>Ctrl</kbd>+<kbd>G</kbd>.
3. In the dialog, give it a name (and, if you like, a line about what it does), pick a colour and draw its
   **8×8 icon**: click or drag to paint, right-click to rub out, or start from one of the starter icons.
4. Check the **pins**. Rename them (up to 6 letters, like `A`, `SUM`, `CLK`), choose which side each one sits on,
   and move them up or down. The preview shows the chip as it will look.
5. Press **Make chip**. The parts disappear into the chip, the chip appears where they were, and every wire that
   went to them now goes to one of its pins. **Undo** puts everything back as it was.

Leave **Save it to My chips** ticked to keep the design for other boards too.

### Where the pins come from

There is one pin for every connection that crosses the edge of the group: each net with wires both inside and
outside it. A wire from a switch called `A` to two gates inside makes one pin, `A`, that feeds both gates.

- **Name:** taken from a labelled part outside (a switch called `A`, a lamp called `SUM`), else `CLK` for clocks
  and `PWR` for power, else the name of the pin inside. Clashes get numbers: `IN1`, `IN2`, `OUT1`…
- **Direction:** an output when something inside drives it, an input when the inside only listens, both when the
  inside has a two-way pin (like a data bus).
- **Kind and width:** what the inside expects: a 1-bit signal, a 4-bit bus, a clock, power, or the address, data
  and control buses.
- **Side:** inputs on the left, outputs on the right, power on top.

If the group already contains **Chip pin** parts, those become pins too: this is how you give a chip an input that
nothing outside is wired to yet.

## Looking inside

**Double-click** a chip (or select it and press **Look inside**) to go in. A bar above the board shows where you
are, such as `My computer › Adder › Half adder`; click any name in it to go straight back there, or press
<kbd>Esc</kbd> to go back out one level.

Inside, the chip's parts are on their own board and you can change anything:

- **Edits change the design**, so every copy of the chip changes with them. Each level has its own undo; when you
  come back out, the whole visit becomes a single undo step (“Edit chip …”) on the level above.
- **Pins are the Chip pin parts.** The parts drawer shows them while you are inside a chip. Add one to give the chip
  a new pin, delete one to take a pin away, or rename one in the inspector. The chip's outline updates when you
  come back out; wires on the level above that went to a pin that no longer exists are removed with it.
- **Live values.** If you went in through a chip on the running board, the wires and lamps inside show that copy's
  live signals: run the machine, flip a switch outside and watch the gates inside react. A design with no copy on
  the board can still be edited, but nothing runs it.
- A chip can never contain itself (not even through another chip), and chips nest at most 8 levels deep.

## Changing a chip's look

Select a copy and press **Edit look & pins** (or, inside the chip, use the same button with nothing selected). You
can rename the chip and its pins, recolour it, redraw the icon and move pins to other sides or another order. Pins
keep their identity, so wires stay connected. This is one undo step.

**Unpack** does the opposite of making a chip: the parts inside come back out onto the board, loose, wired to
whatever the chip's pins were wired to. The design stays in the board's list, so you can place it again.

## My chips

Designs saved to **My chips** live in your browser (IndexedDB), next to your saved boards, and appear in the
**My chips** section of the parts drawer on every board. A saved design always carries every design nested inside
it, so it works anywhere.

- **Save to My chips** / **Update My chips** in the inspector stores the latest version of a design.
- The **×** on a card in the drawer removes a design from My chips (with an Undo button). Boards that use it keep
  their own copy. A design that another saved design has inside it can't be removed until that one is.
- Placing a chip from My chips copies its design into the board.

## Sharing

A board carries every chip design it uses, so share links, exported files and the autosave all include them.
Copying and pasting a chip brings its design, and the designs nested in it, along to the other board. Anything
loaded from a link, a file or storage is checked first: broken designs are dropped with a note.

## Zoom levels

Custom chips are one of three ways down from the board:

| Level             | How to get there                      | What you see                                                             |
| ----------------- | ------------------------------------- | ------------------------------------------------------------------------ |
| **System view**   | the board itself                      | parts on the motherboard, buses, packets                                 |
| **Inside a chip** | double-click a custom chip            | its parts and gates, editable, with live signal levels                   |
| **Component**     | double-click a CPU, RAM or ROM        | the CPU's registers, internal bus and control unit; every byte of memory |
| **Logic**         | click the ALU inside the CPU close-up | the ALU drawn as gates: an 8-bit ripple-carry adder, bit by bit          |

In the CPU close-up, whatever the last micro-step used lights up: who drove the internal bus, who latched from it,
and the control signals that made it happen. Pause the machine and click a register to change its value. The
memory close-up flashes bytes as the CPU reads (blue) and writes (amber) them; click a byte to change it (RAM in
the running machine, ROM in the program saved with the board).

## Watching gates switch

The simulator is event-driven: each gate takes 2 ns to react. Two run-bar controls make that visible:

- **Slow-mo** (the slowest speed) stretches one gate delay to about a fifth of a second, so a change visibly
  crawls through a circuit wire by wire.
- **Gate step** (<kbd>G</kbd>) jumps to the next moment anything changes: one gate switching, a clock edge.

In the ALU's logic view the carry ripples from bit 0 to bit 7; wires and lamps whose value isn't settled yet are
drawn dashed, as unknown.

## The format

Designs are plain JSON inside the board, under `chips`. A chip on the board is a part of type `chip` whose
`props.def` names its design.

```json
{
  "id": "chip-3k9x0a7b2c",
  "name": "Half adder",
  "description": "Adds two bits.",
  "color": 14,
  "icon": ["........", "...99...", "...99...", ".999999.", ".999999.", "...99...", "...99...", "........"],
  "w": 5,
  "h": 5,
  "pins": [
    {
      "id": "A",
      "label": "A",
      "kind": "bit",
      "width": 1,
      "dir": "in",
      "side": "left",
      "pos": 1,
      "inner": "pin1"
    },
    {
      "id": "SUM",
      "label": "SUM",
      "kind": "bit",
      "width": 1,
      "dir": "out",
      "side": "right",
      "pos": 1,
      "inner": "pin3"
    }
  ],
  "parts": [
    { "id": "pin1", "type": "pin", "x": 0, "y": 2, "props": { "label": "A", "kind": "bit", "dir": "in" } },
    { "id": "gx", "type": "xor", "x": 6, "y": 2, "props": {} }
  ],
  "wires": [{ "id": "w1", "a": { "part": "pin1", "port": "P" }, "b": { "part": "gx", "port": "A" } }]
}
```

- `color` is a palette index (0–15); each `icon` row is eight characters, a palette index in hex or `.` for clear.
- `w` and `h` are the chip's size in grid cells; each pin sits on a `side` at `pos` cells along it.
- Each pin's `inner` is the Chip pin part inside that it connects to. Design ids are random, so designs can move
  between boards without clashing.
