import type { ResultAsync } from "neverthrow";
import { ResultAsync as ResultAsyncCtor, err, ok } from "neverthrow";
import type { LedgerError } from "@yourtal/contracts/ledger-internal/ledger-error";
import type {
  LockQuoteRequest,
  PriceListingRequest,
  PriceListingResult,
  Quote,
  CheckPackageTiersRequest,
  PackageTierQuote,
  QuotePackageRequest,
  QuotePurchaseRequest,
  QuotePurchaseResult,
  QuoteRequest,
  ReceiptPackageTiersRequest,
  ValuePointsRequest,
  ValuePointsResult,
} from "@yourtal/contracts/ledger-internal/pricing";
import type { Region } from "@yourtal/contracts/region";
import type {
  Allocation,
  CampaignBudget,
  CampaignBudgetsRequest,
  CampaignSpend,
  Hold,
  HoldRequest,
  PurchasePointsRequest,
  ReturnGrantRequest,
} from "@yourtal/contracts/ledger-internal/funding";
import type {
  Burn,
  BurnForVoucherRequest,
  Grant,
  GrantActionRequest,
  GrantRewardRequest,
  GrantTopUpRequest,
  TopUp,
} from "@yourtal/contracts/ledger-internal/rewards";
import type {
  AdvanceHoldbackRequest,
  AdvanceHoldbackResult,
} from "@yourtal/contracts/ledger-internal/dev";
import type {
  Escrow,
  EscrowRequest,
  HistoryRequest,
  LedgerBalance,
  LedgerHistoryEntry,
} from "@yourtal/contracts/ledger-internal/wallet";
import type {
  RiskFlag,
  RiskQueueList,
  RiskQueueListRequest,
  RiskQueueResolveRequest,
} from "@yourtal/contracts/ledger-internal/risk";
import type {
  ApproveRateRequest,
  ApprovePayoutRequest,
  Coverage,
  DisputeStatementRequest,
  EconomyDailyRequest,
  EconomyDayRow,
  FundMarketingRequest,
  ProposeRateRequest,
  RateProposal,
  ReleaseVoucherLiabilityRequest,
  ResolveStatementDisputeRequest,
  ReceiptProgrammeStats,
  ReceiptProgrammeStatsRequest,
  Statement,
  StatementsRequest,
} from "@yourtal/contracts/ledger-internal/economy";
import type {
  CaptureRecoveryPosting,
  CapturePosting,
  CaptureVoucherRequest,
  RecoverCaptureRequest,
} from "@yourtal/contracts/ledger-internal/capture";
import type { ProvedDay } from "@yourtal/contracts/ledger-internal/proof";
import type {
  ApproveSettingInput,
  ProposeSettingInput,
  RegionSetting,
} from "@yourtal/contracts/ledger-internal/settings";
import {
  SERVICE_SIGNATURE_HEADER,
  signServiceRequest,
} from "@yourtal/contracts/ledger-internal/service-signature";
import type { ServiceCaller } from "@yourtal/contracts/ledger-internal/service-signature";
import type { AppDb } from "../persistence/drizzle-client";
import { regionScope } from "../persistence/region-scope";
import * as settings from "./fake/fake-ledger-settings";
import type { LedgerInternalClient } from "./ledger-internal-client";
import { LedgerNotFoundError } from "./ledger-not-found";
import { parseLedgerRefusal } from "./parse-ledger-refusal";

/** The services allowed to sign a ledger call (services/ledger/internal/serviceauth). */
export type LedgerCaller = ServiceCaller;

/**
 * 2.10.b: the answer fields docs/27 §3.7 added, defaulted as their contract
 * schemas do, so a ledger older than T2a still reads as "no programme" and
 * "tier pricing" rather than as undefined.
 */
function withProgramme(allocation: Allocation): Allocation {
  return { ...allocation, programme: (allocation as Partial<Allocation>).programme ?? null };
}

function withPricing(quote: PackageTierQuote): PackageTierQuote {
  return { ...quote, pricing: (quote as Partial<PackageTierQuote>).pricing ?? "tier" };
}

/**
 * The live ledger client (1.2.d, 4.1.c). Every call is a POST signed the way
 * `services/ledger/internal/serviceauth` verifies it: HMAC-SHA256 over
 * timestamp, caller, nonce, method, path with query, and the body's SHA-256,
 * newline-joined. A refusal the contract names comes back as its closed
 * ledger-error code; any other failure rejects, because it is not a decision
 * a caller can act on.
 *
 * Settings are not the ledger's to serve: they live in apps/api's own
 * `platform.region_setting`, so they go straight to the same store the fake
 * uses (1.2.f).
 */
export class HttpLedgerClient implements LedgerInternalClient {
  constructor(
    private readonly baseUrl: string,
    private readonly secret: string,
    private readonly db: AppDb,
    private readonly caller: LedgerCaller = "api",
  ) {}

