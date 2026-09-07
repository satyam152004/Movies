import {ScraperCommand} from '../models/Commands';

export class CommandQueue {
  private queue: ScraperCommand[] = [];
  private isProcessing = false;
  private executor: (command: ScraperCommand) => Promise<boolean>;
  private validator?: (command: ScraperCommand) => boolean;

  constructor(
    executor: (command: ScraperCommand) => Promise<boolean>,
    validator?: (command: ScraperCommand) => boolean,
  ) {
    this.executor = executor;
    this.validator = validator;
  }

  public setValidator(validator: (command: ScraperCommand) => boolean): void {
    this.validator = validator;
  }

  public enqueue(command: ScraperCommand): void {
    this.queue.push(command);
    this.processNext();
  }

  public clear(): void {
    this.queue = [];
    this.isProcessing = false;
  }

  private async processNext(): Promise<void> {
    if (this.isProcessing || this.queue.length === 0) {
      return;
    }

    this.isProcessing = true;
    const cmd = this.queue.shift();

    if (cmd) {
      if (this.validator && !this.validator(cmd)) {
        const scraper =
          require('../../scraper.service').ScraperService.getInstance();
        scraper.log(
          `[CommandQueue] Dropped invalid/stale command (id=${cmd.id}, type=${cmd.type})`,
        );
        this.isProcessing = false;
        this.processNext();
        return;
      }

      try {
        if (cmd.delayMs && cmd.delayMs > 0) {
          await new Promise(r => setTimeout(r, cmd.delayMs));
        }
        if (this.validator && !this.validator(cmd)) {
          const scraper =
            require('../../scraper.service').ScraperService.getInstance();
          scraper.log(
            `[CommandQueue] Dropped command after delay (id=${cmd.id}, type=${cmd.type})`,
          );
          this.isProcessing = false;
          this.processNext();
          return;
        }
        await this.executor(cmd);
      } catch (err) {
        console.error('[CommandQueue] Error executing command:', err);
      }
    }

    this.isProcessing = false;
    this.processNext();
  }
}

