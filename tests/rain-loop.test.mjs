import { test } from "node:test";
import assert from "node:assert/strict";
import { loopPosition, prepareLoop, sounds } from "../src/rain-loop.ts";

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

test("resume plays the intro once, then wraps around the trimmed loop, not the raw file", () => {
  const loop = { loopStart: 0.5, loopEnd: 10 };
  assert.equal(loopPosition(0.2, loop), 0.2);
  assert.equal(loopPosition(9.75, loop), 9.75);
  assert.equal(loopPosition(10, loop), 0.5);
  assert.equal(loopPosition(19.5, loop), 0.5);
  assert.equal(loopPosition(10 + 9.5 * 400 + 0.25, loop), 0.75);
});
