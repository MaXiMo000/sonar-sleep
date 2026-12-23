// Builds the sample nights off the main thread (about 80 ms each), newest first.
import { SAMPLE_NIGHTS, sampleNight } from '../sonar/sampleNight.ts'

const scope = self as unknown as { onmessage: (e: MessageEvent<number>) => void; postMessage(n: unknown): void }
scope.onmessage = (e) => {
  for (let d = 1; d <= SAMPLE_NIGHTS; d++) scope.postMessage(sampleNight(d, e.data))
}