  /** The X-YourTal-Service-Signature header for one request. */
  private sign(path: string, body: string): string {
    return signServiceRequest({
      secret: this.secret,
      caller: this.caller,
      method: "POST",
      pathAndQuery: path,
      body,
    });
  }

  private async send(path: string, body: unknown): Promise<Response> {
    const payload = JSON.stringify(body);
    // 13.5.e: a walled request's region reaches the ledger's row-level security.
    const region = regionScope.getStore()?.region;
    return fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [SERVICE_SIGNATURE_HEADER]: this.sign(path, payload),
        ...(region === undefined ? {} : { "x-yourtal-region": region }),
      },
      body: payload,
    });
  }

  private post<T>(path: string, body: unknown): ResultAsync<T, LedgerError> {
    return new ResultAsyncCtor(
      (async () => {
        const response = await this.send(path, body);
        if (response.ok) {
          return ok((await response.json()) as T);
        }
        const problem: unknown = await response.json().catch(() => null);
        const refusal = parseLedgerRefusal(response.status, problem);
        if (refusal !== null) return err(refusal);
        const answer = `ledger ${path} answered ${String(response.status)}: ${JSON.stringify(problem)}`;
        if (response.status === 404) throw new LedgerNotFoundError(answer);
        throw new Error(answer);
      })(),
    );
  }

  quote(request: QuoteRequest): ResultAsync<Quote, LedgerError> {
    return this.post("/v1/pricing/quote", request);
  }

  lockQuote(request: LockQuoteRequest): ResultAsync<Quote, LedgerError> {
    return this.post("/v1/pricing/quote/lock", request);
  }

  priceListing(request: PriceListingRequest): ResultAsync<PriceListingResult, LedgerError> {
    return this.post("/v1/pricing/listing", request);
  }

  quotePurchase(request: QuotePurchaseRequest): ResultAsync<QuotePurchaseResult, LedgerError> {
    return this.post("/v1/pricing/purchase-quote", request);
  }

  valuePoints(request: ValuePointsRequest): ResultAsync<ValuePointsResult, LedgerError> {
    return this.post("/v1/pricing/points-value", request);
  }

  packageTiers(region: Region): ResultAsync<readonly PackageTierQuote[], LedgerError> {
    return this.post<readonly PackageTierQuote[]>("/v1/pricing/package-tiers", { region }).map(
      (quotes) => quotes.map(withPricing),
    );
  }

  quotePackage(request: QuotePackageRequest): ResultAsync<PackageTierQuote, LedgerError> {
    return this.post<PackageTierQuote>("/v1/pricing/package-quote", request).map(withPricing);
  }

  receiptPackageTiers(
    request: ReceiptPackageTiersRequest,
  ): ResultAsync<readonly PackageTierQuote[], LedgerError> {
    return this.post<readonly PackageTierQuote[]>("/v1/pricing/receipt-package-tiers", request).map(
      (quotes) => quotes.map(withPricing),
    );
  }

  checkPackageTiers(request: CheckPackageTiersRequest): ResultAsync<void, LedgerError> {
    return this.post<unknown>("/v1/pricing/package-tiers/check", request).map(() => undefined);
  }

  purchasePoints(request: PurchasePointsRequest): ResultAsync<Allocation, LedgerError> {
    return this.post<Allocation>("/v1/allocations/purchase", request).map(withProgramme);
  }

  listAllocations(businessId: string): ResultAsync<readonly Allocation[], LedgerError> {
    return this.post<readonly Allocation[]>("/v1/allocations/list", { businessId }).map(
      (allocations) => allocations.map(withProgramme),
    );
  }

  getAllocation(allocationId: string): ResultAsync<Allocation, LedgerError> {
    return this.post<Allocation>("/v1/allocations/get", { allocationId }).map(withProgramme);
  }

  hold(request: HoldRequest): ResultAsync<Hold, LedgerError> {
    return this.post("/v1/allocations/hold", request);
  }

  consume(holdId: string): ResultAsync<Hold, LedgerError> {
    return this.post("/v1/allocations/hold/consume", { holdId });
  }

  release(holdId: string): ResultAsync<Hold, LedgerError> {
    return this.post("/v1/allocations/hold/release", { holdId });
  }

  returnGrant(request: ReturnGrantRequest): ResultAsync<void, LedgerError> {
    return this.post("/v1/grants/return", request);
  }

  campaignSpend(campaignId: string): ResultAsync<CampaignSpend, LedgerError> {
    return this.post("/v1/campaigns/spend", { campaignId });
  }

  campaignBudgets(
    request: CampaignBudgetsRequest,
  ): ResultAsync<readonly CampaignBudget[], LedgerError> {
    return this.post("/v1/campaigns/budgets", request);
  }

  grantReward(request: GrantRewardRequest): ResultAsync<Grant, LedgerError> {
    return this.post("/v1/rewards/grants", request);
  }

  grantAction(request: GrantActionRequest): ResultAsync<Grant, LedgerError> {
    return this.post("/v1/actions/grants", request);
  }

  grantTopUp(request: GrantTopUpRequest): ResultAsync<TopUp, LedgerError> {
    return this.post("/v1/rewards/topups", request);
  }

  burnForVoucher(request: BurnForVoucherRequest): ResultAsync<Burn, LedgerError> {
    return this.post("/v1/burns", request);
  }

  getBurn(sagaId: string): ResultAsync<Burn, LedgerError> {
    return this.post("/v1/burns/get", { sagaId });
  }

  reinstateBurn(sagaId: string): ResultAsync<Burn, LedgerError> {
    return this.post("/v1/burns/reinstate", { sagaId });
  }

  captureVoucher(request: CaptureVoucherRequest): ResultAsync<CapturePosting, LedgerError> {
    return this.post("/v1/captures", request);
  }

  escrow(request: EscrowRequest): ResultAsync<Escrow, LedgerError> {
    return this.post("/v1/escrow", request);
  }

  releaseEscrow(escrowId: string): ResultAsync<Escrow, LedgerError> {
    return this.post("/v1/escrow/release", { escrowId });
  }

  balance(userId: string): ResultAsync<LedgerBalance, LedgerError> {
    return this.post("/v1/wallet/balance", { userId });
  }

  history(request: HistoryRequest): ResultAsync<readonly LedgerHistoryEntry[], LedgerError> {
    return this.post("/v1/wallet/history", request);
  }

  riskQueueList(request: RiskQueueListRequest): ResultAsync<RiskQueueList, LedgerError> {
    return this.post("/v1/risk/queue/list", request);
  }

  riskQueueRelease(request: RiskQueueResolveRequest): ResultAsync<RiskFlag, LedgerError> {
    return this.post("/v1/risk/queue/release", request);
  }

  riskQueueSuspend(request: RiskQueueResolveRequest): ResultAsync<RiskFlag, LedgerError> {
    return this.post("/v1/risk/queue/suspend", request);
  }

  coverage(region: string): ResultAsync<Coverage, LedgerError> {
    return this.post("/v1/economy/coverage", { region });
  }

  economyDaily(request: EconomyDailyRequest): ResultAsync<readonly EconomyDayRow[], LedgerError> {
    return this.post("/v1/economy/daily", request);
  }

  receiptProgrammeStats(
    request: ReceiptProgrammeStatsRequest,
  ): ResultAsync<ReceiptProgrammeStats, LedgerError> {
    return this.post("/v1/economy/receipt-programme-stats", request);
  }

  proposeRate(request: ProposeRateRequest): ResultAsync<RateProposal, LedgerError> {
    return this.post("/v1/economy/rates/propose", request);
  }

  approveRate(request: ApproveRateRequest): ResultAsync<RateProposal, LedgerError> {
    return this.post("/v1/economy/rates/approve", request);
  }

  fundMarketing(request: FundMarketingRequest): ResultAsync<void, LedgerError> {
    return this.post("/v1/economy/marketing/fund", request);
  }

  statements(request: StatementsRequest): ResultAsync<readonly Statement[], LedgerError> {
    return this.post("/v1/economy/statements", request);
  }

  disputeStatement(request: DisputeStatementRequest): ResultAsync<Statement, LedgerError> {
    return this.post("/v1/economy/statements/dispute", request);
  }

  resolveStatementDispute(
    request: ResolveStatementDisputeRequest,
  ): ResultAsync<Statement, LedgerError> {
    return this.post("/v1/economy/statements/resolve", request);
  }

  statementQueue(region: string): ResultAsync<readonly Statement[], LedgerError> {
    return this.post("/v1/economy/statements/queue", { region });
  }

  approvePayout(request: ApprovePayoutRequest): ResultAsync<Statement, LedgerError> {
    return this.post("/v1/economy/payouts/approve", request);
  }

  recoverCapture(request: RecoverCaptureRequest): ResultAsync<CaptureRecoveryPosting, LedgerError> {
    return this.post("/v1/economy/captures/recover", request);
  }

  releaseVoucherLiability(
    request: ReleaseVoucherLiabilityRequest,
  ): ResultAsync<{ transferId: string }, LedgerError> {
    return this.post("/v1/economy/vouchers/release-liability", request);
  }

  proofRoots(): ResultAsync<readonly ProvedDay[], LedgerError> {
    return this.post<{ roots: readonly ProvedDay[] }>("/v1/proof/roots", {}).map(
      (body) => body.roots,
    );
  }

  advanceHoldback(
    request: AdvanceHoldbackRequest,
  ): ResultAsync<AdvanceHoldbackResult, LedgerError> {
    return this.post("/v1/dev/advance-holdback", request);
  }

  // --- settings (1.2.f/1.2.g) ---

  getSettings(region: Region): Promise<readonly RegionSetting[]> {
    return settings.getSettings(this.db, region);
  }

  proposeSetting(input: ProposeSettingInput): Promise<RegionSetting> {
    return settings.proposeSetting(this.db, input);
  }

  approveSetting(input: ApproveSettingInput): Promise<RegionSetting> {
    return settings.approveSetting(this.db, input);
  }
}
