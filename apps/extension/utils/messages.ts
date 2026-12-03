import type { Capture, ParserFailure } from '@testudo/protocol'

// What the content script on a game page hands to the background script, which
// does the sending. A failure gets the extension's version added there.
export type PageMessage =
  | { capture: Capture; page: string }
  | { failure: Omit<ParserFailure, 'version'> }
