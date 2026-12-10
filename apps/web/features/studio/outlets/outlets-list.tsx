"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { StudioOutlet } from "@yourtal/contracts/reward/studio-outlet";
import { Button } from "@yourtal/ui/button";
import { EmptyState } from "@yourtal/ui/empty-state";
import { Section } from "@yourtal/ui/section";
import { fetchAreaSummariesAction } from "@/features/areas/area-actions";
import { areaSummaryLabel } from "@/features/areas/area-label";
import { OutletForm } from "./outlet-form";
import { OutletRow } from "./outlet-row";

export interface OutletsListProps {
  outlets: readonly StudioOutlet[];
  businessId: string;
  canEdit: boolean;
}

const isPostcode = (value: string) => /^[0-9]{4}$/.test(value);

/** The "Your outlets" section: the list, and the add and edit form. Sibling sections sit next to it in the screen. */
export function OutletsList({ outlets, businessId, canEdit }: OutletsListProps) {
  const t = useTranslations("studio.outlets");
  const router = useRouter();
  // "new" adds, an outlet id edits, null shows the list alone.
  const [editing, setEditing] = useState<string | null>(null);
  const [labels, setLabels] = useState<Readonly<Record<string, string>>>({});

  const postcodes = [...new Set(outlets.map((o) => o.district).filter(isPostcode))];
  const key = postcodes.join(",");
  useEffect(() => {
    if (key === "") return;
    let live = true;
    void fetchAreaSummariesAction(key.split(",")).then((result) => {
      if (!live || !result.ok) return;
      setLabels(
        Object.fromEntries(
          result.data.areas.map((area) => [
            area.postcode,
            `${areaSummaryLabel(area, (count) => t("moreSuffix", { count }))} ${area.postcode}`,
          ]),
        ),
      );
    });
    return () => {
      live = false;
    };
  }, [key, t]);

  const labelOf = (outlet: StudioOutlet) => labels[outlet.district] ?? outlet.district;
  const editingOutlet = outlets.find((o) => o.outletId === editing);
  const done = () => {
    setEditing(null);
    router.refresh();
  };

  return (
    <Section
      title={t("listTitle")}
      level={2}
      action={
        canEdit && editing === null ? (
          <Button size="sm" onClick={() => setEditing("new")}>
            {t("add")}
          </Button>
        ) : undefined
      }
    >
      {editing !== null && canEdit ? (
        <OutletForm
          key={editing}
          businessId={businessId}
          outlet={editingOutlet}
          districtLabel={editingOutlet ? labelOf(editingOutlet) : undefined}
          onDone={done}
          onCancel={() => setEditing(null)}
        />
      ) : outlets.length === 0 ? (
        <EmptyState title={t("empty.title")} description={t("empty.body")} headingLevel={3} />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {outlets.map((outlet) => (
            <OutletRow
              key={outlet.outletId}
              outlet={outlet}
              businessId={businessId}
              canEdit={canEdit}
              districtLabel={labelOf(outlet)}
              onEdit={() => setEditing(outlet.outletId)}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}
