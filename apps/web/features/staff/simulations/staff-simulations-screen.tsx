import type {
  SimulationLeg,
  SimulationMode,
  StaffSimulations,
} from "@yourtal/contracts/staff/simulations";
import { DataTable } from "@yourtal/ui/data-table";
import { PageHeader } from "@yourtal/ui/page-header";
import { StatusBadge } from "@yourtal/ui/status-badge";
import { Text } from "@yourtal/ui/text";

/** Just the `staff` translator calls this screen makes, so a test can pass a plain `createTranslator`. */
export type SimulationsT = (key: string) => string;

const MODE_TONE = {
  on: "warning",
  simulated: "warning",
  book: "warning",
  off: "success",
  // Nothing demo: the points are only recorded, as before loyalty accounts.
  record_only: "success",
  live: "success",
  payout: "info",
  invalid: "danger",
} as const satisfies Record<SimulationMode, "warning" | "success" | "info" | "danger">;

export interface StaffSimulationsScreenProps {
  readonly data: StaffSimulations;
  /** Translator for `staff.simulations`. */
  readonly t: SimulationsT;
}

/**
 * `/staff/simulations`: each simulated money or vendor leg, the switch that runs it, its mode now,
 * whether members are being shown demo money from it, and what going real needs.
 */
export function StaffSimulationsScreen({ data, t }: StaffSimulationsScreenProps) {
  const columns = [
    {
      key: "leg",
      header: t("columnLeg"),
      cell: (row: SimulationLeg) => <span className="font-medium">{t(`legs.${row.id}`)}</span>,
    },
    {
      key: "switch",
      header: t("columnSwitch"),
      cell: (row: SimulationLeg) => (
        <code className="break-all text-caption">{row.switchName}</code>
      ),
    },
    {
      key: "mode",
      header: t("columnMode"),
      cell: (row: SimulationLeg) => (
        <StatusBadge status={MODE_TONE[row.mode]}>{t(`modes.${row.mode}`)}</StatusBadge>
      ),
    },
    {
      key: "members",
      header: t("columnMembers"),
      cell: (row: SimulationLeg) => (row.simulated ? t("membersDemo") : t("membersReal")),
    },
    {
      key: "needs",
      header: t("columnNeeds"),
      cell: (row: SimulationLeg) =>
        row.realNeeds.length === 0 ? (
          <Text as="span" tone="muted">
            {t("needsNothing")}
          </Text>
        ) : (
          <ul className="flex max-w-md list-disc flex-col gap-1 ps-4">
            {row.realNeeds.map((need) => (
              <li key={need}>{t(`needs.${need}`)}</li>
            ))}
          </ul>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("intro")} />
      <Text size="body-sm" tone="muted">
        {t(`environment.${data.appEnv}`)}
      </Text>
      <DataTable
        caption={t("caption")}
        rows={[...data.legs]}
        getRowKey={(row) => row.id}
        columns={columns}
      />
    </div>
  );
}
