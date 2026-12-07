import { Injectable, Logger } from "@nestjs/common";
import type { OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { TenderService } from "./tender.service";

const SWEEP_MS = 60_000;

/** Closes tenders past their date (and offers and vouchers past theirs) once a minute. */
@Injectable()
export class TenderExpiryJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TenderExpiryJob.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly tenders: TenderService) {}

  onModuleInit(): void {
    if (process.env["NODE_ENV"] === "test") return;
    this.timer = setInterval(() => {
      this.tenders.sweep().catch((error: unknown) => {
        this.logger.warn(`tender sweep failed, will retry: ${String(error)}`);
      });
    }, SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
  }
}
