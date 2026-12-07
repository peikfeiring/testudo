import type { Capture, ParserFailure } from '@testudo/protocol'

// What the popup says to the game page in the tab the player is looking at when
// they press Send. Nothing on a game page is read before that.
export const SEND_PAGE = 'send-page'

// What was read from a game page, for the background script to send. A failure
// gets the extension's version added there. A page can give both: a capture of
// what one parser read and the failure of another. A page without an account,
// such as the login page, gives nothing.
export type PageMessage =
  | { capture: Capture; page: string }
  | { failure: Omit<ParserFailure, 'version'> }

// What the background script answers about a message it was given to send: the
// backend took it, the backend refused it as not being what a parser should have
// read, or it did not get there.
export type Outcome = 'sent' | 'unreadable' | 'failed'
