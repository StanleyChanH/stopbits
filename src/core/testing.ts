import type { ParseSink } from './protocols/types'

/** Test helper: a ParseSink that records everything for assertions. Test files only. */
export function collector() {
  const frames: string[] = []
  const samples: Array<{ names: string[]; values: number[]; units?: (string | undefined)[] }> = []
  let bad = 0
  const sink: ParseSink = {
    frame: (text) => frames.push(text),
    samples: (names, values, units) => samples.push({ names, values, units }),
    badFrame: () => {
      bad++
    },
  }
  return {
    sink,
    frames,
    samples,
    get bad() {
      return bad
    },
  }
}
