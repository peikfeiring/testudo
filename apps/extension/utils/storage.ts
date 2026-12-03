import type { IngestResult } from '@testudo/protocol'

export type Stored = {
  token?: string
  lastSync?: { at: number; gameworld: string; account: string; result: IngestResult }
}
