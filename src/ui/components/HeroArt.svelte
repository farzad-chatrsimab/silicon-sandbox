<script lang="ts">
  /**
   * The start-menu illustration: a tiny motherboard whose CPU counts in binary on an
   * LED row while data packets hop along the traces. Drawn at 64×30 art pixels and
   * scaled up with nearest-neighbour filtering for crisp pixels.
   */
  import { onMount } from 'svelte';
  import { drawText } from '../../assets/font3x5';
  import { SLOT } from '../../styles/palette';
  import { color, onPaletteChange } from '../../styles/tokens';

  interface Props {
    scale?: number;
    animate?: boolean;
  }

  let { scale = 6, animate = true }: Props = $props();

  const W = 64;
  const H = 30;
  let canvas: HTMLCanvasElement;

  onMount(() => {
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    let count = 0b1011_0010;
    let frame = 0;
    let raf = 0;
    let last = 0;

    function draw(): void {
      const c = (i: number) => color(i);
      // Board and grid dots.
      ctx.fillStyle = c(SLOT.PCB);
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = c(SLOT.TRACE);
      for (let y = 1; y < H; y += 4) for (let x = 1; x < W; x += 4) ctx.fillRect(x, y, 1, 1);

      // Traces from the chip to the LEDs and the clock.
      ctx.fillStyle = c(SLOT.TRACE);
      ctx.fillRect(28, 11, 8, 1);
      ctx.fillRect(28, 15, 8, 1);
      ctx.fillRect(28, 21, 8, 1);
      ctx.fillRect(2, 14, 4, 1);
      ctx.fillRect(2, 14, 1, 12);
      ctx.fillRect(2, 25, 34, 1);

      // Moving packets (amber data, blue address).
      const p = frame % 16;
      ctx.fillStyle = c(SLOT.AMBER);
      ctx.fillRect(28 + (p % 8), 10, 2, 3);
      ctx.fillStyle = c(SLOT.SKY);
      ctx.fillRect(3 + ((frame * 2) % 32), 24, 2, 3);

      // CPU chip with pins.
      ctx.fillStyle = c(SLOT.COPPER);
      for (let x = 8; x < 27; x += 3) {
        ctx.fillRect(x, 5, 1, 2);
        ctx.fillRect(x, 23, 1, 2);
      }
      ctx.fillStyle = c(SLOT.STEEL);
      ctx.fillRect(6, 7, 22, 16);
      ctx.fillStyle = c(SLOT.INK);
      ctx.fillRect(7, 8, 20, 14);
      ctx.fillStyle = c(SLOT.SLATE);
      ctx.fillRect(7, 8, 20, 1);
      drawText(ctx, 'SS-8', 9, 12, c(SLOT.BONE));
      ctx.fillStyle = c(SLOT.FOG);
      ctx.fillRect(8, 19, 1, 1);

      // LED row: the counter in binary.
      for (let i = 0; i < 8; i++) {
        const on = (count >> (7 - i)) & 1;
        const x = 36 + i * 3;
        ctx.fillStyle = c(SLOT.VOID);
        ctx.fillRect(x, 9, 3, 4);
        ctx.fillStyle = on ? c(SLOT.LIME) : c(SLOT.TRACE);
        ctx.fillRect(x, 10, 2, 2);
        if (on) {
          ctx.fillStyle = c(SLOT.BONE);
          ctx.fillRect(x, 10, 1, 1);
        }
      }
      // Clock with its square wave.
      ctx.fillStyle = c(SLOT.VOID);
      ctx.fillRect(36, 17, 24, 7);
      ctx.fillStyle = c(SLOT.TEAL);
      for (let x = 0; x < 22; x++) {
        const high = ((x + frame) >> 2) & 1;
        ctx.fillRect(37 + x, high ? 18 : 22, 1, 1);
        if (((x + frame) & 3) === 0) ctx.fillRect(37 + x, 18, 1, 5);
      }
      // A label for the LED row.
      drawText(ctx, 'OUT', 36, 3, c(SLOT.FOG));
    }

    function loop(t: number): void {
      raf = requestAnimationFrame(loop);
      if (t - last < 90) return;
      last = t;
      frame++;
      if (frame % 6 === 0) count = (count + 1) & 0xff;
      draw();
    }

    draw();
    if (animate) raf = requestAnimationFrame(loop);
    const off = onPaletteChange(draw);
    return () => {
      cancelAnimationFrame(raf);
      off();
    };
  });
</script>

<canvas
  bind:this={canvas}
  width={W}
  height={H}
  style="width:{W * scale}px;height:{H * scale}px"
  aria-hidden="true"
></canvas>

<style>
  canvas {
    display: block;
    image-rendering: pixelated;
    max-width: 100%;
    height: auto;
  }
</style>
