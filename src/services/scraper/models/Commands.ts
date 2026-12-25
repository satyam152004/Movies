export type CommandType =
  | 'CLICK'
  | 'SCROLL'
  | 'EXTRACT'
  | 'WAIT'
  | 'GET_FINGERPRINT'
  | 'NAVIGATE';

export interface ScraperCommand {
  id: string;
  type: CommandType;
  selector?: string;
  text?: string;
  tagName?: string;
  href?: string;
  xpath?: string;
  delayMs?: number;
  maxWaitMs?: number;
}
