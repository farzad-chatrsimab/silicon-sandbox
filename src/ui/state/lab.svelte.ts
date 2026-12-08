/** Which CPU the Microcode Lab is open for (a part id on the level being edited). */
class LabState {
  cpu = $state<string | null>(null);

  open(cpuId: string): void {
    this.cpu = cpuId;
  }

  close(): void {
    this.cpu = null;
  }
}

export const lab = new LabState();
