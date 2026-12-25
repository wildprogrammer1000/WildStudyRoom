import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareLoop, sounds } from "../src/rain-loop.ts";

for (const sound of sounds) {
  test(`${sound.id}: only the loop seam changes and both channels wrap to the next frame`, () => {
    for (const sampleRate of [44100, 48000]) {
      const length = 2 * sampleRate;
      const channels = [0, 1].map((ch) =>
        Float32Array.from({ length }, (_, i) => Math.sin(i * 0.05 + ch)),
      );
      const before = channels.map((data) => data.slice());
      const { loopStart, loopEnd } = prepareLoop(
        { length, sampleRate, numberOfChannels: 2, getChannelData: (ch) => channels[ch] },
        sound,
      );
      const start = Math.round(loopStart * sampleRate);
      const end = Math.round(loopEnd * sampleRate);
      assert.ok(start > 0 && start <= sampleRate / 2 && end < length);
      for (const [ch, data] of channels.entries()) {
        assert.deepEqual(data.subarray(0, end - start + 1), before[ch].subarray(0, end - start + 1));
        assert.equal(data[end - 1], before[ch][start - 1]);
        assert.equal(data[start], before[ch][start]);
      }
    }
  });
}
